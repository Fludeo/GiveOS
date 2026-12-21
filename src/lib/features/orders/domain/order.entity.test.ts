import { describe, expect, it } from 'vitest';
import type { Item } from '#lib/features/items/domain/item.entity';
import { getBusinessOpenStatus, createDefaultWeeklySchedule } from '#lib/features/businesses/domain/business.entity';
import {
	getProductAvailableStock,
	hasDirectStockTracking,
	hasProductStockTracking,
	type SalesProductWithItems
} from './order.entity';

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name' | 'replenishmentMode'>): Item {
	return {
		businessId: 'biz-1',
		code: overrides.id.toUpperCase(),
		baseUnit: 'unit',
		referenceCost: 100,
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

function makeProduct(components: Array<{ item: Item; quantity: number }>): SalesProductWithItems {
	return {
		id: 'sp-1',
		businessId: 'biz-1',
		code: 'VTA-001',
		name: 'Producto Test',
		salePrice: 1000,
		description: null,
		isActive: true,
		isShortcut: false,
		pricingTiers: [],
		optionGroups: [],
		estimatedRecipeCost: 500,
		isCombo: components.length > 1,
		createdAt: new Date('2026-03-15T00:00:00.000Z'),
		components: components.map((c, idx) => ({
			id: `comp-${idx}`,
			salesProductId: 'sp-1',
			itemId: c.item.id,
			quantity: c.quantity,
			item: c.item,
			lineRecipeCost: 0
		}))
	};
}

describe('getProductAvailableStock (no ghost stock loop & expiry awareness)', () => {
	const now = new Date('2026-03-15T14:00:00.000Z');

	it('always returns 0 physical stock for immediate shelf-life items even if stale currentStock > 0', () => {
		const immediateItem = makeItem({
			id: 'imm-1',
			name: 'Waffle al momento',
			replenishmentMode: 'make',
			currentStock: 9,
			recipeConfig: {
				yieldQuantity: 6,
				activeTimeMinutes: 10,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'immediate',
				shelfLifeValue: null
			}
		});

		const product = makeProduct([{ item: immediateItem, quantity: 1 }]);
		expect(getProductAvailableStock(product, now)).toBe(0);
	});

	it('excludes expired and discarded batches when computing available counter stock', () => {
		const cakeItem = makeItem({
			id: 'cake-1',
			name: 'Porción Chocotorta',
			replenishmentMode: 'make',
			currentStock: 10,
			batches: [
				{
					id: 'expired-by-time',
					createdAt: '2026-03-14T10:00:00.000Z',
					initialQuantity: 4,
					remainingQuantity: 4,
					totalCost: 400,
					unitCost: 100,
					expiresAt: '2026-03-15T12:00:00.000Z',
					status: 'active'
				},
				{
					id: 'discarded',
					createdAt: '2026-03-14T12:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 200,
					unitCost: 100,
					status: 'discarded',
					discardedQuantity: 2
				},
				{
					id: 'fresh',
					createdAt: '2026-03-15T10:00:00.000Z',
					initialQuantity: 4,
					remainingQuantity: 4,
					totalCost: 400,
					unitCost: 100,
					expiresAt: '2026-03-15T22:00:00.000Z',
					status: 'active'
				}
			],
			recipeConfig: {
				yieldQuantity: 4,
				activeTimeMinutes: 15,
				shelfLifePolicy: 'hours',
				shelfLifeValue: 12
			}
		});

		const product = makeProduct([{ item: cakeItem, quantity: 2 }]);
		// Only 4 fresh units usable -> floor(4 / 2) = 2
		expect(getProductAvailableStock(product, now)).toBe(2);
	});
});

describe('getBusinessOpenStatus timezone awareness', () => {
	it('evaluates business hours in the business IANA timezone rather than server UTC', () => {
		const scheduleJson = JSON.stringify(createDefaultWeeklySchedule()); // Mon-Fri 09:00-18:00
		// Monday 2026-03-16 at 20:00 UTC = 17:00 ART (OPEN in Buenos Aires, CLOSED in UTC)
		const mondayEveningUtc = new Date('2026-03-16T20:00:00.000Z');

		const artStatus = getBusinessOpenStatus(
			scheduleJson,
			mondayEveningUtc,
			'America/Argentina/Buenos_Aires'
		);
		expect(artStatus.todayKey).toBe('mon');
		expect(artStatus.isOpen).toBe(true);

		const utcStatus = getBusinessOpenStatus(scheduleJson, mondayEveningUtc, 'UTC');
		expect(utcStatus.todayKey).toBe('mon');
		expect(utcStatus.isOpen).toBe(false);
	});
});

describe('directStock single-source-of-truth helpers', () => {
	it('tracks directStock when product has no inventory components', () => {
		const product = makeProduct([]);
		product.directStock = 5;

		expect(hasDirectStockTracking(product)).toBe(true);
		expect(hasProductStockTracking(product)).toBe(true);
		expect(getProductAvailableStock(product)).toBe(5);

		product.directStock = 0;
		expect(hasDirectStockTracking(product)).toBe(true);
		expect(hasProductStockTracking(product)).toBe(true);
		expect(getProductAvailableStock(product)).toBe(0);
	});

	it('prioritizes inventory components over directStock when components exist', () => {
		const item = makeItem({
			id: 'inv-1',
			name: 'Caja Bombones',
			replenishmentMode: 'make',
			currentStock: 3
		});
		const product = makeProduct([{ item, quantity: 1 }]);
		product.directStock = 99;

		expect(hasDirectStockTracking(product)).toBe(false);
		expect(hasProductStockTracking(product)).toBe(true);
		expect(getProductAvailableStock(product)).toBe(3);
	});

	it('returns false and 0 when product has neither components nor directStock', () => {
		const product = makeProduct([]);
		product.directStock = null;

		expect(hasDirectStockTracking(product)).toBe(false);
		expect(hasProductStockTracking(product)).toBe(false);
		expect(getProductAvailableStock(product)).toBe(0);
	});
});
