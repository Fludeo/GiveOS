import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from '#lib/server/db/schema';
import type { AppDb } from '#lib/server/db/index';
import { DrizzleStockLossRepository } from './drizzle-stock-loss.repository';
import { DrizzleItemRepository } from './drizzle-item.repository';

describe('PGlite migration + DrizzleStockLossRepository + FOR UPDATE locking', () => {
	it('runs all Drizzle migrations including stock_losses, enforces idempotencyKey partial unique index, and locks items FOR UPDATE', async () => {
		const client = new PGlite();
		const db = drizzle(client, { schema }) as unknown as AppDb;

		await migrate(db as any, { migrationsFolder: './drizzle' });

		// Seed business + 2 items
		const [biz] = await db
			.insert(schema.businesses)
			.values({ name: 'Test Bakery' })
			.returning();

		const itemRepo = new DrizzleItemRepository(db);
		const itemB = await itemRepo.create({
			businessId: biz.id,
			code: 'ELB-002',
			name: 'Item B',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1
		});
		const itemA = await itemRepo.create({
			businessId: biz.id,
			code: 'ELB-001',
			name: 'Item A',
			replenishmentMode: 'make',
			baseUnit: 'unit',
			referenceCost: 0,
			purchaseQuantity: 1
		});

		// Verify findByIdsForUpdate returns sorted by id ASC inside transaction
		const locked = await itemRepo.findByIdsForUpdate([itemB.id, itemA.id, itemB.id], biz.id);
		expect(locked).toHaveLength(2);
		expect(locked[0].id <= locked[1].id).toBe(true);

		const lossRepo = new DrizzleStockLossRepository(db);

		// Two manual losses with null idempotencyKey are BOTH allowed (partial unique index)
		const manual1 = await lossRepo.create({
			businessId: biz.id,
			itemId: itemA.id,
			itemCodeSnapshot: itemA.code,
			itemNameSnapshot: itemA.name,
			itemReplenishmentModeSnapshot: itemA.replenishmentMode,
			baseUnitSnapshot: itemA.baseUnit,
			quantity: 2,
			unitCost: 15,
			totalLossCost: 30,
			reason: 'damaged',
			source: 'manual',
			idempotencyKey: null
		});
		const manual2 = await lossRepo.create({
			businessId: biz.id,
			itemId: itemA.id,
			itemCodeSnapshot: itemA.code,
			itemNameSnapshot: itemA.name,
			itemReplenishmentModeSnapshot: itemA.replenishmentMode,
			baseUnitSnapshot: itemA.baseUnit,
			quantity: 1,
			unitCost: 15,
			totalLossCost: 15,
			reason: 'leftover',
			source: 'manual',
			idempotencyKey: null
		});
		expect(manual1.id).not.toBe(manual2.id);

		// Duplicate non-null idempotencyKey is ignored via createIfNotExists
		const key = `auto_expiry:${itemA.id}:batch-1`;
		const auto1 = await lossRepo.createIfNotExists({
			businessId: biz.id,
			itemId: itemA.id,
			itemCodeSnapshot: itemA.code,
			itemNameSnapshot: itemA.name,
			itemReplenishmentModeSnapshot: itemA.replenishmentMode,
			baseUnitSnapshot: itemA.baseUnit,
			batchId: 'batch-1',
			quantity: 3,
			unitCost: 10,
			totalLossCost: 30,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: key
		});
		const auto2 = await lossRepo.createIfNotExists({
			businessId: biz.id,
			itemId: itemA.id,
			itemCodeSnapshot: itemA.code,
			itemNameSnapshot: itemA.name,
			itemReplenishmentModeSnapshot: itemA.replenishmentMode,
			baseUnitSnapshot: itemA.baseUnit,
			batchId: 'batch-1',
			quantity: 3,
			unitCost: 10,
			totalLossCost: 30,
			reason: 'expired',
			source: 'auto_expiry',
			idempotencyKey: key
		});
		expect(auto1).not.toBeNull();
		expect(auto2).toBeNull();

		const allLosses = await lossRepo.findByBusiness(biz.id);
		expect(allLosses).toHaveLength(3);

		await client.close();
	}, 20000);
});
