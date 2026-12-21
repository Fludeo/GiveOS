import { AsyncLocalStorage } from 'node:async_hooks';
import { describe, expect, it, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '#lib/server/db/schema';
import type { AppDb } from '#lib/server/db/index';
import { DrizzleItemRepository } from '#lib/features/items/infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '#lib/features/items/infrastructure/drizzle-stock-loss.repository';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import { DrizzleOrderRepository } from './drizzle-order.repository';
import { OrderService } from '../application/order.service';

const testTxStorage = new AsyncLocalStorage<AppDb>();
let activeTestDb: AppDb | null = null;

vi.mock('#lib/server/db/index', () => ({
	getActiveDb: (fallback?: AppDb) => testTxStorage.getStore() ?? fallback ?? activeTestDb!,
	runInTransaction: async <T>(fn: () => Promise<T>): Promise<T> => {
		if (testTxStorage.getStore()) return fn();
		if (!activeTestDb) return fn();
		return activeTestDb.transaction(async (tx) => {
			return testTxStorage.run(tx as unknown as AppDb, fn);
		});
	}
}));

vi.mock('#lib/features/notifications/application/push-notification.service', () => ({
	getPushNotificationService: () => ({
		notifyCustomTopic: async () => {}
	})
}));

describe('PGlite integration: Phase 4 migrations, per-line delivery_date, consolidated batch, Counter JIT & ATP', () => {
	it('runs all Drizzle migrations including order_items.delivery_date and executes Phase 4 end-to-end flows on real PGlite', async () => {
		const client = new PGlite();
		const db = drizzle(client, { schema }) as unknown as AppDb;
		activeTestDb = db;

		try {
			await migrate(db as any, { migrationsFolder: './drizzle' });

			const [biz] = await db
				.insert(schema.businesses)
				.values({ name: 'Pastelería Fase 4' })
				.returning();

			const itemRepo = new DrizzleItemRepository(db);
			const stockLossRepo = new DrizzleStockLossRepository(db);
			const recipeRepo = new DrizzleRecipeRepository(db);
			const orderRepo = new DrizzleOrderRepository(db);
			const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
			const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);

			// Seed raw material with FIFO batch cost $3/g (referenceCost intentionally stale at $1)
			const flour = await itemRepo.create({
				businessId: biz.id,
				code: 'INS-001',
				name: 'Harina 0000',
				replenishmentMode: 'buy',
				baseUnit: 'g',
				referenceCost: 1,
				purchaseQuantity: 1,
				currentStock: 2000,
				batches: [
					{
						id: 'batch-flour-1',
						createdAt: '2026-03-15T08:00:00.000Z',
						initialQuantity: 2000,
						remainingQuantity: 2000,
						totalCost: 6000,
						unitCost: 3,
						status: 'active'
					}
				]
			});

			// Seed fixed_batch prepared item (yield 12, 240g flour/batch => $720/batch => $60/unit FIFO)
			const cookie = await itemRepo.create({
				businessId: biz.id,
				code: 'ELB-001',
				name: 'Cookie Choco',
				replenishmentMode: 'make',
				baseUnit: 'unit',
				yieldQuantity: 12,
				referenceCost: 0,
				purchaseQuantity: 1,
				currentStock: 0,
				recipeConfig: {
					yieldQuantity: 12,
					activeTimeMinutes: 15,
					batchMode: 'fixed_batch',
					shelfLifePolicy: 'days',
					shelfLifeValue: 5
				}
			});
			await recipeRepo.createLine({
				parentItemId: cookie.id,
				componentItemId: flour.id,
				quantity: 240,
				unit: 'g'
			});

			// Seed immediate prepared item (divisible, 100g flour/unit => $300/unit FIFO)
			const crepe = await itemRepo.create({
				businessId: biz.id,
				code: 'ELB-002',
				name: 'Crepe al Momento',
				replenishmentMode: 'make',
				baseUnit: 'unit',
				yieldQuantity: 1,
				referenceCost: 0,
				purchaseQuantity: 1,
				currentStock: 0,
				recipeConfig: {
					yieldQuantity: 1,
					activeTimeMinutes: 5,
					batchMode: 'divisible',
					shelfLifePolicy: 'immediate',
					shelfLifeValue: null
				}
			});
			await recipeRepo.createLine({
				parentItemId: crepe.id,
				componentItemId: flour.id,
				quantity: 100,
				unit: 'g'
			});

			const spCookie = await orderService.createSalesProduct({
				businessId: biz.id,
				name: 'Cookie Choco',
				salePrice: 150,
				components: [{ itemId: cookie.id, quantity: 1 }]
			});
			const spCrepe = await orderService.createSalesProduct({
				businessId: biz.id,
				name: 'Crepe al Momento',
				salePrice: 700,
				components: [{ itemId: crepe.id, quantity: 1 }]
			});

			// 1. Per-line delivery_date persistence & multi-date horizon forecast
			const now = new Date('2026-03-16T14:00:00.000Z');
			const todayDate = new Date('2026-03-16T21:00:00.000Z');
			const tomorrowDate = new Date('2026-03-17T18:00:00.000Z');

			const orderA = await orderService.createOrder({
				businessId: biz.id,
				customerName: 'Cliente A',
				lines: [
					{
						salesProductId: spCookie.id,
						quantity: 4,
						fulfillmentType: 'preorder',
						deliveryDate: todayDate
					},
					{
						salesProductId: spCrepe.id,
						quantity: 2,
						fulfillmentType: 'preorder',
						deliveryDate: tomorrowDate
					}
				]
			});
			const orderB = await orderService.createOrder({
				businessId: biz.id,
				customerName: 'Cliente B',
				lines: [
					{
						salesProductId: spCookie.id,
						quantity: 4,
						fulfillmentType: 'preorder',
						deliveryDate: todayDate
					}
				]
			});

			// Persisted in DB and reloaded cleanly
			const reloadedA = (await orderRepo.findOrderById(orderA.id, biz.id))!;
			expect(reloadedA.deliveryDate?.toISOString()).toBe(todayDate.toISOString());
			expect(reloadedA.items[0].deliveryDate?.toISOString()).toBe(todayDate.toISOString());
			expect(reloadedA.items[1].deliveryDate?.toISOString()).toBe(tomorrowDate.toISOString());

			// Horizon 'today' sees only the 8 cookies (2 lines), NOT tomorrow's crepes
			const forecastToday = await orderService.getPreorderForecast(biz.id, false, 'today', now);
			expect(forecastToday.pendingPreorderLinesCount).toBe(2);
			expect(forecastToday.productDemands.map((d) => d.itemId)).toEqual([cookie.id]);

			// Horizon '2d' sees only tomorrow's 2 crepes (1 line)
			const forecastTomorrow = await orderService.getPreorderForecast(biz.id, false, '2d', now);
			expect(forecastTomorrow.pendingPreorderLinesCount).toBe(1);
			expect(forecastTomorrow.productDemands.map((d) => d.itemId)).toEqual([crepe.id]);

			// Raw material ATP across 'all': 1 batch of 12 cookies (240g) + 2 crepes (200g) = 440g committed
			const atpMap = await orderService.getRawMaterialAtpMap(biz.id, now);
			expect(atpMap[flour.id]).toEqual({
				activeStock: 2000,
				committedQty: 440,
				availableToPromise: 1560
			});

			// 2. Consolidated produceOrdersBatch (useDisplayStock = false) on Order B + Order A:
			// Order A has 4u cookie + 2u crepe; Order B has 4u cookie -> 8u cookies => 1 batch of 12 (4u surplus!), 2u crepes (0 stock)
			const batchRes = await orderService.produceOrdersBatch(
				biz.id,
				[orderA.id, orderB.id],
				false
			);
			expect(batchRes).toEqual({ processedOrdersCount: 2, processedLinesCount: 3 });

			const cookieAfter = (await itemRepo.findById(cookie.id, biz.id))!;
			expect(cookieAfter.currentStock).toBe(4); // 12 produced - 8 used = 4 surplus (NOT 24 - 8 = 16!)
			expect((cookieAfter.batches ?? []).some((b) => b.remainingQuantity === 4 && Boolean(b.expiresAt))).toBe(true);

			const crepeAfter = (await itemRepo.findById(crepe.id, biz.id))!;
			expect(crepeAfter.currentStock).toBe(0);
			expect(crepeAfter.batches).toHaveLength(0);

			// Flour consumed: 240g (1 batch of 12 cookies) + 200g (2 crepes) = 440g => 1560g left
			const flourAfterBatch = (await itemRepo.findById(flour.id, biz.id))!;
			expect(flourAfterBatch.currentStock).toBe(1560);

			// True FIFO unitCost persisted on order_items in DB!
			const dbOrderA = (await orderRepo.findOrderById(orderA.id, biz.id))!;
			const dbOrderB = (await orderRepo.findOrderById(orderB.id, biz.id))!;
			expect(dbOrderA.items[0].status).toBe('ready');
			expect(dbOrderA.items[0].unitCost).toBe(60);
			expect(dbOrderA.items[1].status).toBe('ready');
			expect(dbOrderA.items[1].unitCost).toBe(300);
			expect(dbOrderB.items[0].status).toBe('ready');
			expect(dbOrderB.items[0].unitCost).toBe(60);

			// 3. Counter POS JIT on immediate product (Crepe): 3u => 300g flour consumed, 0 stock on crepe, FIFO $300/u
			const jitOrder = await orderService.createOrder({
				businessId: biz.id,
				customerName: 'Mostrador',
				lines: [{ salesProductId: spCrepe.id, quantity: 3, fulfillmentType: 'immediate' }]
			});
			expect(jitOrder.status).toBe('completed');
			expect(jitOrder.items[0].unitCost).toBe(300);
			expect((await itemRepo.findById(crepe.id, biz.id))!.currentStock).toBe(0);
			expect((await itemRepo.findById(flour.id, biz.id))!.currentStock).toBe(1260);

			// 4. Counter POS JIT rejection rolls back cleanly when flour is insufficient (needs 1500g > 1260g)
			await expect(
				orderService.createOrder({
					businessId: biz.id,
					customerName: 'Too Many',
					lines: [{ salesProductId: spCrepe.id, quantity: 15, fulfillmentType: 'immediate' }]
				})
			).rejects.toThrow(/Stock insuficiente/i);
			expect((await itemRepo.findById(flour.id, biz.id))!.currentStock).toBe(1260);

			// 5. Partial line delivery on Order A (lines already ready): delivering line 1 keeps order pending, line 2 completes it
			const afterLine1 = await orderService.deliverOrderItemJustInTime(
				biz.id,
				orderA.id,
				dbOrderA.items[0].id
			);
			expect(afterLine1.status).toBe('pending');
			const afterLine2 = await orderService.deliverOrderItemJustInTime(
				biz.id,
				orderA.id,
				dbOrderA.items[1].id
			);
			expect(afterLine2.status).toBe('completed');
			expect((await itemRepo.findById(flour.id, biz.id))!.currentStock).toBe(1260); // no double deduction
		} finally {
			activeTestDb = null;
			await client.close();
		}
	}, 20000);

	it('manages directStock lifecycle (availability, immediate deduction, cancellation restore, and inventory precedence)', async () => {
		const client = new PGlite();
		const db = drizzle(client, { schema }) as unknown as AppDb;
		activeTestDb = db;

		try {
			await migrate(db as any, { migrationsFolder: './drizzle' });

			const [biz] = await db
				.insert(schema.businesses)
				.values({ name: 'Pastelería Direct Stock' })
				.returning();

			const itemRepo = new DrizzleItemRepository(db);
			const stockLossRepo = new DrizzleStockLossRepository(db);
			const recipeRepo = new DrizzleRecipeRepository(db);
			const orderRepo = new DrizzleOrderRepository(db);
			const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
			const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);

			// 1. Create product with directStock = 5, directCost = 2200 and no inventory components
			const box = await orderService.createSalesProduct({
				businessId: biz.id,
				name: 'Caja Degustación',
				salePrice: 5000,
				directStock: 5,
				directCost: 2200,
				components: []
			});
			expect(box.directStock).toBe(5);
			expect(box.directCost).toBe(2200);

			const listedInitial = await orderService.listSalesProducts(biz.id);
			expect(listedInitial.find((p) => p.id === box.id)?.estimatedRecipeCost).toBe(2200);

			const availInitial = await orderService.getProductAvailabilityMap(biz.id);
			expect(availInitial[box.id]).toEqual({
				shelfStock: 5,
				maxProducibleNow: 0,
				hasImmediateComponent: false,
				atpWarningMaterials: []
			});

			// 2. Immediate order of 2 -> directStock drops to 3, unitCost = 2200; immediate order of 4 fails
			const order1 = await orderService.createOrder({
				businessId: biz.id,
				customerName: 'Cliente 1',
				lines: [{ salesProductId: box.id, quantity: 2, fulfillmentType: 'immediate' }]
			});
			expect(order1.items[0].unitCost).toBe(2200);
			expect((await orderRepo.findSalesProductById(box.id, biz.id))?.directStock).toBe(3);

			await expect(
				orderService.createOrder({
					businessId: biz.id,
					customerName: 'Cliente 2',
					lines: [{ salesProductId: box.id, quantity: 4, fulfillmentType: 'immediate' }]
				})
			).rejects.toThrow(/Stock insuficiente/i);
			expect((await orderRepo.findSalesProductById(box.id, biz.id))?.directStock).toBe(3);

			// 3. Cancel confirmed order -> directStock restores to 5
			await orderService.cancelOrder(biz.id, order1.id);
			expect((await orderRepo.findSalesProductById(box.id, biz.id))?.directStock).toBe(5);

			// 4. Link inventory component -> directStock and directCost clear to null automatically
			const invItem = await itemRepo.create({
				businessId: biz.id,
				code: 'INS-100',
				name: 'Alfajor Base',
				replenishmentMode: 'buy',
				baseUnit: 'unit',
				referenceCost: 200,
				purchaseQuantity: 1,
				currentStock: 10
			});

			const linked = await orderService.updateSalesProduct(box.id, biz.id, {
				components: [{ itemId: invItem.id, quantity: 1 }],
				directStock: 99,
				directCost: 9999
			});
			expect(linked.directStock).toBeNull();
			expect(linked.directCost).toBeNull();
			expect(await orderRepo.findSalesProductItemsByProductIds([box.id])).toHaveLength(1);

			// 5. Unlink components (components: []) with directStock: 4, directCost: 1800 -> deletes rows and saves values
			const unlinked = await orderService.updateSalesProduct(box.id, biz.id, {
				components: [],
				directStock: 4,
				directCost: 1800
			});
			expect(unlinked.directStock).toBe(4);
			expect(unlinked.directCost).toBe(1800);
			expect(await orderRepo.findSalesProductItemsByProductIds([box.id])).toHaveLength(0);
		} finally {
			activeTestDb = null;
			await client.close();
		}
	}, 20000);

	it('manages per-variant directStock lifecycle (immediate deduction, insufficient check, cancellation restore)', async () => {
		const client = new PGlite();
		const db = drizzle(client, { schema }) as unknown as AppDb;
		activeTestDb = db;

		try {
			await migrate(db as any, { migrationsFolder: './drizzle' });

			const [biz] = await db
				.insert(schema.businesses)
				.values({ name: 'Pastelería Variant Direct Stock' })
				.returning();

			const itemRepo = new DrizzleItemRepository(db);
			const stockLossRepo = new DrizzleStockLossRepository(db);
			const recipeRepo = new DrizzleRecipeRepository(db);
			const orderRepo = new DrizzleOrderRepository(db);
			const recipeService = new RecipeService(recipeRepo, itemRepo, stockLossRepo);
			const orderService = new OrderService(orderRepo, itemRepo, recipeService, stockLossRepo);

			const tarta = await orderService.createSalesProduct({
				businessId: biz.id,
				name: 'Tarta Frutal',
				salePrice: 12000,
				components: [],
				optionGroups: [
					{
						id: 'size',
						name: 'Tamaño',
						type: 'single_select',
						required: true,
						priceMode: 'override',
						stockMode: 'add',
						options: [
							{ id: 'chica', label: 'Chica', price: 12000, directStock: 4 },
							{ id: 'grande', label: 'Grande', price: 20000, directStock: 2 }
						]
					}
				]
			});

			const { resolveProductConfiguration } = await import('../domain/product-options.entity');
			const confChica = resolveProductConfiguration(
				{ salePrice: tarta.salePrice, components: [], optionGroups: tarta.optionGroups ?? [] },
				[{ groupId: 'size', optionIds: ['chica'] }]
			);

			// 1. Immediate order of 2 Chica -> Chica drops 4 -> 2, Grande stays 2
			const order1 = await orderService.createOrder({
				businessId: biz.id,
				customerName: 'Cliente Mostrador',
				lines: [
					{
						salesProductId: tarta.id,
						quantity: 2,
						fulfillmentType: 'immediate',
						configuration: confChica.configuration
					}
				]
			});

			const afterSale = await orderRepo.findSalesProductById(tarta.id, biz.id);
			const grpAfterSale = afterSale?.optionGroups?.[0];
			expect(
				grpAfterSale?.type === 'single_select' ? grpAfterSale.options[0].directStock : null
			).toBe(2);
			expect(
				grpAfterSale?.type === 'single_select' ? grpAfterSale.options[1].directStock : null
			).toBe(2);

			// 2. Immediate order of 3 Chica -> rejected (only 2 available)
			await expect(
				orderService.createOrder({
					businessId: biz.id,
					customerName: 'Cliente Mostrador',
					lines: [
						{
							salesProductId: tarta.id,
							quantity: 3,
							fulfillmentType: 'immediate',
							configuration: confChica.configuration
						}
					]
				})
			).rejects.toThrow(/Stock insuficiente/);

			// 3. Cancel order1 -> Chica restores 2 -> 4
			await orderService.cancelOrder(biz.id, order1.id);
			const afterCancel = await orderRepo.findSalesProductById(tarta.id, biz.id);
			const grpAfterCancel = afterCancel?.optionGroups?.[0];
			expect(
				grpAfterCancel?.type === 'single_select' ? grpAfterCancel.options[0].directStock : null
			).toBe(4);
		} finally {
			activeTestDb = null;
			await client.close();
		}
	}, 20000);
});
