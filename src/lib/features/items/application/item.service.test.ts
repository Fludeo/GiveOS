import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '#lib/server/db/schema';
import type { AppDb } from '#lib/server/db/index';
import { DrizzleItemRepository } from '../infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '../infrastructure/drizzle-stock-loss.repository';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import { ItemService, StockDiscardValidationError } from './item.service';

describe('ItemService.discardStock (PGlite integration)', () => {
	let client: PGlite;
	let db: AppDb;
	let prevGlobalDb: unknown;
	let prevGlobalPglite: unknown;

	beforeAll(async () => {
		client = new PGlite();
		db = drizzle(client, { schema }) as unknown as AppDb;
		await migrate(db as any, { migrationsFolder: './drizzle' });

		const g = globalThis as unknown as { _db?: AppDb; _pgliteClient?: PGlite };
		prevGlobalDb = g._db;
		prevGlobalPglite = g._pgliteClient;
		g._db = db;
		g._pgliteClient = client;
	});

	afterAll(async () => {
		const g = globalThis as unknown as { _db?: unknown; _pgliteClient?: unknown };
		g._db = prevGlobalDb;
		g._pgliteClient = prevGlobalPglite;
		await client.close();
	});

	async function seedBusiness(name: string) {
		const [biz] = await db.insert(schema.businesses).values({ name }).returning();
		return biz;
	}

	it('decrements raw_material stock transactionally, recalculates referenceCost, and persists stock_losses', async () => {
		const biz = await seedBusiness('Panadería Raw Test');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo);

		const flour = await itemService.createItem({
			businessId: biz.id,
			name: 'Harina 0000',
			type: 'raw_material',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000
		});

		const { addedBatch: b1 } = await itemService.addStockBatch(flour.id, biz.id, {
			quantity: 1000,
			totalCost: 1000
		});
		await itemService.addStockBatch(flour.id, biz.id, {
			quantity: 1000,
			totalCost: 2000
		});

		const result = await itemService.discardStock({
			businessId: biz.id,
			itemId: flour.id,
			batchId: b1.id,
			quantity: 1000,
			reason: 'damaged',
			source: 'manual',
			notes: 'Bolsa rota'
		});

		expect(result.skipped).toBe(false);
		expect(result.item.currentStock).toBe(1000);
		// Only the second batch ($2/g * 1000g = $2000) remains active
		expect(result.item.referenceCost).toBe(2000);
		expect(result.item.batches?.find((b) => b.id === b1.id)?.status).toBe('discarded');
		expect(result.item.batches?.find((b) => b.id === b1.id)?.discardedQuantity).toBe(1000);

		expect(result.loss).not.toBeNull();
		expect(result.loss?.totalLossCost).toBe(1000);
		expect(result.loss?.itemNameSnapshot).toBe('Harina 0000');
		expect(result.loss?.batchAllocations).toHaveLength(1);

		const persistedLosses = await itemService.listStockLosses(biz.id, { limit: 10 });
		expect(persistedLosses).toHaveLength(1);
		expect(persistedLosses[0].totalLossCost).toBe(1000);
		expect(persistedLosses[0].notes).toBe('Bolsa rota');
	});

	it('resolves prepared fallback unitCost via callback when batch unitCost is 0 and does not overwrite referenceCost', async () => {
		const biz = await seedBusiness('Pastelería Fallback Test');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo, async () => 350);

		const cake = await itemService.createItem({
			businessId: biz.id,
			name: 'Torta de Frutilla',
			type: 'prepared',
			baseUnit: 'unit',
			referenceCost: 42,
			purchaseQuantity: 1
		});

		// Legacy prepared addStockBatch writes unitCost: 0
		const { addedBatch } = await itemService.addStockBatch(cake.id, biz.id, {
			quantity: 4,
			totalCost: 0
		});
		expect(addedBatch.unitCost).toBe(0);

		const res = await itemService.discardStock({
			businessId: biz.id,
			itemId: cake.id,
			batchId: addedBatch.id,
			quantity: 2,
			reason: 'quality'
		});

		expect(res.item.currentStock).toBe(2);
		expect(res.item.referenceCost).toBe(42);
		expect(res.loss?.unitCost).toBe(350);
		expect(res.loss?.totalLossCost).toBe(700);
	});

	it('prevents double-deduction on duplicate idempotencyKey for both partial and full discards', async () => {
		const biz = await seedBusiness('Idempotency Bakery');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo);

		const cream = await itemService.createItem({
			businessId: biz.id,
			name: 'Crema Chantilly',
			type: 'raw_material',
			baseUnit: 'ml',
			referenceCost: 500,
			purchaseQuantity: 100
		});
		const { addedBatch } = await itemService.addStockBatch(cream.id, biz.id, {
			quantity: 500,
			totalCost: 2500
		});

		const keyPartial = `auto_expiry:${cream.id}:${addedBatch.id}:partial`;
		const occurredAt = new Date('2026-03-31T23:59:59.000Z');

		const first = await itemService.discardStock({
			businessId: biz.id,
			itemId: cream.id,
			batchId: addedBatch.id,
			quantity: 200,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: keyPartial,
			occurredAt
		});
		expect(first.skipped).toBe(false);
		expect(first.item.currentStock).toBe(300);

		// Second call with same key must NOT deduct stock again
		const second = await itemService.discardStock({
			businessId: biz.id,
			itemId: cream.id,
			batchId: addedBatch.id,
			quantity: 200,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: keyPartial,
			occurredAt
		});
		expect(second.skipped).toBe(true);
		expect(second.loss).toBeNull();
		expect(second.item.currentStock).toBe(300);

		// Now full discard of remaining 300 with new key, and replay it
		const keyFull = `auto_expiry:${cream.id}:${addedBatch.id}:full`;
		const third = await itemService.discardStock({
			businessId: biz.id,
			itemId: cream.id,
			batchId: addedBatch.id,
			quantity: 300,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: keyFull,
			occurredAt
		});
		expect(third.skipped).toBe(false);
		expect(third.item.currentStock).toBe(0);

		const fourth = await itemService.discardStock({
			businessId: biz.id,
			itemId: cream.id,
			batchId: addedBatch.id,
			quantity: 300,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: keyFull,
			occurredAt
		});
		expect(fourth.skipped).toBe(true);
		expect(fourth.item.currentStock).toBe(0);

		const allLosses = await itemService.listStockLosses(biz.id);
		expect(allLosses).toHaveLength(2);
	});

	it('blocks RecipeService.revertProducedBatch after a partial discard via ItemService.discardStock', async () => {
		const biz = await seedBusiness('Revert Guard Bakery');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const recipeRepo = new DrizzleRecipeRepository(db);
		const recipeService = new RecipeService(recipeRepo, itemRepo, lossRepo);
		const itemService = new ItemService(itemRepo, lossRepo, async (businessId, itemId) => {
			const tree = await recipeService.getRecipeTree(businessId, itemId);
			return tree?.estimatedUnitCost ?? 0;
		});

		const sugar = await itemService.createItem({
			businessId: biz.id,
			name: 'Azúcar',
			type: 'raw_material',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000
		});
		await itemService.addStockBatch(sugar.id, biz.id, { quantity: 1000, totalCost: 1000 });

		const meringue = await itemService.createItem({
			businessId: biz.id,
			name: 'Merengue',
			type: 'prepared',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1,
			yieldQuantity: 10
		});
		await recipeRepo.createLine({
			parentItemId: meringue.id,
			componentItemId: sugar.id,
			quantity: 200,
			unit: 'g'
		});

		const produced = await recipeService.produceItemBatch(biz.id, meringue.id, 10);
		expect(produced.parent.currentStock).toBe(10);

		// Discard 2 units of the produced batch
		await itemService.discardStock({
			businessId: biz.id,
			itemId: meringue.id,
			batchId: produced.addedBatch.id,
			quantity: 2,
			reason: 'damaged'
		});

		// Attempting to revert must now fail
		await expect(
			recipeService.revertProducedBatch(biz.id, meringue.id, produced.addedBatch.id)
		).rejects.toThrow(/revertir/i);

		// Sugar stock remains 800 (not double-restored)
		const sugarAfter = await itemService.getItemById(sugar.id, biz.id);
		expect(sugarAfter?.currentStock).toBe(800);
	});

	it('rejects quantity exceeding available stock without mutating DB and computes period metrics accurately', async () => {
		const biz = await seedBusiness('Metrics Bakery');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo);

		const butter = await itemService.createItem({
			businessId: biz.id,
			name: 'Manteca',
			type: 'raw_material',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 100
		});
		await itemService.addStockBatch(butter.id, biz.id, { quantity: 100, totalCost: 1000 });

		await expect(
			itemService.discardStock({
				businessId: biz.id,
				itemId: butter.id,
				quantity: 150,
				reason: 'damaged'
			})
		).rejects.toBeInstanceOf(StockDiscardValidationError);

		expect((await itemService.getItemById(butter.id, biz.id))?.currentStock).toBe(100);
		expect(await itemService.listStockLosses(biz.id)).toHaveLength(0);

		await itemService.discardStock({
			businessId: biz.id,
			itemId: butter.id,
			quantity: 20,
			reason: 'expired',
			occurredAt: new Date('2026-03-10T15:00:00.000Z')
		});
		await itemService.discardStock({
			businessId: biz.id,
			itemId: butter.id,
			quantity: 30,
			reason: 'damaged',
			occurredAt: new Date('2026-04-02T15:00:00.000Z')
		});

		const limited = await itemService.listStockLosses(biz.id, { limit: 1 });
		expect(limited).toHaveLength(1);
		expect(limited[0].quantity).toBe(30); // Most recent occurredAt first

		const metrics = await itemService.getLossMetricsByPeriod(
			biz.id,
			'America/Argentina/Buenos_Aires',
			new Date('2026-04-10T12:00:00.000Z')
		);
		expect(metrics.monthlyLossesByPeriod).toEqual({
			'2026-03': 200,
			'2026-04': 300
		});
		expect(metrics.totalAllTimeLosses).toBe(500);
		expect(metrics.currentMonthSummary).toEqual({
			periodKey: '2026-04',
			totalLossCost: 300,
			count: 1
		});
	});
});
