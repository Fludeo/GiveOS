import { describe, expect, it, vi } from 'vitest';
import type { Item, UpdateItemInput } from '#lib/features/items/domain/item.entity';
import type { IItemRepository } from '#lib/features/items/domain/item.repository';
import type { CreateStockLossInput, StockLoss } from '#lib/features/items/domain/stock-loss.entity';
import type { IStockLossRepository } from '#lib/features/items/domain/stock-loss.repository';
import type { RecipeLine } from '#lib/features/recipes/domain/recipe.entity';
import type { IRecipeRepository } from '#lib/features/recipes/domain/recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import type { OrderWithItems, SalesProduct, SalesProductItemRow } from '../domain/order.entity';
import type { IOrderRepository } from '../domain/order.repository';
import { OrderService } from './order.service';

vi.mock('#lib/server/db/index', () => ({
	runInTransaction: async <T>(fn: () => Promise<T>) => fn()
}));

vi.mock('#lib/features/notifications/application/push-notification.service', () => ({
	getPushNotificationService: () => ({
		notifyUnconfirmedOrder: async () => {}
	})
}));

function makeItem(overrides: Partial<Item> & Pick<Item, 'id' | 'name' | 'type'>): Item {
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

describe('OrderService Phase 1 fixes', () => {
	it('eliminates ghost stock on immediate fixed_batch orders and books surplus to stock_losses', async () => {
		const rawDough = makeItem({
			id: 'raw-1',
			name: 'Masa',
			type: 'raw_material',
			baseUnit: 'g',
			referenceCost: 2,
			purchaseQuantity: 1,
			currentStock: 1000,
			batches: [
				{
					id: 'rb-1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 1000,
					remainingQuantity: 1000,
					totalCost: 2000,
					unitCost: 2,
					status: 'active'
				}
			]
		});
		const immediateWaffle = makeItem({
			id: 'waffle-1',
			name: 'Waffle Fresco',
			type: 'prepared',
			baseUnit: 'unit',
			yieldQuantity: 6,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 6,
				activeTimeMinutes: 10,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'immediate',
				shelfLifeValue: null
			}
		});

		const itemsMap = new Map<string, Item>([
			[rawDough.id, structuredClone(rawDough)],
			[immediateWaffle.id, structuredClone(immediateWaffle)]
		]);
		const losses: StockLoss[] = [];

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

		const lines: RecipeLine[] = [
			{
				id: 'rl-1',
				parentItemId: immediateWaffle.id,
				componentItemId: rawDough.id,
				quantity: 60, // 60g per 6-unit batch => $120 batch => $20/unit
				unit: 'g',
				notes: null,
				sortOrder: 0
			}
		];
		const recipeRepo: IRecipeRepository = {
			async findAllLinesByBusiness() {
				return lines;
			},
			async findLinesByParentId() {
				return [];
			},
			async findLineById() {
				return null;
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
					itemTypeSnapshot: input.itemTypeSnapshot,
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

		const order: OrderWithItems = {
			id: 'ord-1',
			businessId: 'biz-1',
			orderNumber: 'ORD-0001',
			customerName: 'Ana',
			status: 'pending',
			paymentStatus: 'pending',
			totalAmount: 500,
			paidAmount: 0,
			deliveryDate: new Date('2026-03-16T15:00:00.000Z'),
			notes: null,
			createdAt: new Date('2026-03-15T10:00:00.000Z'),
			updatedAt: new Date('2026-03-15T10:00:00.000Z'),
			items: [
				{
					id: 'oi-1',
					orderId: 'ord-1',
					salesProductId: 'sp-waffle',
					productName: 'Waffle Fresco',
					quantity: 2, // Orders 2 out of 6 yield -> surplus = 4
					unitPrice: 250,
					unitCost: 20,
					fulfillmentType: 'preorder',
					status: 'pending_delivery',
					notes: null
				}
			]
		};

		const orderRepo = {
			async findOrderById() {
				return structuredClone(order);
			},
			async findSalesProductItemsByProductIds(): Promise<SalesProductItemRow[]> {
				return [{ id: 'spi-1', salesProductId: 'sp-waffle', itemId: immediateWaffle.id, quantity: 1 }];
			},
			async updateOrderItemStatus(lineId: string, status: OrderWithItems['items'][number]['status']) {
				const line = order.items.find((i) => i.id === lineId);
				if (line) line.status = status;
			}
		} as unknown as IOrderRepository;

		const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
		const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);

		await orderService.markOrderItemReady('biz-1', 'ord-1', 'oi-1', true);

		// Immediate item MUST have 0 stock and 0 batches (zero ghost stock!)
		expect(itemsMap.get(immediateWaffle.id)?.currentStock).toBe(0);
		expect(itemsMap.get(immediateWaffle.id)?.batches).toHaveLength(0);

		// Raw material deducted for 1 full batch of 6 (60g)
		expect(itemsMap.get(rawDough.id)?.currentStock).toBe(940);

		// Surplus 4 units booked to stock_losses with referenceOrderId = 'ord-1'
		expect(losses).toHaveLength(1);
		expect(losses[0]).toMatchObject({
			itemId: immediateWaffle.id,
			quantity: 4,
			unitCost: 20,
			totalLossCost: 80,
			reason: 'production_surplus',
			source: 'production_surplus',
			referenceOrderId: 'ord-1'
		});
	});

	it('accumulates subAssemblyBatchesMap inside BFS loop in getPreorderForecast for multi-visit fixed_batch sub-assemblies', async () => {
		// Reproduces #9 Correction #1 exact scenario:
		// Cream (yield 500, fixed_batch, none):
		//   Product A needs 300 -> 1 batch (surplus 200)
		//   Product B needs 250 -> reuses 200, deficit 50 -> 1 more batch (total 2 batches, raw exploded for 2 batches!)
		const rawMilk = makeItem({
			id: 'raw-milk',
			name: 'Leche',
			type: 'raw_material',
			baseUnit: 'ml',
			currentStock: 5000
		});
		const subCream = makeItem({
			id: 'sub-cream',
			name: 'Crema Base',
			type: 'prepared',
			baseUnit: 'g',
			yieldQuantity: 500,
			prepTimeMinutes: 30,
			recipeConfig: {
				yieldQuantity: 500,
				activeTimeMinutes: 30,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'days',
				shelfLifeValue: 2
			}
		});
		const prodA = makeItem({
			id: 'prod-a',
			name: 'Torta A',
			type: 'prepared',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 10, batchMode: 'divisible', shelfLifePolicy: 'none' }
		});
		const prodB = makeItem({
			id: 'prod-b',
			name: 'Torta B',
			type: 'prepared',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 10, batchMode: 'divisible', shelfLifePolicy: 'none' }
		});

		const allItems = [rawMilk, subCream, prodA, prodB];
		const lines: RecipeLine[] = [
			{ id: 'l1', parentItemId: prodA.id, componentItemId: subCream.id, quantity: 300, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l2', parentItemId: prodB.id, componentItemId: subCream.id, quantity: 250, unit: 'g', notes: null, sortOrder: 0 },
			{ id: 'l3', parentItemId: subCream.id, componentItemId: rawMilk.id, quantity: 500, unit: 'ml', notes: null, sortOrder: 0 }
		];

		const itemRepo = {
			async findAllByBusiness() {
				return allItems;
			}
		} as unknown as IItemRepository;

		const recipeRepo = {
			async findAllLinesByBusiness() {
				return lines;
			}
		} as unknown as IRecipeRepository;

		const salesProducts: SalesProduct[] = [
			{
				id: 'sp-a',
				businessId: 'biz-1',
				code: 'VTA-001',
				name: 'Torta A',
				salePrice: 1000,
				description: null,
				isActive: true,
				isShortcut: false,
				createdAt: new Date()
			},
			{
				id: 'sp-b',
				businessId: 'biz-1',
				code: 'VTA-002',
				name: 'Torta B',
				salePrice: 1000,
				description: null,
				isActive: true,
				isShortcut: false,
				createdAt: new Date()
			}
		];

		const orderRepo = {
			async findSalesProductsByBusiness() {
				return salesProducts;
			},
			async findSalesProductItemsByProductIds(): Promise<SalesProductItemRow[]> {
				return [
					{ id: 'spi-a', salesProductId: 'sp-a', itemId: prodA.id, quantity: 1 },
					{ id: 'spi-b', salesProductId: 'sp-b', itemId: prodB.id, quantity: 1 }
				];
			},
			async findOrdersByBusiness(): Promise<OrderWithItems[]> {
				return [
					{
						id: 'ord-1',
						businessId: 'biz-1',
						orderNumber: 'ORD-0001',
						customerName: 'Cliente 1',
						status: 'pending',
						paymentStatus: 'pending',
						totalAmount: 2000,
						paidAmount: 0,
						deliveryDate: new Date('2026-03-20T15:00:00.000Z'),
						notes: null,
						createdAt: new Date(),
						updatedAt: new Date(),
						items: [
							{
								id: 'oi-a',
								orderId: 'ord-1',
								salesProductId: 'sp-a',
								productName: 'Torta A',
								quantity: 1,
								unitPrice: 1000,
								fulfillmentType: 'preorder',
								status: 'pending_delivery',
								notes: null
							},
							{
								id: 'oi-b',
								orderId: 'ord-1',
								salesProductId: 'sp-b',
								productName: 'Torta B',
								quantity: 1,
								unitPrice: 1000,
								fulfillmentType: 'preorder',
								status: 'pending_delivery',
								notes: null
							}
						]
					}
				];
			}
		} as unknown as IOrderRepository;

		const recipeService = new RecipeService(recipeRepo, itemRepo);
		const orderService = new OrderService(orderRepo, itemRepo, recipeService);

		const forecast = await orderService.getPreorderForecast('biz-1', false, 'all');
		const creamLine = forecast.subAssemblyForecast.find((s) => s.itemId === subCream.id);
		expect(creamLine).toBeDefined();
		expect(creamLine?.shelfLifePolicy).toBe('days');
		expect(creamLine?.shelfLifeValue).toBe(2);
		expect(creamLine?.requiredQuantity).toBe(550);
		expect(creamLine?.batchesNeededForDeficit).toBe(2);
		expect(creamLine?.laborMinutesForDeficit).toBe(60); // 2 batches * 30 min

		const milkLine = forecast.rawMaterialForecast.find((r) => r.itemId === rawMilk.id);
		expect(milkLine?.requiredQuantity).toBe(1000); // 2 batches * 500 ml
	});
});
