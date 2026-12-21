import { describe, expect, it } from 'vitest';
import { calculateMrp, consolidateOpenOrderRequirements } from './mrp-engine';
import type { Item } from '#lib/features/items/domain/item.entity';
import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
import type { SalesProductWithItems } from '#lib/features/orders/domain/order.entity';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const TARGET = new Date('2026-12-21T23:59:59.000Z');

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name'>): Item {
	return {
		businessId: 'biz-1',
		code: overrides.id.toUpperCase(),
		replenishmentMode: 'buy',
		baseUnit: 'g',
		referenceCost: 0,
		purchaseQuantity: 1,
		yieldQuantity: 1,
		currentStock: 0,
		minStock: 0,
		notes: null,
		batches: [],
		recipeConfig: null,
		createdAt: NOW,
		...overrides
	};
}

function makeProduct(
	id: string,
	name: string,
	itemId: string,
	qty = 1,
	mode: 'stock' | 'jit' = 'stock'
): SalesProductWithItems {
	return {
		id,
		businessId: 'biz-1',
		code: id.toUpperCase(),
		name,
		salePrice: 1000,
		description: null,
		isActive: true,
		isShortcut: false,
		defaultFulfillmentMode: mode,
		directStock: null,
		directCost: null,
		pricingTiers: [],
		optionGroups: [],
		components: [
			{
				id: `spi-${id}`,
				salesProductId: id,
				itemId,
				quantity: qty,
				item: null,
				lineRecipeCost: 0
			}
		],
		estimatedRecipeCost: 0,
		isCombo: false,
		createdAt: NOW
	};
}

