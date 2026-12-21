import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import type {
	CreateStockLossInput,
	StockLoss
} from '../domain/stock-loss.entity';
import type { IStockLossRepository, StockLossQueryOptions } from '../domain/stock-loss.repository';

export class DrizzleStockLossRepository implements IStockLossRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	private mapRow(row: typeof schema.stockLosses.$inferSelect): StockLoss {
		return {
			...row,
			batchAllocations: row.batchAllocations ?? []
		};
	}

	async create(input: CreateStockLossInput): Promise<StockLoss> {
		const [created] = await this.db
			.insert(schema.stockLosses)
			.values({
				businessId: input.businessId,
				itemId: input.itemId ?? null,
				itemCodeSnapshot: input.itemCodeSnapshot,
				itemNameSnapshot: input.itemNameSnapshot,
				itemReplenishmentModeSnapshot: input.itemReplenishmentModeSnapshot,
				baseUnitSnapshot: input.baseUnitSnapshot,
				batchId: input.batchId ?? null,
				batchAllocations: input.batchAllocations ?? [],
				quantity: Math.round(Math.max(0, input.quantity) * 10000) / 10000,
				unitCost: Math.round(Math.max(0, input.unitCost) * 10000) / 10000,
				totalLossCost: Math.round(Math.max(0, input.totalLossCost) * 100) / 100,
				reason: input.reason,
				source: input.source ?? 'manual',
				idempotencyKey: input.idempotencyKey ?? null,
				referenceOrderId: input.referenceOrderId ?? null,
				notes: input.notes?.trim() || null,
				recordedByUserId: input.recordedByUserId ?? null,
				occurredAt: input.occurredAt ?? new Date()
			})
			.returning();

		return this.mapRow(created);
	}

	async createIfNotExists(input: CreateStockLossInput): Promise<StockLoss | null> {
		if (!input.idempotencyKey) {
			return this.create(input);
		}

		const rows = await this.db
			.insert(schema.stockLosses)
			.values({
				businessId: input.businessId,
				itemId: input.itemId ?? null,
				itemCodeSnapshot: input.itemCodeSnapshot,
				itemNameSnapshot: input.itemNameSnapshot,
				itemReplenishmentModeSnapshot: input.itemReplenishmentModeSnapshot,
				baseUnitSnapshot: input.baseUnitSnapshot,
				batchId: input.batchId ?? null,
				batchAllocations: input.batchAllocations ?? [],
				quantity: Math.round(Math.max(0, input.quantity) * 10000) / 10000,
				unitCost: Math.round(Math.max(0, input.unitCost) * 10000) / 10000,
				totalLossCost: Math.round(Math.max(0, input.totalLossCost) * 100) / 100,
				reason: input.reason,
				source: input.source ?? 'manual',
				idempotencyKey: input.idempotencyKey,
				referenceOrderId: input.referenceOrderId ?? null,
				notes: input.notes?.trim() || null,
				recordedByUserId: input.recordedByUserId ?? null,
				occurredAt: input.occurredAt ?? new Date()
			})
			.onConflictDoNothing({
				target: schema.stockLosses.idempotencyKey,
				where: sql`${schema.stockLosses.idempotencyKey} IS NOT NULL`
			})
			.returning();

		return rows[0] ? this.mapRow(rows[0]) : null;
	}

	async findByBusiness(
		businessId: string,
		options?: StockLossQueryOptions
	): Promise<StockLoss[]> {
		const conditions = [eq(schema.stockLosses.businessId, businessId)];
		if (options?.itemId) {
			conditions.push(eq(schema.stockLosses.itemId, options.itemId));
		}
		if (options?.reason) {
			conditions.push(eq(schema.stockLosses.reason, options.reason));
		}
		if (options?.from) {
			conditions.push(gte(schema.stockLosses.occurredAt, options.from));
		}
		if (options?.to) {
			conditions.push(lte(schema.stockLosses.occurredAt, options.to));
		}

		const baseQuery = this.db
			.select()
			.from(schema.stockLosses)
			.where(and(...conditions))
			.orderBy(desc(schema.stockLosses.occurredAt), desc(schema.stockLosses.createdAt));

		const rows =
			typeof options?.limit === 'number' && options.limit > 0
				? await baseQuery.limit(options.limit)
				: await baseQuery;

		return rows.map((row) => this.mapRow(row));
	}

	async findById(id: string, businessId: string): Promise<StockLoss | null> {
		const [row] = await this.db
			.select()
			.from(schema.stockLosses)
			.where(and(eq(schema.stockLosses.id, id), eq(schema.stockLosses.businessId, businessId)))
			.limit(1);

		return row ? this.mapRow(row) : null;
	}

	async findByIdempotencyKey(
		businessId: string,
		idempotencyKey: string
	): Promise<StockLoss | null> {
		const [row] = await this.db
			.select()
			.from(schema.stockLosses)
			.where(
				and(
					eq(schema.stockLosses.businessId, businessId),
					eq(schema.stockLosses.idempotencyKey, idempotencyKey)
				)
			)
			.limit(1);

		return row ? this.mapRow(row) : null;
	}
}
