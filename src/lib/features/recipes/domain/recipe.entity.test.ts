import { describe, expect, it } from 'vitest';
import type { Item } from '#lib/features/items/domain/item.entity';
import { simulateMultiLevelProduction } from './recipe.entity';

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name' | 'replenishmentMode'>): Item {
	return {
		businessId: 'biz-1',
		code: overrides.id.toUpperCase(),
		baseUnit: 'g',
		referenceCost: 10,
		purchaseQuantity: 1,
		yieldQuantity: 1,
		currentStock: 0,
		minStock: 0,
		notes: null,
		batches: [],
		recipeConfig: null,
		createdAt: new Date('2026-03-15T00:00:00.000Z'),
		...overrides
	};
}

describe('simulateMultiLevelProduction with shelfLifePolicy', () => {
	const now = new Date('2026-03-15T14:00:00.000Z');

	it('routes fixed_batch surplus on immediate sub-assembly to surplusToLossQty instead of stock', () => {
		const creamRaw = makeItem({
			id: 'raw-cream',
			name: 'Crema de leche',
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			currentStock: 2000
		});
		const chantilly = makeItem({
			id: 'sub-chantilly',
			name: 'Crema Chantilly Fresca',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 500,
			currentStock: 300, // stale stock must be ignored for 'immediate'
			recipeConfig: {
				yieldQuantity: 500,
				activeTimeMinutes: 10,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'immediate',
				shelfLifeValue: null
			}
		});
		const cake = makeItem({
			id: 'cake',
			name: 'Torta Frutilla',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 20,
				batchMode: 'divisible',
				shelfLifePolicy: 'days',
				shelfLifeValue: 2
			}
		});

		const itemsById = new Map<string, Item>([
			[creamRaw.id, creamRaw],
			[chantilly.id, chantilly],
			[cake.id, cake]
		]);
		const linesByParent = new Map([
			[cake.id, [{ componentItemId: chantilly.id, quantity: 200, unit: 'g' as const }]],
			[chantilly.id, [{ componentItemId: creamRaw.id, quantity: 500, unit: 'ml' as const }]]
		]);

		const sim = simulateMultiLevelProduction({
			rootItemId: cake.id,
			producedQty: 1,
			itemsById,
			linesByParent,
			now
		});

		expect(sim.canProduce).toBe(true);
		expect(sim.subAssemblies).toHaveLength(1);
		const step = sim.subAssemblies[0];
		expect(step.shelfLifePolicy).toBe('immediate');
		expect(step.usedFromStockQty).toBe(0);
		expect(step.autoProducedQty).toBe(500);
		expect(step.surplusToStockQty).toBe(0);
		expect(step.surplusToLossQty).toBe(300);
		expect(step.projectedFinalStock).toBe(0);
	});

	it('uses active non-expired stock for hours/none sub-assemblies and persists fixed_batch surplus', () => {
		const creamRaw = makeItem({
			id: 'raw-cream',
			name: 'Crema de leche',
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			currentStock: 2000
		});
		const ganache = makeItem({
			id: 'sub-ganache',
			name: 'Ganache',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 500,
			currentStock: 400, // 300 expired + 100 active
			batches: [
				{
					id: 'exp',
					createdAt: '2026-03-14T10:00:00.000Z',
					initialQuantity: 300,
					remainingQuantity: 300,
					totalCost: 300,
					unitCost: 1,
					expiresAt: '2026-03-15T10:00:00.000Z',
					status: 'active'
				},
				{
					id: 'live',
					createdAt: '2026-03-15T12:00:00.000Z',
					initialQuantity: 100,
					remainingQuantity: 100,
					totalCost: 100,
					unitCost: 1,
					expiresAt: '2026-03-15T18:00:00.000Z',
					status: 'active'
				}
			],
			recipeConfig: {
				yieldQuantity: 500,
				activeTimeMinutes: 10,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'hours',
				shelfLifeValue: 6
			}
		});
		const cake = makeItem({
			id: 'cake',
			name: 'Torta Chocolate',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1
		});

		const itemsById = new Map<string, Item>([
			[creamRaw.id, creamRaw],
			[ganache.id, ganache],
			[cake.id, cake]
		]);
		const linesByParent = new Map([
			[cake.id, [{ componentItemId: ganache.id, quantity: 250, unit: 'g' as const }]],
			[ganache.id, [{ componentItemId: creamRaw.id, quantity: 500, unit: 'ml' as const }]]
		]);

		const sim = simulateMultiLevelProduction({
			rootItemId: cake.id,
			producedQty: 1,
			itemsById,
			linesByParent,
			now
		});

		expect(sim.canProduce).toBe(true);
		const step = sim.subAssemblies[0];
		expect(step.shelfLifePolicy).toBe('hours');
		expect(step.shelfLifeValue).toBe(6);
		// Only 100 active used from stock (300 expired ignored!), deficit = 150 -> autoProduce 500 -> surplus 350 to stock
		expect(step.usedFromStockQty).toBe(100);
		expect(step.deficitQty).toBe(150);
		expect(step.autoProducedQty).toBe(500);
		expect(step.surplusToStockQty).toBe(350);
		expect(step.surplusToLossQty).toBe(0);
		expect(step.projectedFinalStock).toBe(350);
	});
});
