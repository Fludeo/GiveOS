import { describe, expect, it, vi } from 'vitest';
import type { Item, ItemStockBatch, UpdateItemInput } from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { CreateStockLossInput, StockLoss } from '#lib/features/items/domain/stock-loss.entity';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import type { IBusinessRepository } from '#lib/features/businesses/domain/business.repository';
import type { RecipeLine } from '../domain/recipe.entity';
import type { IRecipeRepository } from '../domain/recipe.repository';
import { RecipeService } from './recipe.service';

vi.mock('#lib/server/db/index', () => ({
	runInTransaction: async <T>(fn: () => Promise<T>) => fn()
}));

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name' | 'replenishmentMode'>): Item {
	return {
		businessId: 'biz-1',
		code: overrides.id.toUpperCase(),
		baseUnit: 'unit',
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

function createInMemoryHarness(initialItems: Item[], initialLines: RecipeLine[]) {
	const itemsMap = new Map<string, Item>(initialItems.map((i) => [i.id, structuredClone(i)]));
	const losses: StockLoss[] = [];
	let lockedIdsLog: string[][] = [];

	const itemRepo: IItemRepository = {
		async findAllByBusiness() {
			return Array.from(itemsMap.values()).map((i) => structuredClone(i));
		},
		async findById(id) {
			const found = itemsMap.get(id);
			return found ? structuredClone(found) : null;
		},
		async findByIdsForUpdate(ids) {
			const sorted = Array.from(new Set(ids)).sort();
			lockedIdsLog.push(sorted);
			return sorted.map((id) => itemsMap.get(id)).filter((i): i is Item => Boolean(i)).map((i) => structuredClone(i));
		},
		async findByCode(code) {
			const found = Array.from(itemsMap.values()).find((i) => i.code === code);
			return found ? structuredClone(found) : null;
		},
		async create(input) {
			const created = makeItem({
				id: `item-${itemsMap.size + 1}`,
				...input,
				replenishmentMode: input.replenishmentMode ?? 'buy',
				code: input.code ?? 'NEW-001'
			});
			itemsMap.set(created.id, created);
			return structuredClone(created);
		},
		async update(id, _businessId, input: UpdateItemInput) {
			const existing = itemsMap.get(id);
			if (!existing) return null;
			const updated: Item = { ...existing, ...input };
			itemsMap.set(id, updated);
			return structuredClone(updated);
		},
		async delete(id) {
			return itemsMap.delete(id);
		}
	};

	const recipeRepo: IRecipeRepository = {
		async findAllLinesByBusiness() {
			return initialLines;
		},
		async findLinesByParentId() {
			return [];
		},
		async findLineById(id) {
			return initialLines.find((l) => l.id === id) ?? null;
		},
		async createLine() {
			throw new Error('not used');
		},
		async updateLine() {
			throw new Error('not used');
		},
		async deleteLine() {
			return false;
		}
	};

	const stockLossRepo: IStockLossRepository = {
		async create(input: CreateStockLossInput) {
			const row: StockLoss = {
				id: `loss-${losses.length + 1}`,
				businessId: input.businessId,
				itemId: input.itemId ?? null,
				itemCodeSnapshot: input.itemCodeSnapshot,
				itemNameSnapshot: input.itemNameSnapshot,
				itemReplenishmentModeSnapshot: input.itemReplenishmentModeSnapshot,
				baseUnitSnapshot: input.baseUnitSnapshot,
				batchId: input.batchId ?? null,
				batchAllocations: input.batchAllocations ?? [],
				quantity: input.quantity,
				unitCost: input.unitCost,
				totalLossCost: input.totalLossCost,
				reason: input.reason,
				source: input.source ?? 'manual',
				idempotencyKey: input.idempotencyKey ?? null,
				referenceOrderId: input.referenceOrderId ?? null,
				notes: input.notes ?? null,
				recordedByUserId: input.recordedByUserId ?? null,
				occurredAt: input.occurredAt ?? new Date(),
				createdAt: new Date()
			};
			losses.push(row);
			return row;
		},
		async createIfNotExists(input) {
			return this.create(input);
		},
		async findByBusiness() {
			return losses;
		},
		async findById() {
			return null;
		}
	};

	return {
		itemsMap,
		losses,
		lockedIdsLog,
		service: new RecipeService(recipeRepo, itemRepo, stockLossRepo)
	};
}

describe('RecipeService Phase 1 fixes', () => {
	it('accounts for sub-assembly operational cost symmetrically and books immediate fixed_batch surplus to stock_losses', async () => {
		const rawFlour = makeItem({
			id: 'raw-1',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 10, // $10 / g (simple numbers)
			purchaseQuantity: 1,
			currentStock: 100,
			batches: [
				{
					id: 'raw-b1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 100,
					remainingQuantity: 100,
					totalCost: 1000,
					unitCost: 10,
					status: 'active'
				}
			]
		});

		// Sub-assembly S: yield 2, fixed_batch, immediate
		// Uses 2g flour ($20 raw) + operational cost $10 for the batch ($5/u) => subUnitCost = $15/u
		const subImmediate = makeItem({
			id: 'sub-1',
			name: 'Merengue Italiano',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 2,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 2,
				activeTimeMinutes: 60,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'immediate',
				shelfLifeValue: null,
				operationalCosts: [
					{
						id: 'op-1',
						name: 'Mano de obra',
						type: 'active',
						durationMinutes: 60,
						ratePerHour: 10,
						isScalable: false
					}
				]
			}
		});

		// Parent P: yield 1, uses 1 unit of S, no own op cost
		const parentCake = makeItem({
			id: 'parent-1',
			name: 'Lemon Pie',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 0,
				batchMode: 'divisible',
				shelfLifePolicy: 'hours',
				shelfLifeValue: 8
			}
		});

		const lines: RecipeLine[] = [
			{
				id: 'l1',
				parentItemId: parentCake.id,
				componentItemId: subImmediate.id,
				quantity: 1,
				unit: 'unit',
				notes: null,
				sortOrder: 0
			},
			{
				id: 'l2',
				parentItemId: subImmediate.id,
				componentItemId: rawFlour.id,
				quantity: 2,
				unit: 'g',
				notes: null,
				sortOrder: 0
			}
		];

		const { itemsMap, losses, lockedIdsLog, service } = createInMemoryHarness(
			[rawFlour, subImmediate, parentCake],
			lines
		);

		const now = new Date('2026-03-15T14:00:00.000Z');
		const result = await service.produceItemBatch('biz-1', parentCake.id, 1, 'Test', {
			referenceOrderId: 'ord-99',
			now
		});

		// Locked all 3 items in sorted order
		expect(lockedIdsLog[0]).toEqual(['parent-1', 'raw-1', 'sub-1']);

		// Parent batch cost should be EXACTLY $15 (1 unit of S used: $20 raw + $10 subOp - $15 surplus credit)
		expect(result.addedBatch.totalCost).toBe(15);
		expect(result.addedBatch.unitCost).toBe(15);
		expect(result.addedBatch.expiresAt).toBe('2026-03-15T22:00:00.000Z');

		// Immediate sub-assembly MUST stay at 0 stock and 0 batches
		expect(itemsMap.get(subImmediate.id)?.currentStock).toBe(0);
		expect(itemsMap.get(subImmediate.id)?.batches).toHaveLength(0);

		// Surplus (1 unit @ $15) booked to stock_losses
		expect(losses).toHaveLength(1);
		expect(losses[0]).toMatchObject({
			itemId: subImmediate.id,
			quantity: 1,
			unitCost: 15,
			totalLossCost: 15,
			reason: 'production_surplus',
			source: 'production_surplus',
			referenceOrderId: 'ord-99'
		});
	});

	it('rejects revertProducedBatch for partially consumed, discarded, or expired batches', async () => {
		const batches: ItemStockBatch[] = [
			{
				id: 'partial',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 3,
				totalCost: 50,
				unitCost: 10,
				status: 'active'
			},
			{
				id: 'discarded',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 5,
				discardedQuantity: 1,
				totalCost: 50,
				unitCost: 10,
				status: 'active'
			},
			{
				id: 'expired',
				createdAt: '2026-03-15T10:00:00.000Z',
				initialQuantity: 5,
				remainingQuantity: 5,
				totalCost: 50,
				unitCost: 10,
				status: 'expired'
			}
		];

		const parent = makeItem({
			id: 'parent-1',
			name: 'Brownie',
			replenishmentMode: 'make',
			currentStock: 13,
			batches
		});

		const { service } = createInMemoryHarness([parent], []);

		await expect(service.revertProducedBatch('biz-1', parent.id, 'partial')).rejects.toThrow(
			/consumido parcialmente, descartado o vencido/
		);
		await expect(service.revertProducedBatch('biz-1', parent.id, 'discarded')).rejects.toThrow(
			/consumido parcialmente, descartado o vencido/
		);
		await expect(service.revertProducedBatch('biz-1', parent.id, 'expired')).rejects.toThrow(
			/consumido parcialmente, descartado o vencido/
		);
	});

	it('stamps expiresAt for hours, end_of_day (using business timezone), days, none, and sub-assembly fixed_batch surplus', async () => {
		const rawFlour = makeItem({
			id: 'raw-flour',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1,
			purchaseQuantity: 1,
			currentStock: 10000,
			batches: [
				{
					id: 'rf-1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 10000,
					remainingQuantity: 10000,
					totalCost: 10000,
					unitCost: 1,
					status: 'active'
				}
			]
		});

		const subCream = makeItem({
			id: 'sub-cream',
			name: 'Crema Chantilly',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 500,
			recipeConfig: {
				yieldQuantity: 500,
				activeTimeMinutes: 10,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'hours',
				shelfLifeValue: 6
			}
		});

		const cakeEndOfDay = makeItem({
			id: 'cake-eod',
			name: 'Torta del Día',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 10,
				batchMode: 'divisible',
				shelfLifePolicy: 'end_of_day',
				shelfLifeValue: null
			}
		});

		const cookieDays = makeItem({
			id: 'cookie-days',
			name: 'Galletitas',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 10,
				batchMode: 'divisible',
				shelfLifePolicy: 'days',
				shelfLifeValue: 3
			}
		});

		const dryMixNone = makeItem({
			id: 'dry-none',
			name: 'Premezcla Seca',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 100,
			recipeConfig: {
				yieldQuantity: 100,
				activeTimeMinutes: 5,
				batchMode: 'divisible',
				shelfLifePolicy: 'none',
				shelfLifeValue: null
			}
		});

		const lines: RecipeLine[] = [
			{ id: 'l-sub', parentItemId: subCream.id, componentItemId: rawFlour.id, quantity: 500, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l-eod', parentItemId: cakeEndOfDay.id, componentItemId: subCream.id, quantity: 200, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l-days', parentItemId: cookieDays.id, componentItemId: rawFlour.id, quantity: 100, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l-none', parentItemId: dryMixNone.id, componentItemId: rawFlour.id, quantity: 100, unit: 'g', notes: null, sortOrder: 0 }
		];

		const itemsMap = new Map<string, Item>(
			[rawFlour, subCream, cakeEndOfDay, cookieDays, dryMixNone].map((i) => [i.id, structuredClone(i)])
		);
		const itemRepo: IItemRepository = {
			async findAllByBusiness() {
				return Array.from(itemsMap.values()).map((i) => structuredClone(i));
			},
			async findById(id) {
				const found = itemsMap.get(id);
				return found ? structuredClone(found) : null;
			},
			async findByIdsForUpdate(ids) {
				return Array.from(new Set(ids))
					.sort()
					.map((id) => itemsMap.get(id))
					.filter((i): i is Item => Boolean(i))
					.map((i) => structuredClone(i));
			},
			async findByCode() {
				return null;
			},
			async create() {
				throw new Error('not used');
			},
			async update(id, _biz, input: UpdateItemInput) {
				const existing = itemsMap.get(id);
				if (!existing) return null;
				const updated = { ...existing, ...input };
				itemsMap.set(id, updated);
				return structuredClone(updated);
			},
			async delete() {
				return false;
			}
		};
		const recipeRepo = {
			async findAllLinesByBusiness() {
				return lines;
			}
		} as unknown as IRecipeRepository;
		const businessRepo = {
			async findById() {
				return {
					id: 'biz-1',
					name: 'Pastelería AR',
					settings: { timezone: 'America/Argentina/Buenos_Aires' }
				};
			}
		} as unknown as IBusinessRepository;

		const reconcileSpy = vi.fn(async () => ({ expiredBatchCount: 0, totalLossCost: 0 }));
		const service = new RecipeService(recipeRepo, itemRepo, undefined, businessRepo, reconcileSpy);

		const now = new Date('2026-03-15T15:00:00.000Z'); // 12:00 ART

		// 1. Produce end_of_day cake (auto-produces 500g fixed_batch subCream with 300g surplus expiring +6h)
		const eodRes = await service.produceItemBatch('biz-1', cakeEndOfDay.id, 1, null, { now });
		expect(reconcileSpy).toHaveBeenCalledWith('biz-1', now);
		expect(eodRes.addedBatch.status).toBe('active');
		expect(eodRes.addedBatch.expiresAt).toBe('2026-03-16T02:59:59.000Z');

		const subAfter = itemsMap.get(subCream.id)!;
		expect(subAfter.currentStock).toBe(300);
		expect(subAfter.batches).toHaveLength(1);
		expect(subAfter.batches?.[0].status).toBe('active');
		expect(subAfter.batches?.[0].expiresAt).toBe('2026-03-15T21:00:00.000Z');

		// 2. Produce days item (+3d)
		const daysRes = await service.produceItemBatch('biz-1', cookieDays.id, 1, null, { now });
		expect(daysRes.addedBatch.status).toBe('active');
		expect(daysRes.addedBatch.expiresAt).toBe('2026-03-18T15:00:00.000Z');

		// 3. Produce none item (null expiresAt)
		const noneRes = await service.produceItemBatch('biz-1', dryMixNone.id, 100, null, { now });
		expect(noneRes.addedBatch.status).toBe('active');
		expect(noneRes.addedBatch.expiresAt).toBeNull();
	});
});