describe('calculateMrp', () => {
	it('aggregates shared sub-assembly demand in topological order (diamond BOM) before netting stock and lot sizing', () => {
		const harina = makeItem({
			id: 'harina',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000,
			currentStock: 100
		});
		const crema = makeItem({
			id: 'crema',
			name: 'Crema',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 1000,
			currentStock: 200,
			recipeConfig: {
				yieldQuantity: 1000,
				activeTimeMinutes: 10,
				lotSizingMode: 'batch_multiple',
				batchStep: 500
			}
		});
		const tortaA = makeItem({
			id: 'tortaA',
			name: 'Torta A',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 10, lotSizingMode: 'exact' }
		});
		const tortaB = makeItem({
			id: 'tortaB',
			name: 'Torta B',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 10, lotSizingMode: 'exact' }
		});

		const recipeLines: RecipeLine[] = [
			{ id: 'r1', parentItemId: 'tortaA', componentItemId: 'crema', quantity: 300, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'r2', parentItemId: 'tortaB', componentItemId: 'crema', quantity: 400, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'r3', parentItemId: 'crema', componentItemId: 'harina', quantity: 500, unit: 'g', notes: null, sortOrder: 0 }
		];

		const plan = calculateMrp({
			items: [harina, crema, tortaA, tortaB],
			recipeLines,
			salesProducts: [makeProduct('pA', 'Torta A', 'tortaA'), makeProduct('pB', 'Torta B', 'tortaB')],
			ephemeralForecast: { pA: 1, pB: 1 },
			targetDate: TARGET,
			now: NOW
		});

		// Crema gross demand = 300 + 400 = 700, stock = 200 => rawShortage = 500 => exact 1 step of 500 (not 2x500!)
		const cremaRow = plan.productionRows.find((r) => r.itemId === 'crema');
		expect(cremaRow?.grossDemand).toBe(700);
		expect(cremaRow?.rawShortage).toBe(500);
		expect(cremaRow?.suggestedQuantity).toBe(500);

		// Harina needed for 500g crema = (500 * 500) / 1000 = 250g, stock 100g => shortage 150g
		const harinaBuy = plan.shoppingList.find((r) => r.itemId === 'harina');
		expect(harinaBuy?.rawShortage).toBe(150);
		expect(harinaBuy?.purchaseQuantity).toBe(150);
	});

	it('supports batch_multiple, exact and min_plus_step lot sizing modes', () => {
		const a = makeItem({
			id: 'a',
			name: 'BatchMultiple',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 12,
			recipeConfig: { yieldQuantity: 12, activeTimeMinutes: 0, lotSizingMode: 'batch_multiple' }
		});
		const b = makeItem({
			id: 'b',
			name: 'Exact',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 12,
			recipeConfig: { yieldQuantity: 12, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});
		const c = makeItem({
			id: 'c',
			name: 'MinPlusStep',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 6,
			recipeConfig: {
				yieldQuantity: 6,
				activeTimeMinutes: 0,
				lotSizingMode: 'min_plus_step',
				minBatchQuantity: 10,
				batchStep: 4
			}
		});

		const plan = calculateMrp({
			items: [a, b, c],
			recipeLines: [],
			salesProducts: [],
			manualItemDemands: [],
			ephemeralForecast: {},
			overrides: {},
			targetDate: TARGET,
			now: NOW
		});
		expect(plan.productionRows).toHaveLength(0);

		const plan2 = calculateMrp({
			items: [a, b, c],
			recipeLines: [],
			salesProducts: [
				makeProduct('pa', 'A', 'a'),
				makeProduct('pb', 'B', 'b'),
				makeProduct('pc', 'C', 'c')
			],
			ephemeralForecast: { pa: 13, pb: 13, pc: 11 },
			targetDate: TARGET,
			now: NOW
		});

		expect(plan2.productionRows.find((r) => r.itemId === 'a')?.suggestedQuantity).toBe(24);
		expect(plan2.productionRows.find((r) => r.itemId === 'b')?.suggestedQuantity).toBe(13);
		// min=10, step=4, raw=11 => 10 + ceil((11-10)/4)*4 = 14
		expect(plan2.productionRows.find((r) => r.itemId === 'c')?.suggestedQuantity).toBe(14);
	});

	it('excludes minStock when demand comes exclusively from jit products, and applies minStock otherwise', () => {
		const jitItem = makeItem({
			id: 'jit',
			name: 'JIT',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			minStock: 5,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});
		const stockItem = makeItem({
			id: 'stk',
			name: 'Stock',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			minStock: 5,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});

		const plan = calculateMrp({
			items: [jitItem, stockItem],
			recipeLines: [],
			salesProducts: [
				makeProduct('pj', 'JIT', 'jit', 1, 'jit'),
				makeProduct('ps', 'Stock', 'stk', 1, 'stock')
			],
			ephemeralForecast: { pj: 2, ps: 2 },
			targetDate: TARGET,
			now: NOW
		});

		expect(plan.productionRows.find((r) => r.itemId === 'jit')?.effectiveMinStock).toBe(0);
		expect(plan.productionRows.find((r) => r.itemId === 'jit')?.rawShortage).toBe(2);
		expect(plan.productionRows.find((r) => r.itemId === 'stk')?.effectiveMinStock).toBe(5);
		expect(plan.productionRows.find((r) => r.itemId === 'stk')?.rawShortage).toBe(7);
	});

	it('skips phantom sub-recipes from productionRows and propagates directly to children', () => {
		const huevo = makeItem({ id: 'huevo', name: 'Huevo', replenishmentMode: 'buy', baseUnit: 'unit' });
		const mezcla = makeItem({
			id: 'mezcla',
			name: 'Mezcla al vuelo',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 100,
			currentStock: 500, // phantom ignores stock
			recipeConfig: { yieldQuantity: 100, activeTimeMinutes: 0, isPhantom: true }
		});
		const flan = makeItem({
			id: 'flan',
			name: 'Flan',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});

		const plan = calculateMrp({
			items: [huevo, mezcla, flan],
			recipeLines: [
				{ id: 'l1', parentItemId: 'flan', componentItemId: 'mezcla', quantity: 150, unit: 'g', notes: null, sortOrder: 0 },
				{ id: 'l2', parentItemId: 'mezcla', componentItemId: 'huevo', quantity: 1, unit: 'unit', notes: null, sortOrder: 0 }
			],
			salesProducts: [makeProduct('pf', 'Flan', 'flan')],
			ephemeralForecast: { pf: 1 },
			targetDate: TARGET,
			now: NOW
		});

		expect(plan.productionRows.find((r) => r.itemId === 'mezcla')).toBeUndefined();
		expect(plan.phantomRows).toHaveLength(1);
		// 150g / 100g = 1.5 huevos -> rounded up ONLY in final shopping list!
		const huevoBuy = plan.shoppingList.find((r) => r.itemId === 'huevo');
		expect(huevoBuy?.rawShortage).toBe(1.5);
		expect(huevoBuy?.purchaseQuantity).toBe(2);
	});

	it('respects open production orders (inProgress) and reserves their direct components', () => {
		const harina = makeItem({
			id: 'harina',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			currentStock: 500
		});
		const pan = makeItem({
			id: 'pan',
			name: 'Pan',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});

		const plan = calculateMrp({
			items: [harina, pan],
			recipeLines: [
				{ id: 'l1', parentItemId: 'pan', componentItemId: 'harina', quantity: 200, unit: 'g', notes: null, sortOrder: 0 }
			],
			salesProducts: [makeProduct('pp', 'Pan', 'pan')],
			ephemeralForecast: { pp: 3 },
			openProductionOrders: [
				{
					id: 'po-1',
					itemId: 'pan',
					plannedQuantity: 2,
					producedQuantity: 0,
					status: 'planned',
					scheduledFor: TARGET
				}
			],
			targetDate: TARGET,
			now: NOW
		});

		// 3 demanded - 2 inProgress = 1 pan to plan
		const panRow = plan.productionRows.find((r) => r.itemId === 'pan');
		expect(panRow?.inProgress).toBe(2);
		expect(panRow?.rawShortage).toBe(1);

		// harina stock 500 - 400 reserved for po-1 = 100 usable; 1 new pan needs 200 => shortage 100
		const harinaBuy = plan.shoppingList.find((r) => r.itemId === 'harina');
		expect(harinaBuy?.reservedForOpenOrders).toBe(400);
		expect(harinaBuy?.usableStock).toBe(100);
		expect(harinaBuy?.purchaseQuantity).toBe(100);
	});

	it('allows buy <-> make override on both items and cascades recalculation', () => {
		const harina = makeItem({ id: 'harina', name: 'Harina', replenishmentMode: 'buy', baseUnit: 'g' });
		const salsa = makeItem({
			id: 'salsa',
			name: 'Salsa',
			replenishmentMode: 'both',
			baseUnit: 'g',
			yieldQuantity: 100,
			recipeConfig: { yieldQuantity: 100, activeTimeMinutes: 0, lotSizingMode: 'exact' }
		});
		const lines: RecipeLine[] = [
			{ id: 'l1', parentItemId: 'salsa', componentItemId: 'harina', quantity: 50, unit: 'g', notes: null, sortOrder: 0 }
		];

		const asBuy = calculateMrp({
			items: [harina, salsa],
			recipeLines: lines,
			salesProducts: [makeProduct('ps', 'Salsa', 'salsa', 100)],
			ephemeralForecast: { ps: 1 },
			overrides: { salsa: { mode: 'buy' } },
			targetDate: TARGET,
			now: NOW
		});

		expect(asBuy.productionRows).toHaveLength(0);
		expect(asBuy.shoppingList.find((r) => r.itemId === 'salsa')?.purchaseQuantity).toBe(100);
		expect(asBuy.shoppingList.find((r) => r.itemId === 'harina')).toBeUndefined();

		const asMake = calculateMrp({
			items: [harina, salsa],
			recipeLines: lines,
			salesProducts: [makeProduct('ps', 'Salsa', 'salsa', 100)],
			ephemeralForecast: { ps: 1 },
			overrides: { salsa: { mode: 'make' } },
			targetDate: TARGET,
			now: NOW
		});

		expect(asMake.productionRows.find((r) => r.itemId === 'salsa')?.plannedQuantity).toBe(100);
		expect(asMake.shoppingList.find((r) => r.itemId === 'harina')?.purchaseQuantity).toBe(50);
	});
});

