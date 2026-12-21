import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '#lib/server/db/schema';
import { DrizzleItemRepository } from '#lib/features/items/infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '#lib/features/items/infrastructure/drizzle-stock-loss.repository';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import { DrizzleOrderRepository } from '#lib/features/orders/infrastructure/drizzle-order.repository';
import { DrizzleProductionOrderRepository } from '../infrastructure/drizzle-production-order.repository';
import { ProductionOrderService } from './production-order.service';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import { SalesCatalogService } from '#lib/features/orders/application/sales-catalog.service';

describe('ProductionOrderService & BOM depth validations (PGlite integration)', () => {
	let client: PGlite;
	let db: ReturnType<typeof drizzle<typeof schema>>;
	let itemRepo: DrizzleItemRepository;
	let lossRepo: DrizzleStockLossRepository;
	let recipeRepo: DrizzleRecipeRepository;
	let orderRepo: DrizzleOrderRepository;
	let poRepo: DrizzleProductionOrderRepository;
	let recipeService: RecipeService;
	let poService: ProductionOrderService;
	const businessId = 'biz-prod-test';

	beforeAll(async () => {
		client = new PGlite();
		db = drizzle(client, { schema });
		await migrate(db, { migrationsFolder: './drizzle' });

		itemRepo = new DrizzleItemRepository(db as any);
		lossRepo = new DrizzleStockLossRepository(db as any);
		recipeRepo = new DrizzleRecipeRepository(db as any);
		orderRepo = new DrizzleOrderRepository(db as any);
		poRepo = new DrizzleProductionOrderRepository(db as any);
		recipeService = new RecipeService(recipeRepo, itemRepo, lossRepo, undefined, undefined, {
			runInTransaction: async (fn) => fn()
		});
		const salesCatalog = new SalesCatalogService(orderRepo, itemRepo, recipeService);
		poService = new ProductionOrderService(
			poRepo,
			itemRepo,
			recipeRepo,
			orderRepo,
			salesCatalog,
			lossRepo,
			undefined,
			{ runInTransaction: async (fn) => fn() }
		);
	});

	beforeEach(async () => {
		await client.exec(`
			DELETE FROM "stock_losses";
			DELETE FROM "production_orders";
			DELETE FROM "order_items";
			DELETE FROM "orders";
			DELETE FROM "sales_product_items";
			DELETE FROM "sales_products";
			DELETE FROM "recipe_lines";
			DELETE FROM "items";
			DELETE FROM "businesses";
		`);
		await db.insert(schema.businesses).values({
			id: businessId,
			name: 'Test Bakery'
		});
	});

	it('creates manual production order with sub-orders, orders bottom-up with non-blocking readiness, and closes atomically with idempotent scrap', async () => {
		const harina = await itemRepo.create({
			businessId,
			code: 'ART-001',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000,
			currentStock: 500,
			batches: [
				{
					id: 'b-harina-1',
					createdAt: new Date().toISOString(),
					initialQuantity: 500,
					remainingQuantity: 500,
					totalCost: 500,
					unitCost: 1,
					status: 'active'
				}
			]
		});
		const masa = await itemRepo.create({
			businessId,
			code: 'ART-002',
			name: 'Masa',
			replenishmentMode: 'make',
			baseUnit: 'g',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 1000,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1000,
				activeTimeMinutes: 0,
				lotSizingMode: 'exact'
			}
		});
		const torta = await itemRepo.create({
			businessId,
			code: 'ART-003',
			name: 'Torta',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 1,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 0,
				lotSizingMode: 'exact'
			}
		});

		await recipeService.addLine(businessId, {
			parentItemId: masa.id,
			componentItemId: harina.id,
			quantity: 400,
			unit: 'g'
		});
		await recipeService.addLine(businessId, {
			parentItemId: torta.id,
			componentItemId: masa.id,
			quantity: 500,
			unit: 'g'
		});

		const created = await poService.createManualProductionOrder(businessId, {
			itemId: torta.id,
			quantity: 1,
			generateSubOrders: true
		});

		expect(created.subOrders).toHaveLength(1);
		expect(created.subOrders[0].parentProductionOrderId).toBe(created.parentOrder.id);

		const list = await poService.listProductionOrdersWithReadiness(businessId);
		// Bottom-up: masa (N1) before torta (N2)
		expect(list[0].itemId).toBe(masa.id);
		expect(list[0].readiness.status).toBe('ready');
		expect(list[1].itemId).toBe(torta.id);
		expect(list[1].readiness.status).toBe('waiting_components');

		// Complete masa with slightly adjusted actual consumption (220g instead of 200g) and scrap
		const completed = await poService.completeProductionOrder(businessId, {
			productionOrderId: created.subOrders[0].id,
			producedQuantity: 500,
			actualConsumptions: [{ itemId: harina.id, quantity: 220 }],
			scraps: [{ itemId: masa.id, quantity: 20, reason: 'production_error', notes: 'recorte' }]
		});

		expect(completed.productionOrder.status).toBe('completed');
		expect(completed.generatedBatch.totalCost).toBe(220);
		expect(completed.productionOrder.consumedSnapshot?.[0].actualQuantity).toBe(220);

		const updatedHarina = await itemRepo.findById(harina.id, businessId);
		expect(updatedHarina?.currentStock).toBe(280);

		const losses = await lossRepo.findByBusiness(businessId);
		expect(losses).toHaveLength(1);
		expect(losses[0].itemReplenishmentModeSnapshot).toBe('make');

		// Double close rejected
		await expect(
			poService.completeProductionOrder(businessId, {
				productionOrderId: created.subOrders[0].id,
				producedQuantity: 500,
				actualConsumptions: []
			})
		).rejects.toThrow();
	});

	it('enforces max recipe depth of 10 and rejects adding recipe lines to buy-only items', async () => {
		const buyOnly = await itemRepo.create({
			businessId,
			code: 'ART-BUY',
			name: 'Buy Only',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 0,
			purchaseQuantity: 1
		});
		const comp = await itemRepo.create({
			businessId,
			code: 'ART-COMP',
			name: 'Comp',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 0,
			purchaseQuantity: 1
		});

		await expect(
			recipeService.addLine(businessId, {
				parentItemId: buyOnly.id,
				componentItemId: comp.id,
				quantity: 10,
				unit: 'g'
			})
		).rejects.toThrow();

		// Chain of 12 make items -> 10 edges allowed, 11th edge rejected
		const ids: string[] = [];
		for (let i = 0; i <= 11; i++) {
			const it = await itemRepo.create({
				businessId,
				code: `ART-D${i}`,
				name: `Level ${i}`,
				replenishmentMode: 'make',
				baseUnit: 'unit',
				referenceCost: 0,
				purchaseQuantity: 1
			});
			ids.push(it.id);
		}

		for (let i = 0; i < 10; i++) {
			await recipeService.addLine(businessId, {
				parentItemId: ids[i],
				componentItemId: ids[i + 1],
				quantity: 1,
				unit: 'unit'
			});
		}

		await expect(
			recipeService.addLine(businessId, {
				parentItemId: ids[10],
				componentItemId: ids[11],
				quantity: 1,
				unit: 'unit'
			})
		).rejects.toThrow(/profundidad máxima/i);
	});

	it('confirmMrpPlan creates production orders sharing planningBatchId, rounds unit shopping items up, and prevents duplicate planning', async () => {
		const huevo = await itemRepo.create({
			businessId,
			code: 'ART-HUE',
			name: 'Huevo',
			replenishmentMode: 'buy',
			baseUnit: 'unit',
			referenceCost: 200,
			purchaseQuantity: 1,
			currentStock: 0
		});
		const bizcocho = await itemRepo.create({
			businessId,
			code: 'ART-BIZ',
			name: 'Bizcocho',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 2,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 2,
				activeTimeMinutes: 15,
				lotSizingMode: 'exact'
			}
		});
		const torta = await itemRepo.create({
			businessId,
			code: 'ART-TOR',
			name: 'Torta Entera',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 1,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 20,
				lotSizingMode: 'exact'
			}
		});

		// 3 eggs per 2 bizcochos -> 1 bizcocho needs 1.5 eggs -> rounded up to 2 in shoppingList
		await recipeService.addLine(businessId, {
			parentItemId: bizcocho.id,
			componentItemId: huevo.id,
			quantity: 3,
			unit: 'unit'
		});
		await recipeService.addLine(businessId, {
			parentItemId: torta.id,
			componentItemId: bizcocho.id,
			quantity: 1,
			unit: 'unit'
		});

		const product = await orderRepo.createSalesProduct({
			businessId,
			code: 'PRD-001',
			name: 'Torta Clásica',
			salePrice: 15000,
			isActive: true,
			components: [{ itemId: torta.id, quantity: 1 }]
		});

		const targetDate = new Date();
		const confirmed = await poService.confirmMrpPlan(businessId, {
			ephemeralForecast: { [product.id]: 1 },
			targetDate,
			notes: 'Plan del día'
		});

		expect(confirmed.planningBatchId).toBeTruthy();
		expect(confirmed.createdOrders).toHaveLength(2);
		for (const po of confirmed.createdOrders) {
			expect(po.planningBatchId).toBe(confirmed.planningBatchId);
			expect(po.source).toBe('forecast');
			expect(po.status).toBe('planned');
		}

		const eggBuy = confirmed.shoppingList.find((s) => s.itemId === huevo.id);
		expect(eggBuy).toBeDefined();
		expect(eggBuy!.plannedQuantity).toBeCloseTo(1.5, 5);
		expect(eggBuy!.purchaseQuantity).toBe(2);

		// Re-running MRP with the same forecast must reflect open POs in inProgress and avoid duplicate production
		const replan = await poService.calculateMrpPlan(businessId, {
			ephemeralForecast: { [product.id]: 1 },
			targetDate
		});
		const tortaReplan = replan.productionRows.find((r) => r.itemId === torta.id);
		expect(tortaReplan).toBeDefined();
		expect(tortaReplan!.inProgress).toBe(1);
		expect(tortaReplan!.rawShortage).toBe(0);
		expect(tortaReplan!.plannedQuantity).toBe(0);
		expect(replan.productionRows.filter((r) => r.plannedQuantity > 0)).toHaveLength(0);
	});

	it('createManualProductionOrder with generateSubOrders=false creates only the parent order', async () => {
		const harina = await itemRepo.create({
			businessId,
			code: 'ART-H2',
			name: 'Harina',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000,
			currentStock: 1000
		});
		const masa = await itemRepo.create({
			businessId,
			code: 'ART-M2',
			name: 'Masa Base',
			replenishmentMode: 'make',
			baseUnit: 'g',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 1000,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1000,
				activeTimeMinutes: 10,
				lotSizingMode: 'exact'
			}
		});
		const torta = await itemRepo.create({
			businessId,
			code: 'ART-T2',
			name: 'Torta',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 1,
			currentStock: 0,
			recipeConfig: {
				yieldQuantity: 1,
				activeTimeMinutes: 10,
				lotSizingMode: 'exact'
			}
		});

		await recipeService.addLine(businessId, {
			parentItemId: masa.id,
			componentItemId: harina.id,
			quantity: 400,
			unit: 'g'
		});
		await recipeService.addLine(businessId, {
			parentItemId: torta.id,
			componentItemId: masa.id,
			quantity: 500,
			unit: 'g'
		});

		const created = await poService.createManualProductionOrder(businessId, {
			itemId: torta.id,
			quantity: 1,
			generateSubOrders: false
		});

		expect(created.parentOrder.itemId).toBe(torta.id);
		expect(created.subOrders).toHaveLength(0);

		const all = await poRepo.findByBusiness(businessId);
		expect(all).toHaveLength(1);
	});

	it('executes migration 0032 strictly (3-step backfill, drops legacy columns, idempotent re-run)', async () => {
		const legacyClient = new PGlite();
		try {
			await legacyClient.exec(`
				CREATE TABLE "businesses" (
					"id" text PRIMARY KEY NOT NULL,
					"name" text NOT NULL
				);
				CREATE TABLE "items" (
					"id" text PRIMARY KEY NOT NULL,
					"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
					"code" text NOT NULL,
					"name" text NOT NULL,
					"type" text NOT NULL
				);
				CREATE TABLE "recipe_lines" (
					"id" text PRIMARY KEY NOT NULL,
					"business_id" text NOT NULL,
					"parent_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
					"component_item_id" text NOT NULL REFERENCES "items"("id") ON DELETE CASCADE,
					"quantity" double precision NOT NULL,
					"unit" text NOT NULL
				);
				CREATE TABLE "stock_losses" (
					"id" text PRIMARY KEY NOT NULL,
					"business_id" text NOT NULL,
					"item_id" text NOT NULL,
					"item_type_snapshot" text NOT NULL
				);
				CREATE TABLE "sales_products" (
					"id" text PRIMARY KEY NOT NULL,
					"business_id" text NOT NULL
				);
				CREATE TABLE "sales_product_items" (
					"id" text PRIMARY KEY NOT NULL,
					"sales_product_id" text NOT NULL,
					"item_id" text NOT NULL
				);
				CREATE TABLE "orders" (
					"id" text PRIMARY KEY NOT NULL,
					"business_id" text NOT NULL
				);
				CREATE TABLE "order_items" (
					"id" text PRIMARY KEY NOT NULL,
					"order_id" text NOT NULL,
					"sales_product_id" text NOT NULL,
					"fulfillment_type" text,
					"status" text,
					"delivery_date" timestamp
				);

				INSERT INTO "businesses" ("id", "name") VALUES ('biz-legacy', 'Legacy Bakery');
				INSERT INTO "items" ("id", "business_id", "code", "name", "type") VALUES
					('item-raw', 'biz-legacy', 'INS-001', 'Azúcar', 'raw_material'),
					('item-prep', 'biz-legacy', 'ELB-001', 'Crema', 'prepared'),
					('item-raw-with-recipe', 'biz-legacy', 'INS-002', 'Mezcla', 'raw_material');
				INSERT INTO "recipe_lines" ("id", "business_id", "parent_item_id", "component_item_id", "quantity", "unit") VALUES
					('rl-1', 'biz-legacy', 'item-raw-with-recipe', 'item-raw', 100, 'g');
				INSERT INTO "stock_losses" ("id", "business_id", "item_id", "item_type_snapshot") VALUES
					('loss-raw', 'biz-legacy', 'item-raw', 'raw_material'),
					('loss-prep', 'biz-legacy', 'item-prep', 'prepared');
			`);

			const migrationSql = readFileSync(
				resolve(process.cwd(), 'drizzle/0032_unified_items_and_production_orders.sql'),
				'utf8'
			);
			const statements = migrationSql
				.split('--> statement-breakpoint')
				.map((s) => s.trim())
				.filter(Boolean);

			for (const stmt of statements) {
				await legacyClient.exec(stmt);
			}

			// Assert legacy columns removed
			const legacyCols = await legacyClient.query<{ table_name: string; column_name: string }>(`
				SELECT table_name, column_name
				FROM information_schema.columns
				WHERE table_schema = 'public'
				  AND ((table_name = 'items' AND column_name = 'type')
				   OR  (table_name = 'stock_losses' AND column_name = 'item_type_snapshot'))
			`);
			expect(legacyCols.rows).toHaveLength(0);

			// Assert items backfill
			const migratedItems = await legacyClient.query<{ id: string; replenishment_mode: string }>(`
				SELECT id, replenishment_mode FROM "items" ORDER BY id
			`);
			const itemMap = new Map(migratedItems.rows.map((r) => [r.id, r.replenishment_mode]));
			expect(itemMap.get('item-raw')).toBe('buy');
			expect(itemMap.get('item-prep')).toBe('make');
			expect(itemMap.get('item-raw-with-recipe')).toBe('make');

			// Assert stock_losses backfill
			const migratedLosses = await legacyClient.query<{
				id: string;
				item_replenishment_mode_snapshot: string;
			}>(`SELECT id, item_replenishment_mode_snapshot FROM "stock_losses" ORDER BY id`);
			const lossMap = new Map(
				migratedLosses.rows.map((r) => [r.id, r.item_replenishment_mode_snapshot])
			);
			expect(lossMap.get('loss-raw')).toBe('buy');
			expect(lossMap.get('loss-prep')).toBe('make');

			// Assert production_orders table exists
			const poTable = await legacyClient.query<{ table_name: string }>(`
				SELECT table_name FROM information_schema.tables
				WHERE table_schema = 'public' AND table_name = 'production_orders'
			`);
			expect(poTable.rows).toHaveLength(1);

			// Idempotent re-run must succeed cleanly
			for (const stmt of statements) {
				await legacyClient.exec(stmt);
			}
		} finally {
			await legacyClient.close();
		}
	});
});
