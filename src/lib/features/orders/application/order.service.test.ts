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
		notifyCustomTopic: async () => {}
	})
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

describe('OrderService Phase 1 fixes', () => {
	it('eliminates ghost stock on immediate fixed_batch orders and books surplus to stock_losses', async () => {
		const rawDough = makeItem({
			id: 'raw-1',
			name: 'Masa',
			replenishmentMode: 'buy',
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
			replenishmentMode: 'make',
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
			async findSalesProductById() {
				return null;
			},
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
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			currentStock: 5000
		});
		const subCream = makeItem({
			id: 'sub-cream',
			name: 'Crema Base',
			replenishmentMode: 'make',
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
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			recipeConfig: { yieldQuantity: 1, activeTimeMinutes: 10, batchMode: 'divisible', shelfLifePolicy: 'none' }
		});
		const prodB = makeItem({
			id: 'prod-b',
			name: 'Torta B',
			replenishmentMode: 'make',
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

	it('cancelOrder with discardProducedStock: true books order_cancellation loss without returning ready stock', async () => {
		const customCake = makeItem({
			id: 'cake-custom',
			name: 'Torta Personalizada',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0,
			batches: []
		});
		const itemsMap = new Map<string, Item>([[customCake.id, structuredClone(customCake)]]);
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

		let storedOrder: OrderWithItems = {
			id: 'ord-cancel-1',
			businessId: 'biz-1',
			orderNumber: 'ORD-0042',
			customerName: 'María',
			status: 'pending',
			paymentStatus: 'partially_paid',
			totalAmount: 10000,
			paidAmount: 5000,
			deliveryDate: new Date('2026-03-20T18:00:00.000Z'),
			notes: null,
			createdAt: new Date(),
			updatedAt: new Date(),
			items: [
				{
					id: 'oi-ready-1',
					orderId: 'ord-cancel-1',
					salesProductId: 'sp-custom',
					productName: 'Torta Cumpleaños María',
					quantity: 2,
					unitPrice: 5000,
					unitCost: 1850,
					fulfillmentType: 'preorder',
					status: 'ready',
					notes: null
				}
			]
		};

		const orderRepo = {
			async findOrderById() {
				return structuredClone(storedOrder);
			},
			async findSalesProductItemsByProductIds(): Promise<SalesProductItemRow[]> {
				return [
					{ id: 'spi-c1', salesProductId: 'sp-custom', itemId: customCake.id, quantity: 1 }
				];
			},
			async updateOrderItemStatus(itemId: string, status: any) {
				storedOrder = {
					...storedOrder,
					items: storedOrder.items.map((i) => (i.id === itemId ? { ...i, status } : i))
				};
			},
			async updateOrder(_orderId: string, _biz: string, patch: any) {
				storedOrder = { ...storedOrder, ...patch };
				return storedOrder;
			}
		} as unknown as IOrderRepository;

		const recipeRepo = {
			async findAllLinesByBusiness() {
				return [];
			}
		} as unknown as IRecipeRepository;

		const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
		const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);

		const cancelled = await orderService.cancelOrder('biz-1', 'ord-cancel-1', {
			discardProducedStock: true,
			recordedByUserId: 'user-1'
		});

		expect(cancelled.status).toBe('cancelled');
		expect(cancelled.items[0].status).toBe('cancelled');
		// Stock MUST NOT be inflated back to 2
		expect(itemsMap.get(customCake.id)?.currentStock).toBe(0);
		// Stock loss booked with source: 'order_cancellation', reason: 'leftover', referenceOrderId
		expect(losses).toHaveLength(1);
		expect(losses[0]).toMatchObject({
			itemId: customCake.id,
			quantity: 2,
			unitCost: 1850,
			totalLossCost: 3700,
			reason: 'leftover',
			source: 'order_cancellation',
			referenceOrderId: 'ord-cancel-1',
			recordedByUserId: 'user-1'
		});
	});

	it('getPreorderForecast is horizon-aware: batch expiring tonight covers today order but reports deficit for Friday order (products, sub-assemblies & raw materials)', async () => {
		const now = new Date('2026-03-16T12:00:00.000Z'); // Monday 12:00Z
		const todayDelivery = new Date('2026-03-16T15:00:00.000Z'); // Monday 15:00Z
		const fridayDelivery = new Date('2026-03-20T15:00:00.000Z'); // Friday 15:00Z

		// Raw milk: 500ml expiring Monday 18:00Z (covers Monday, NOT Friday!)
		const rawMilk = makeItem({
			id: 'raw-milk',
			name: 'Leche Fresca',
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			currentStock: 500,
			batches: [
				{
					id: 'milk-tonight',
					createdAt: '2026-03-16T08:00:00.000Z',
					initialQuantity: 500,
					remainingQuantity: 500,
					totalCost: 500,
					unitCost: 1,
					expiresAt: '2026-03-16T18:00:00.000Z',
					status: 'active'
				}
			]
		});

		// Sub-assembly Chantilly: 500g expiring Monday 18:00Z (covers Monday 300g, NOT Friday 300g!)
		const subChantilly = makeItem({
			id: 'sub-chantilly',
			name: 'Crema Chantilly',
			replenishmentMode: 'make',
			baseUnit: 'g',
			yieldQuantity: 300,
			currentStock: 500,
			recipeConfig: {
				yieldQuantity: 300,
				activeTimeMinutes: 15,
				batchMode: 'divisible',
				shelfLifePolicy: 'hours',
				shelfLifeValue: 6
			},
			batches: [
				{
					id: 'chantilly-tonight',
					createdAt: '2026-03-16T10:00:00.000Z',
					initialQuantity: 500,
					remainingQuantity: 500,
					totalCost: 1000,
					unitCost: 2,
					expiresAt: '2026-03-16T18:00:00.000Z',
					status: 'active'
				}
			]
		});

		// Product A (Torta Chantilly): 0 finished stock, needs 300g subChantilly per cake
		const cakeChantilly = makeItem({
			id: 'prod-cake',
			name: 'Torta Chantilly',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 20,
				batchMode: 'divisible',
				shelfLifePolicy: 'hours',
				shelfLifeValue: 12
			}
		});

		// Product B (Postre en Vaso): 2 units in display expiring Monday 18:00Z (covers Monday 1u, NOT Friday 1u!)
		const cupDessert = makeItem({
			id: 'prod-cup',
			name: 'Postre en Vaso',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 2,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 10,
				batchMode: 'divisible',
				shelfLifePolicy: 'end_of_day',
				shelfLifeValue: null
			},
			batches: [
				{
					id: 'cup-tonight',
					createdAt: '2026-03-16T09:00:00.000Z',
					initialQuantity: 2,
					remainingQuantity: 2,
					totalCost: 400,
					unitCost: 200,
					expiresAt: '2026-03-16T18:00:00.000Z',
					status: 'active'
				}
			]
		});

		const allItems = [rawMilk, subChantilly, cakeChantilly, cupDessert];
		const lines: RecipeLine[] = [
			{
				id: 'rl-cake-ch',
				parentItemId: cakeChantilly.id,
				componentItemId: subChantilly.id,
				quantity: 300,
				unit: 'g',
				notes: null,
				sortOrder: 0
			},
			{
				id: 'rl-ch-milk',
				parentItemId: subChantilly.id,
				componentItemId: rawMilk.id,
				quantity: 300,
				unit: 'ml',
				notes: null,
				sortOrder: 0
			}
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
				id: 'sp-cake',
				businessId: 'biz-1',
				code: 'VTA-001',
				name: 'Torta Chantilly',
				salePrice: 5000,
				description: null,
				isActive: true,
				isShortcut: false,
				createdAt: now
			},
			{
				id: 'sp-cup',
				businessId: 'biz-1',
				code: 'VTA-002',
				name: 'Postre en Vaso',
				salePrice: 1200,
				description: null,
				isActive: true,
				isShortcut: false,
				createdAt: now
			}
		];

		const orderRepo = {
			async findSalesProductsByBusiness() {
				return salesProducts;
			},
			async findSalesProductItemsByProductIds(): Promise<SalesProductItemRow[]> {
				return [
					{ id: 'spi-1', salesProductId: 'sp-cake', itemId: cakeChantilly.id, quantity: 1 },
					{ id: 'spi-2', salesProductId: 'sp-cup', itemId: cupDessert.id, quantity: 1 }
				];
			},
			async findOrdersByBusiness(): Promise<OrderWithItems[]> {
				// Deliberately unsorted (Friday before Monday) to verify chronological processing!
				return [
					{
						id: 'ord-friday',
						businessId: 'biz-1',
						orderNumber: 'ORD-0002',
						customerName: 'Cliente Viernes',
						status: 'pending',
						paymentStatus: 'pending',
						totalAmount: 6200,
						paidAmount: 0,
						deliveryDate: fridayDelivery,
						notes: null,
						createdAt: now,
						updatedAt: now,
						items: [
							{
								id: 'oi-fri-cake',
								orderId: 'ord-friday',
								salesProductId: 'sp-cake',
								productName: 'Torta Chantilly',
								quantity: 1,
								unitPrice: 5000,
								fulfillmentType: 'preorder',
								status: 'pending_delivery',
								notes: null
							},
							{
								id: 'oi-fri-cup',
								orderId: 'ord-friday',
								salesProductId: 'sp-cup',
								productName: 'Postre en Vaso',
								quantity: 1,
								unitPrice: 1200,
								fulfillmentType: 'preorder',
								status: 'pending_delivery',
								notes: null
							}
						]
					},
					{
						id: 'ord-today',
						businessId: 'biz-1',
						orderNumber: 'ORD-0001',
						customerName: 'Cliente Hoy',
						status: 'pending',
						paymentStatus: 'pending',
						totalAmount: 6200,
						paidAmount: 0,
						deliveryDate: todayDelivery,
						notes: null,
						createdAt: now,
						updatedAt: now,
						items: [
							{
								id: 'oi-tod-cake',
								orderId: 'ord-today',
								salesProductId: 'sp-cake',
								productName: 'Torta Chantilly',
								quantity: 1,
								unitPrice: 5000,
								fulfillmentType: 'preorder',
								status: 'pending_delivery',
								notes: null
							},
							{
								id: 'oi-tod-cup',
								orderId: 'ord-today',
								salesProductId: 'sp-cup',
								productName: 'Postre en Vaso',
								quantity: 1,
								unitPrice: 1200,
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

		const forecast = await orderService.getPreorderForecast('biz-1', false, 'all', now);

		// Postre en Vaso: 2 units in display expiring Monday 18:00 covers Monday (1u), NOT Friday (1u) -> deficit = 1!
		const cupDemand = forecast.productDemands.find((p) => p.itemId === cupDessert.id)!;
		expect(cupDemand.totalOrderedQty).toBe(2);
		expect(cupDemand.currentProductStock).toBe(2);
		expect(cupDemand.deficitQuantity).toBe(1);
		expect(cupDemand.isShortage).toBe(true);

		// Crema Chantilly: 500g expiring Monday 18:00 covers Monday cake (300g), NOT Friday cake (300g) -> deficit = 300g!
		const chantillyLine = forecast.subAssemblyForecast.find((s) => s.itemId === subChantilly.id)!;
		expect(chantillyLine.requiredQuantity).toBe(600);
		expect(chantillyLine.currentStock).toBe(500);
		expect(chantillyLine.deficitQuantity).toBe(300);
		expect(chantillyLine.isShortage).toBe(true);

		// Leche Fresca: 300ml needed for Friday's Chantilly deficit; current 500ml expires Monday 18:00 -> deficit = 300ml!
		const milkLine = forecast.rawMaterialForecast.find((r) => r.itemId === rawMilk.id)!;
		expect(milkLine.requiredQuantity).toBe(300);
		expect(milkLine.currentStock).toBe(500);
		expect(milkLine.deficitQuantity).toBe(300);
		expect(milkLine.isShortage).toBe(true);
	});

	it('triggers reconcileExpiredStock at write entry points (confirmOrder & produceOrdersBatch)', async () => {
		const reconcileSpy = vi.fn(async () => ({ expiredBatchCount: 0, totalLossCost: 0 }));
		const orderRepo = {
			async findOrderById() {
				return null;
			}
		} as unknown as IOrderRepository;
		const itemRepo = {} as unknown as IItemRepository;
		const recipeRepo = { async findAllLinesByBusiness() { return []; } } as unknown as IRecipeRepository;
		const recipeService = new RecipeService(recipeRepo, itemRepo);
		const orderService = new OrderService(
			orderRepo,
			itemRepo,
			recipeService,
			undefined,
			undefined,
			reconcileSpy
		);

		await orderService.produceOrdersBatch('biz-1', []);
		expect(reconcileSpy).toHaveBeenCalledTimes(1);
		expect(reconcileSpy).toHaveBeenCalledWith('biz-1');

		await expect(orderService.confirmOrder('biz-1', 'missing-order')).rejects.toThrow();
		expect(reconcileSpy).toHaveBeenCalledTimes(2);
	});
});

describe('OrderService Phase 4 features', () => {
	function createInMemoryHarness(seed: {
		items: Item[];
		recipeLines: RecipeLine[];
		salesProducts: SalesProduct[];
		salesProductItems: SalesProductItemRow[];
		orders?: OrderWithItems[];
	}) {
		const itemsMap = new Map<string, Item>(seed.items.map((i) => [i.id, structuredClone(i)]));
		const ordersList: OrderWithItems[] = (seed.orders ?? []).map((o) => structuredClone(o));
		const losses: StockLoss[] = [];
		let lineSeq = 100;
		let orderSeq = 100;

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

		const recipeRepo: IRecipeRepository = {
			async findAllLinesByBusiness() {
				return seed.recipeLines;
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
				return null;
			},
			async deleteLine() {
				return false;
			}
		};

		const stockLossRepo: IStockLossRepository = {
			async create(input: CreateStockLossInput) {
				const rec: StockLoss = {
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
				losses.push(rec);
				return rec;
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

		const orderRepo: IOrderRepository = {
			async findSalesProductsByBusiness() {
				return seed.salesProducts;
			},
			async findSalesProductItemsByProductIds(ids) {
				return seed.salesProductItems.filter((r) => ids.includes(r.salesProductId));
			},
			async findSalesProductById(id) {
				return seed.salesProducts.find((p) => p.id === id) ?? null;
			},
			async findSalesProductByCode() {
				return null;
			},
			async createSalesProduct() {
				throw new Error('not used');
			},
			async updateSalesProduct() {
				return null;
			},
			async deleteSalesProduct() {
				return false;
			},
			async findOrdersByBusiness() {
				return ordersList.map((o) => structuredClone(o));
			},
			async findOrderById(id) {
				const found = ordersList.find((o) => o.id === id);
				return found ? structuredClone(found) : null;
			},
			async findOrderItemById(lineId) {
				for (const o of ordersList) {
					const found = o.items.find((i) => i.id === lineId);
					if (found) return structuredClone(found);
				}
				return null;
			},
			async createOrderWithItems(orderInput, linesInput) {
				const orderId = `ord-${++orderSeq}`;
				const now = new Date();
				const created: OrderWithItems = {
					id: orderId,
					businessId: orderInput.businessId,
					orderNumber: orderInput.orderNumber,
					customerName: orderInput.customerName,
					status: orderInput.status,
					paymentStatus: orderInput.paymentStatus,
					totalAmount: orderInput.totalAmount,
					paidAmount: orderInput.paidAmount,
					deliveryDate: orderInput.deliveryDate,
					notes: orderInput.notes,
					transactionId: orderInput.transactionId ?? null,
					createdAt: now,
					updatedAt: now,
					items: linesInput.map((l) => ({
						id: `oi-${++lineSeq}`,
						orderId,
						salesProductId: l.salesProductId,
						productName: l.productName,
						quantity: l.quantity,
						unitPrice: l.unitPrice,
						unitCost: l.unitCost ?? 0,
						fulfillmentType: l.fulfillmentType,
						status: l.status,
						deliveryDate: l.deliveryDate ?? null,
						notes: l.notes
					}))
				};
				ordersList.push(structuredClone(created));
				return structuredClone(created);
			},
			async updateOrder(id, _biz, input) {
				const found = ordersList.find((o) => o.id === id);
				if (!found) return null;
				Object.assign(found, input, { updatedAt: new Date() });
				return structuredClone(found);
			},
			async updateOrderItemStatus(lineId, status, unitCost) {
				for (const o of ordersList) {
					const line = o.items.find((i) => i.id === lineId);
					if (line) {
						line.status = status;
						if (unitCost !== undefined) line.unitCost = Math.round(unitCost * 100) / 100;
						return structuredClone(line);
					}
				}
				return null;
			},
			async updateOrderItemUnitCost(lineId, unitCost) {
				for (const o of ordersList) {
					const line = o.items.find((i) => i.id === lineId);
					if (line) {
						line.unitCost = Math.round(unitCost * 100) / 100;
						return structuredClone(line);
					}
				}
				return null;
			}
		};

		const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
		const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);
		return { itemsMap, ordersList, losses, orderService, recipeService };
	}

	it('consolidates produceOrdersBatch with useDisplayStock = false: 4u + 4u of yield-12 fixed_batch produces 12u (4u surplus, NOT 24u) and syncs FIFO unit_cost', async () => {
		const rawFlour = makeItem({
			id: 'raw-flour',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1, // intentionally stale reference cost vs real FIFO batch cost $2.50/g
			purchaseQuantity: 1,
			currentStock: 5000,
			batches: [
				{
					id: 'fb-1',
					createdAt: '2026-03-10T08:00:00.000Z',
					initialQuantity: 5000,
					remainingQuantity: 5000,
					totalCost: 12500,
					unitCost: 2.5,
					status: 'active'
				}
			]
		});
		const cupcake = makeItem({
			id: 'prep-cupcake',
			name: 'Cupcake Vainilla',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 12,
			currentStock: 10, // existing display stock should be ignored when useDisplayStock = false
			batches: [
				{
					id: 'cb-existing',
					createdAt: '2026-03-14T08:00:00.000Z',
					initialQuantity: 10,
					remainingQuantity: 10,
					totalCost: 500,
					unitCost: 50,
					status: 'active'
				}
			],
			recipeConfig: {
				yieldQuantity: 12,
				activeTimeMinutes: 20,
				batchMode: 'fixed_batch',
				shelfLifePolicy: 'days',
				shelfLifeValue: 3
			}
		});

		const harness = createInMemoryHarness({
			items: [rawFlour, cupcake],
			recipeLines: [
				{
					id: 'rl-1',
					parentItemId: cupcake.id,
					componentItemId: rawFlour.id,
					quantity: 240, // 240g per 12-unit batch => 240 * $2.5 = $600 / 12 = $50/unit FIFO
					unit: 'g',
					notes: null,
					sortOrder: 0
				}
			],
			salesProducts: [
				{
					id: 'sp-cupcake',
					businessId: 'biz-1',
					code: 'VTA-001',
					name: 'Cupcake Vainilla',
					salePrice: 120,
					description: null,
					isActive: true,
					isShortcut: true,
					createdAt: new Date('2026-03-10T00:00:00.000Z')
				}
			],
			salesProductItems: [
				{ id: 'spi-1', salesProductId: 'sp-cupcake', itemId: cupcake.id, quantity: 1 }
			]
		});

		const orderA = await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Ana',
			lines: [{ salesProductId: 'sp-cupcake', quantity: 4, fulfillmentType: 'preorder' }]
		});
		const orderB = await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Beto',
			lines: [{ salesProductId: 'sp-cupcake', quantity: 4, fulfillmentType: 'preorder' }]
		});

		const res = await harness.orderService.produceOrdersBatch(
			'biz-1',
			[orderA.id, orderB.id],
			false
		);

		expect(res).toEqual({ processedOrdersCount: 2, processedLinesCount: 2 });

		// Only 1 batch of 12 was produced (240g flour consumed, NOT 480g!)
		expect(harness.itemsMap.get(rawFlour.id)?.currentStock).toBe(4760);

		// Existing 10u display stock untouched + 4u surplus from consolidated batch of 12 = 14u!
		const updatedCupcake = harness.itemsMap.get(cupcake.id)!;
		expect(updatedCupcake.currentStock).toBe(14);
		const surplusBatch = (updatedCupcake.batches ?? []).find((b) => b.id !== 'cb-existing');
		expect(surplusBatch).toBeDefined();
		expect(surplusBatch!.remainingQuantity).toBe(4);
		expect(surplusBatch!.expiresAt).toBeTruthy();

		// Both orders' lines marked ready and synced with true FIFO unitCost ($50/unit, NOT stale $20!)
		const reloadedA = harness.ordersList.find((o) => o.id === orderA.id)!;
		const reloadedB = harness.ordersList.find((o) => o.id === orderB.id)!;
		expect(reloadedA.items[0].status).toBe('ready');
		expect(reloadedB.items[0].status).toBe('ready');
		expect(reloadedA.items[0].unitCost).toBe(50);
		expect(reloadedB.items[0].unitCost).toBe(50);
	});

	it('supports per-line delivery_date and multi-date horizon forecasting (Hoy vs Mañana in same order)', async () => {
		const now = new Date('2026-03-16T14:00:00.000Z'); // 11:00 Buenos Aires
		const todayDelivery = new Date('2026-03-16T20:00:00.000Z'); // Today 17:00 BA
		const tomorrowDelivery = new Date('2026-03-17T18:00:00.000Z'); // Tomorrow 15:00 BA

		const rawSugar = makeItem({
			id: 'raw-sugar',
			name: 'Azúcar',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1,
			purchaseQuantity: 1,
			currentStock: 1000
		});
		const tartToday = makeItem({
			id: 'prep-tart-a',
			name: 'Tarta Hoy',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0
		});
		const tartTomorrow = makeItem({
			id: 'prep-tart-b',
			name: 'Tarta Mañana',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0
		});

		const harness = createInMemoryHarness({
			items: [rawSugar, tartToday, tartTomorrow],
			recipeLines: [
				{
					id: 'rl-a',
					parentItemId: tartToday.id,
					componentItemId: rawSugar.id,
					quantity: 100,
					unit: 'g',
					notes: null,
					sortOrder: 0
				},
				{
					id: 'rl-b',
					parentItemId: tartTomorrow.id,
					componentItemId: rawSugar.id,
					quantity: 250,
					unit: 'g',
					notes: null,
					sortOrder: 0
				}
			],
			salesProducts: [
				{
					id: 'sp-a',
					businessId: 'biz-1',
					code: 'VTA-001',
					name: 'Tarta Hoy',
					salePrice: 1000,
					description: null,
					isActive: true,
					isShortcut: false,
					createdAt: now
				},
				{
					id: 'sp-b',
					businessId: 'biz-1',
					code: 'VTA-002',
					name: 'Tarta Mañana',
					salePrice: 1500,
					description: null,
					isActive: true,
					isShortcut: false,
					createdAt: now
				}
			],
			salesProductItems: [
				{ id: 'spi-a', salesProductId: 'sp-a', itemId: tartToday.id, quantity: 1 },
				{ id: 'spi-b', salesProductId: 'sp-b', itemId: tartTomorrow.id, quantity: 1 }
			]
		});

		// Create ONE order containing lines for different delivery dates (tomorrow listed first!)
		const multiDateOrder = await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Clara',
			lines: [
				{
					salesProductId: 'sp-b',
					quantity: 1,
					fulfillmentType: 'preorder',
					deliveryDate: tomorrowDelivery
				},
				{
					salesProductId: 'sp-a',
					quantity: 2,
					fulfillmentType: 'preorder',
					deliveryDate: todayDelivery
				}
			]
		});

		// Order-level deliveryDate defaults to earliest non-null line date (todayDelivery)
		expect(multiDateOrder.deliveryDate?.toISOString()).toBe(todayDelivery.toISOString());
		expect(multiDateOrder.items[0].deliveryDate?.toISOString()).toBe(tomorrowDelivery.toISOString());
		expect(multiDateOrder.items[1].deliveryDate?.toISOString()).toBe(todayDelivery.toISOString());

		// Forecast for 'today' includes ONLY Tarta Hoy (2u -> 200g sugar)
		const todayForecast = await harness.orderService.getPreorderForecast('biz-1', false, 'today', now);
		expect(todayForecast.pendingOrdersCount).toBe(1);
		expect(todayForecast.pendingPreorderLinesCount).toBe(1);
		expect(todayForecast.productDemands.map((p) => p.itemId)).toEqual([tartToday.id]);
		expect(todayForecast.rawMaterialForecast[0].requiredQuantity).toBe(200);

		// Forecast for '2d' (tomorrow) includes ONLY Tarta Mañana (1u -> 250g sugar)
		const tomorrowForecast = await harness.orderService.getPreorderForecast('biz-1', false, '2d', now);
		expect(tomorrowForecast.pendingOrdersCount).toBe(1);
		expect(tomorrowForecast.pendingPreorderLinesCount).toBe(1);
		expect(tomorrowForecast.productDemands.map((p) => p.itemId)).toEqual([tartTomorrow.id]);
		expect(tomorrowForecast.rawMaterialForecast[0].requiredQuantity).toBe(250);

		// Raw material ATP across 'all' commits 450g (200g + 250g), leaving 550g availableToPromise
		const atpMap = await harness.orderService.getRawMaterialAtpMap('biz-1', now);
		expect(atpMap[rawSugar.id]).toEqual({
			activeStock: 1000,
			committedQty: 450,
			availableToPromise: 550
		});
	});

	it('enables Counter POS JIT on immediate prepared products, syncs true FIFO unit_cost, exposes ATP warnings, and rejects when raw materials are insufficient', async () => {
		const rawMilk = makeItem({
			id: 'raw-milk',
			name: 'Leche',
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			referenceCost: 1, // stale reference cost
			purchaseQuantity: 1,
			currentStock: 500,
			batches: [
				{
					id: 'mb-1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 500,
					remainingQuantity: 500,
					totalCost: 2000,
					unitCost: 4, // actual FIFO cost = $4/ml
					status: 'active'
				}
			]
		});
		const immediateLatte = makeItem({
			id: 'prep-latte',
			name: 'Latte Fresco',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 3,
				batchMode: 'divisible',
				shelfLifePolicy: 'immediate',
				shelfLifeValue: null
			}
		});

		const harness = createInMemoryHarness({
			items: [rawMilk, immediateLatte],
			recipeLines: [
				{
					id: 'rl-latte',
					parentItemId: immediateLatte.id,
					componentItemId: rawMilk.id,
					quantity: 200, // 200ml per latte => $800 FIFO unit cost
					unit: 'ml',
					notes: null,
					sortOrder: 0
				}
			],
			salesProducts: [
				{
					id: 'sp-latte',
					businessId: 'biz-1',
					code: 'VTA-010',
					name: 'Latte Fresco',
					salePrice: 2500,
					description: null,
					isActive: true,
					isShortcut: true,
					createdAt: new Date('2026-03-15T00:00:00.000Z')
				}
			],
			salesProductItems: [
				{ id: 'spi-latte', salesProductId: 'sp-latte', itemId: immediateLatte.id, quantity: 1 }
			]
		});

		// Create a confirmed preorder for 2 lattes (commits 400ml out of 500ml => ATP = 100ml < 200ml needed for 1 latte!)
		await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Preorder Client',
			lines: [{ salesProductId: 'sp-latte', quantity: 2, fulfillmentType: 'preorder' }]
		});

		const availabilityMap = await harness.orderService.getProductAvailabilityMap('biz-1');
		expect(availabilityMap['sp-latte']).toEqual({
			shelfStock: 0,
			maxProducibleNow: 2, // 500ml / 200ml = 2 lattes producible right now
			hasImmediateComponent: true,
			atpWarningMaterials: ['Leche'] // ATP is 100ml < 200ml required for 1 latte
		});

		// Execute Counter POS JIT immediate sale for 2 lattes (400ml) -> succeeds!
		const jitOrder = await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Walk-in',
			lines: [{ salesProductId: 'sp-latte', quantity: 2, fulfillmentType: 'immediate' }]
		});

		expect(jitOrder.status).toBe('completed');
		expect(jitOrder.items[0].status).toBe('delivered');
		expect(jitOrder.items[0].unitCost).toBe(800); // true FIFO cost (200ml * $4)
		expect(harness.itemsMap.get(immediateLatte.id)?.currentStock).toBe(0);
		expect(harness.itemsMap.get(immediateLatte.id)?.batches).toHaveLength(0);
		expect(harness.itemsMap.get(rawMilk.id)?.currentStock).toBe(100);

		// Next immediate sale for 1 latte needs 200ml but only 100ml remains -> rejects cleanly!
		await expect(
			harness.orderService.createOrder({
				businessId: 'biz-1',
				customerName: 'Walk-in 2',
				lines: [{ salesProductId: 'sp-latte', quantity: 1, fulfillmentType: 'immediate' }]
			})
		).rejects.toThrow(/Stock insuficiente/i);
		expect(harness.itemsMap.get(rawMilk.id)?.currentStock).toBe(100);
	});

	it('progresses partial lines via markOrderItemReady and deliverOrderItemJustInTime without double-deducting inventory', async () => {
		const rawCocoa = makeItem({
			id: 'raw-cocoa',
			name: 'Cacao',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 5,
			purchaseQuantity: 1,
			currentStock: 500,
			batches: [
				{
					id: 'cb-1',
					createdAt: '2026-03-15T08:00:00.000Z',
					initialQuantity: 500,
					remainingQuantity: 500,
					totalCost: 2500,
					unitCost: 5,
					status: 'active'
				}
			]
		});
		const brownie = makeItem({
			id: 'prep-brownie',
			name: 'Brownie',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			yieldQuantity: 1,
			currentStock: 0
		});

		const harness = createInMemoryHarness({
			items: [rawCocoa, brownie],
			recipeLines: [
				{
					id: 'rl-br',
					parentItemId: brownie.id,
					componentItemId: rawCocoa.id,
					quantity: 50,
					unit: 'g',
					notes: null,
					sortOrder: 0
				}
			],
			salesProducts: [
				{
					id: 'sp-br',
					businessId: 'biz-1',
					code: 'VTA-020',
					name: 'Brownie',
					salePrice: 900,
					description: null,
					isActive: true,
					isShortcut: false,
					createdAt: new Date('2026-03-15T00:00:00.000Z')
				}
			],
			salesProductItems: [
				{ id: 'spi-br', salesProductId: 'sp-br', itemId: brownie.id, quantity: 1 }
			]
		});

		const order = await harness.orderService.createOrder({
			businessId: 'biz-1',
			customerName: 'Diego',
			lines: [
				{ salesProductId: 'sp-br', quantity: 2, fulfillmentType: 'preorder' },
				{ salesProductId: 'sp-br', quantity: 1, fulfillmentType: 'preorder' }
			]
		});
		const [line1, line2] = order.items;

		// 1) Mark line 1 ready -> deducts 100g cocoa, order remains pending
		const afterReady = await harness.orderService.markOrderItemReady('biz-1', order.id, line1.id, false);
		expect(afterReady.status).toBe('pending');
		expect(afterReady.items.find((i) => i.id === line1.id)?.status).toBe('ready');
		expect(afterReady.items.find((i) => i.id === line1.id)?.unitCost).toBe(250);
		expect(harness.itemsMap.get(rawCocoa.id)?.currentStock).toBe(400);

		// 2) Deliver line 1 (already ready) -> NO extra cocoa deducted, order still pending
		const afterDeliver1 = await harness.orderService.deliverOrderItemJustInTime(
			'biz-1',
			order.id,
			line1.id,
			false
		);
		expect(afterDeliver1.status).toBe('pending');
		expect(afterDeliver1.items.find((i) => i.id === line1.id)?.status).toBe('delivered');
		expect(harness.itemsMap.get(rawCocoa.id)?.currentStock).toBe(400);

		// 3) Deliver line 2 (still pending_delivery) -> deducts 50g cocoa, order becomes completed!
		const afterDeliver2 = await harness.orderService.deliverOrderItemJustInTime(
			'biz-1',
			order.id,
			line2.id,
			false
		);
		expect(afterDeliver2.status).toBe('completed');
		expect(afterDeliver2.items.every((i) => i.status === 'delivered')).toBe(true);
		expect(afterDeliver2.items.find((i) => i.id === line2.id)?.unitCost).toBe(250);
		expect(harness.itemsMap.get(rawCocoa.id)?.currentStock).toBe(350);
	});
});