describe('consolidateOpenOrderRequirements', () => {
	it('sums shared ingredients across open orders and marks items covered by queue vs shortage', () => {
		const harina = makeItem({
			id: 'harina',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			currentStock: 300,
			minStock: 0
		});
		const azucar = makeItem({
			id: 'azucar',
			name: 'Azúcar',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			currentStock: 500,
			minStock: 300
		});
		const manteca = makeItem({
			id: 'manteca',
			name: 'Manteca',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			currentStock: 1000,
			minStock: 0
		});
		const cremaBase = makeItem({
			id: 'crema',
			name: 'Crema Base',
			replenishmentMode: 'make',
			baseUnit: 'g',
			currentStock: 100,
			yieldQuantity: 1000
		});
		const mezclaPhantom = makeItem({
			id: 'mezcla',
			name: 'Mezcla Seca',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 100,
			recipeConfig: { yieldQuantity: 100, activeTimeMinutes: 0, isPhantom: true }
		});
		const tortaA = makeItem({ id: 'tortaA', name: 'Torta A', replenishmentMode: 'make', baseUnit: 'unit', yieldQuantity: 1 });
		const tortaB = makeItem({ id: 'tortaB', name: 'Torta B', replenishmentMode: 'make', baseUnit: 'unit', yieldQuantity: 1 });

		const lines: RecipeLine[] = [
			{ id: 'l1', parentItemId: 'mezcla', componentItemId: 'harina', quantity: 100, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l2', parentItemId: 'tortaA', componentItemId: 'mezcla', quantity: 200, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l3', parentItemId: 'tortaA', componentItemId: 'crema', quantity: 300, unit: 'g', notes: null, sortOrder: 1 },
			{ id: 'l4', parentItemId: 'tortaA', componentItemId: 'azucar', quantity: 250, unit: 'g', notes: null, sortOrder: 2 },
			{ id: 'l5', parentItemId: 'tortaB', componentItemId: 'harina', quantity: 250, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l6', parentItemId: 'tortaB', componentItemId: 'manteca', quantity: 100, unit: 'g', notes: null, sortOrder: 1 },
			// No debe generar doble conteo de manteca si crema tiene una orden propia en cola:
			{ id: 'l7', parentItemId: 'crema', componentItemId: 'manteca', quantity: 50, unit: 'g', notes: null, sortOrder: 0 }
		];

		const openOrders = [
			{ id: 'po-1', itemId: 'tortaA', plannedQuantity: 1, producedQuantity: 0, status: 'planned' as const },
			{ id: 'po-2', itemId: 'tortaB', plannedQuantity: 1, producedQuantity: 0, status: 'planned' as const },
			{ id: 'po-3', itemId: 'crema', plannedQuantity: 200, producedQuantity: 0, status: 'in_progress' as const }
		];

		const result = consolidateOpenOrderRequirements({
			items: [harina, azucar, manteca, cremaBase, mezclaPhantom, tortaA, tortaB],
			recipeLines: lines,
			scopedOpenOrders: openOrders,
			allOpenOrders: openOrders,
			now: NOW
		});

		// Orden esperado: shortage (harina) -> in_queue (crema) -> low_stock (azucar) -> ok (manteca)
		expect(result.map((r) => r.itemId)).toEqual(['harina', 'crema', 'azucar', 'manteca']);

		const harinaRow = result[0];
		expect(harinaRow.status).toBe('shortage');
		expect(harinaRow.requiredQuantity).toBe(450); // 200 (vía phantom mezcla) + 250
		expect(harinaRow.uncoveredShortage).toBe(150);
		expect(harinaRow.usedByOrderCount).toBe(2);

		const cremaRow = result[1];
		expect(cremaRow.status).toBe('in_queue');
		expect(cremaRow.requiredQuantity).toBe(300);
		expect(cremaRow.usableStock).toBe(100);
		expect(cremaRow.inProgressQuantity).toBe(200);
		expect(cremaRow.isCoveredByQueue).toBe(true);
		expect(cremaRow.uncoveredShortage).toBe(0);

		const azucarRow = result[2];
		expect(azucarRow.status).toBe('low_stock');
		expect(azucarRow.afterStock).toBe(250);
		expect(azucarRow.isBelowMinStock).toBe(true);

		const mantecaRow = result[3];
		expect(mantecaRow.status).toBe('ok');
		expect(mantecaRow.requiredQuantity).toBe(110); // 100 (tortaB) + 10 (200/1000 * 50 de po-3 crema)
	});
});
