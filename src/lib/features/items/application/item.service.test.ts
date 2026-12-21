import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '#lib/server/db/schema';
import type { AppDb } from '#lib/server/db/index';
import { DrizzleItemRepository } from '../infrastructure/drizzle-item.repository';
import { DrizzleStockLossRepository } from '../infrastructure/drizzle-stock-loss.repository';
import { DrizzleBusinessRepository } from '#lib/features/businesses/infrastructure/drizzle-business.repository';
import { DrizzleRecipeRepository } from '#lib/features/recipes/infrastructure/drizzle-recipe.repository';
import { RecipeService } from '#lib/features/recipes/application/recipe.service';
import {
	clearAllExpiryCaches,
	ItemService,
	StockDiscardValidationError
} from './item.service';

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

	it('decrements buy item stock transactionally, recalculates referenceCost, and persists stock_losses', async () => {
		const biz = await seedBusiness('Panadería Raw Test');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo);

		const flour = await itemService.createItem({
			businessId: biz.id,
			name: 'Harina 0000',
			replenishmentMode: 'buy',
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
			replenishmentMode: 'make',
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
			replenishmentMode: 'buy',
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
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000
		});
		await itemService.addStockBatch(sugar.id, biz.id, { quantity: 1000, totalCost: 1000 });

		const meringue = await itemService.createItem({
			businessId: biz.id,
			name: 'Merengue',
			replenishmentMode: 'make',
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
			replenishmentMode: 'buy',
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

	it('stamps optional expiresAt on purchased batches using business timezone (YYYY-MM-DD -> 23:59:59.999)', async () => {
		const [biz] = await db
			.insert(schema.businesses)
			.values({
				name: 'Lácteos TZ Bakery',
				settings: { timezone: 'America/Argentina/Buenos_Aires' }
			})
			.returning();
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const businessRepo = new DrizzleBusinessRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo, undefined, businessRepo);

		const cream = await itemService.createItem({
			businessId: biz.id,
			name: 'Crema de Leche',
			replenishmentMode: 'buy',
			baseUnit: 'ml',
			referenceCost: 1500,
			purchaseQuantity: 1000
		});

		const { addedBatch: dateOnlyBatch } = await itemService.addStockBatch(cream.id, biz.id, {
			quantity: 500,
			totalCost: 750,
			expiresAt: '2026-03-31'
		});
		expect(dateOnlyBatch.status).toBe('active');
		// 2026-03-31 23:59:59.999 ART (UTC-3) = 2026-04-01T02:59:59.999Z
		expect(dateOnlyBatch.expiresAt).toBe('2026-04-01T02:59:59.999Z');

		const { addedBatch: isoBatch } = await itemService.addStockBatch(cream.id, biz.id, {
			quantity: 500,
			totalCost: 800,
			expiresAt: '2026-04-05T18:00:00.000Z'
		});
		expect(isoBatch.status).toBe('active');
		expect(isoBatch.expiresAt).toBe('2026-04-05T18:00:00.000Z');

		const { addedBatch: noExpBatch } = await itemService.addStockBatch(cream.id, biz.id, {
			quantity: 200,
			totalCost: 300
		});
		expect(noExpBatch.expiresAt).toBeNull();
	});

	it('reconcileBusinessExpiredStock auto-expires past-due batches with month-boundary occurredAt backdating, handles partial manual discard, and is 100% idempotent sequentially & concurrently', async () => {
		clearAllExpiryCaches();
		const [biz] = await db
			.insert(schema.businesses)
			.values({
				name: 'Auto-Expiry Bakery',
				settings: { timezone: 'UTC' }
			})
			.returning();
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);
		const businessRepo = new DrizzleBusinessRepository(db);
		const itemService = new ItemService(itemRepo, lossRepo, undefined, businessRepo);

		const chantilly = await itemService.createItem({
			businessId: biz.id,
			name: 'Chantilly Fresca',
			replenishmentMode: 'buy',
			baseUnit: 'unit',
			referenceCost: 100,
			purchaseQuantity: 1
		});

		// Batch 1: 6 units @ $100 each, expiring March 31 23:59:59Z
		const { addedBatch: batch1 } = await itemService.addStockBatch(chantilly.id, biz.id, {
			quantity: 6,
			totalCost: 600,
			expiresAt: '2026-03-31T23:59:59.000Z'
		});

		// Batch 2: 5 units @ $120 each, expiring April 10 23:59:59Z (future)
		const { addedBatch: batch2 } = await itemService.addStockBatch(chantilly.id, biz.id, {
			quantity: 5,
			totalCost: 600,
			expiresAt: '2026-04-10T23:59:59.000Z'
		});

		// Partial manual discard of 4 units from batch1 before expiration (leaves 2 units)
		await itemService.discardStock({
			businessId: biz.id,
			itemId: chantilly.id,
			batchId: batch1.id,
			quantity: 4,
			reason: 'damaged',
			source: 'manual',
			occurredAt: new Date('2026-03-30T12:00:00.000Z'),
			now: new Date('2026-03-30T12:00:00.000Z')
		});

		// Before expiry (March 31 20:00Z): nothing expires, caches nextEarliestExpiresAt = March 31 23:59:59Z
		const beforeExpiry = await itemService.reconcileBusinessExpiredStock(
			biz.id,
			new Date('2026-03-31T20:00:00.000Z')
		);
		expect(beforeExpiry).toEqual({ expiredBatchCount: 0, totalLossCost: 0 });

		// App reopened on April 2 10:00Z -> concurrent reconciliation calls must expire ONLY remaining 2 units of batch1
		const reopenNow = new Date('2026-04-02T10:00:00.000Z');
		const [c1, c2] = await Promise.all([
			itemService.reconcileBusinessExpiredStock(biz.id, reopenNow),
			itemService.reconcileBusinessExpiredStock(biz.id, reopenNow)
		]);
		expect(c1.expiredBatchCount).toBe(1);
		expect(c1.totalLossCost).toBe(200);
		expect(c2).toEqual(c1);

		// Calling again (both with warm cache AND after cache invalidation) must be a no-op
		const repeatWarm = await itemService.reconcileBusinessExpiredStock(biz.id, reopenNow);
		expect(repeatWarm).toEqual({ expiredBatchCount: 0, totalLossCost: 0 });

		itemService.invalidateExpiryCache(biz.id);
		const repeatCold = await itemService.reconcileBusinessExpiredStock(biz.id, reopenNow);
		expect(repeatCold).toEqual({ expiredBatchCount: 0, totalLossCost: 0 });

		// Verify DB item state: batch1 expired (0 rem, 6 total discarded), batch2 untouched (5 rem)
		const refreshed = (await itemService.getItemById(chantilly.id, biz.id))!;
		expect(refreshed.currentStock).toBe(5);
		const b1After = refreshed.batches?.find((b) => b.id === batch1.id)!;
		expect(b1After.remainingQuantity).toBe(0);
		expect(b1After.discardedQuantity).toBe(6);
		expect(b1After.status).toBe('expired');
		const b2After = refreshed.batches?.find((b) => b.id === batch2.id)!;
		expect(b2After.remainingQuantity).toBe(5);
		expect(b2After.status).toBe('active');

		// Verify stock_losses: 1 manual + 1 auto_expiry (no duplicates!) with occurredAt === batch1.expiresAt (March!)
		const losses = await itemService.listStockLosses(biz.id);
		expect(losses).toHaveLength(2);
		const autoLoss = losses.find((l) => l.source === 'auto_expiry')!;
		expect(autoLoss).toBeDefined();
		expect(autoLoss.quantity).toBe(2);
		expect(autoLoss.totalLossCost).toBe(200);
		expect(autoLoss.reason).toBe('expired');
		expect(autoLoss.idempotencyKey).toBe(`auto_expiry:${chantilly.id}:${batch1.id}`);
		expect(autoLoss.occurredAt.toISOString()).toBe('2026-03-31T23:59:59.000Z');

		// Verify P&L monthly aggregation books both March losses in 2026-03 (0 in 2026-04!)
		const metrics = await itemService.getLossMetricsByPeriod(biz.id, 'UTC', reopenNow);
		expect(metrics.monthlyLossesByPeriod['2026-03']).toBe(600); // 400 manual + 200 auto_expiry
		expect(metrics.monthlyLossesByPeriod['2026-04']).toBeUndefined();
	});

	it('rejects changing baseUnit to an incompatible unit when referenced by recipe_lines, and allows compatible units', async () => {
		const biz = await seedBusiness('Unit Guard Bakery');
		const itemRepo = new DrizzleItemRepository(db);
		const lossRepo = new DrizzleStockLossRepository(db);

		const sugar = await itemRepo.create({
			businessId: biz.id,
			code: 'ART-SUG',
			name: 'Azúcar',
			replenishmentMode: 'buy',
			baseUnit: 'g',
			referenceCost: 1000,
			purchaseQuantity: 1000
		});

		const itemService = new ItemService(itemRepo, lossRepo, undefined, undefined, {
			findRecipeLinesByBusiness: async () => [
				{
					id: 'rl-guard-1',
					businessId: biz.id,
					parentItemId: 'parent-1',
					componentItemId: sugar.id,
					quantity: 200,
					unit: 'g',
					createdAt: new Date(),
					updatedAt: new Date()
				}
			]
		});

		// Incompatible unit ('g' -> 'ml') must throw
		await expect(
			itemService.updateItem(sugar.id, biz.id, { baseUnit: 'ml' })
		).rejects.toThrow(/incompatible|receta/i);

		// Compatible unit ('g' -> 'kg') must succeed
		const updated = await itemService.updateItem(sugar.id, biz.id, { baseUnit: 'kg' });
		expect(updated.baseUnit).toBe('kg');
	});
});
