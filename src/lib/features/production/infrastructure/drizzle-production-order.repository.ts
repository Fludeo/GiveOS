import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { getActiveDb, type AppDb } from '#lib/server/db/index';
import * as schema from '#lib/server/db/schema';
import type {
	CreateProductionOrderInput,
	ProductionOrder,
	UpdateProductionOrderInput
} from '../domain/production-order.entity';
import type {
	IProductionOrderRepository,
	ProductionOrderFilter
} from '../domain/production-order.repository';

export class DrizzleProductionOrderRepository implements IProductionOrderRepository {
	constructor(private readonly rootDb: AppDb) {}

	private get db(): AppDb {
		return getActiveDb(this.rootDb);
	}

	private mapRow(row: typeof schema.productionOrders.$inferSelect): ProductionOrder {
		return {
			...row,
			consumedSnapshot: row.consumedSnapshot ?? null
		};
	}

	async findByBusiness(
		businessId: string,
		filter?: ProductionOrderFilter
	): Promise<ProductionOrder[]> {
		const conditions = [eq(schema.productionOrders.businessId, businessId)];
		if (filter?.statuses && filter.statuses.length > 0) {
			conditions.push(inArray(schema.productionOrders.status, filter.statuses));
		}
		if (filter?.itemId) {
			conditions.push(eq(schema.productionOrders.itemId, filter.itemId));
		}
		if (filter?.planningBatchId) {
			conditions.push(eq(schema.productionOrders.planningBatchId, filter.planningBatchId));
		}
		if (filter?.parentProductionOrderId) {
			conditions.push(
				eq(schema.productionOrders.parentProductionOrderId, filter.parentProductionOrderId)
			);
		}

		const rows = await this.db
			.select()
			.from(schema.productionOrders)
			.where(and(...conditions))
			.orderBy(
				asc(schema.productionOrders.scheduledFor),
				desc(schema.productionOrders.createdAt)
			);

		return rows.map((r) => this.mapRow(r));
	}

	async findOpenByBusiness(businessId: string): Promise<ProductionOrder[]> {
		return this.findByBusiness(businessId, { statuses: ['planned', 'in_progress'] });
	}

	async findById(id: string, businessId: string): Promise<ProductionOrder | null> {
		const [row] = await this.db
			.select()
			.from(schema.productionOrders)
			.where(
				and(eq(schema.productionOrders.id, id), eq(schema.productionOrders.businessId, businessId))
			)
			.limit(1);
		return row ? this.mapRow(row) : null;
	}

	async findByIdForUpdate(id: string, businessId: string): Promise<ProductionOrder | null> {
		const [row] = await this.db
			.select()
			.from(schema.productionOrders)
			.where(
				and(eq(schema.productionOrders.id, id), eq(schema.productionOrders.businessId, businessId))
			)
			.for('update')
			.limit(1);
		return row ? this.mapRow(row) : null;
	}

	async create(input: CreateProductionOrderInput): Promise<ProductionOrder> {
		const now = new Date();
		const [created] = await this.db
			.insert(schema.productionOrders)
			.values({
				businessId: input.businessId,
				itemId: input.itemId,
				plannedQuantity: input.plannedQuantity,
				producedQuantity: input.producedQuantity ?? 0,
				status: input.status ?? 'planned',
				source: input.source ?? 'manual',
				referenceOrderItemId: input.referenceOrderItemId ?? null,
				planningBatchId: input.planningBatchId ?? null,
				parentProductionOrderId: input.parentProductionOrderId ?? null,
				scheduledFor: input.scheduledFor ?? null,
				notes: input.notes?.trim() || null,
				createdAt: now,
				updatedAt: now
			})
			.returning();

		return this.mapRow(created);
	}

	async createMany(inputs: CreateProductionOrderInput[]): Promise<ProductionOrder[]> {
		if (inputs.length === 0) return [];
		const now = new Date();
		const rows = await this.db
			.insert(schema.productionOrders)
			.values(
				inputs.map((input) => ({
					businessId: input.businessId,
					itemId: input.itemId,
					plannedQuantity: input.plannedQuantity,
					producedQuantity: input.producedQuantity ?? 0,
					status: input.status ?? 'planned',
					source: input.source ?? 'manual',
					referenceOrderItemId: input.referenceOrderItemId ?? null,
					planningBatchId: input.planningBatchId ?? null,
					parentProductionOrderId: input.parentProductionOrderId ?? null,
					scheduledFor: input.scheduledFor ?? null,
					notes: input.notes?.trim() || null,
					createdAt: now,
					updatedAt: now
				}))
			)
			.returning();

		return rows.map((r) => this.mapRow(r));
	}

	async update(
		id: string,
		businessId: string,
		input: UpdateProductionOrderInput
	): Promise<ProductionOrder | null> {
		const patch: Partial<typeof schema.productionOrders.$inferInsert> = {
			updatedAt: new Date()
		};
		if (input.plannedQuantity !== undefined) patch.plannedQuantity = input.plannedQuantity;
		if (input.producedQuantity !== undefined) patch.producedQuantity = input.producedQuantity;
		if (input.status !== undefined) patch.status = input.status;
		if (input.consumedSnapshot !== undefined) patch.consumedSnapshot = input.consumedSnapshot;
		if (input.generatedBatchId !== undefined) patch.generatedBatchId = input.generatedBatchId;
		if (input.scheduledFor !== undefined) patch.scheduledFor = input.scheduledFor;
		if (input.completedAt !== undefined) patch.completedAt = input.completedAt;
		if (input.notes !== undefined) patch.notes = input.notes?.trim() || null;

		const [updated] = await this.db
			.update(schema.productionOrders)
			.set(patch)
			.where(
				and(eq(schema.productionOrders.id, id), eq(schema.productionOrders.businessId, businessId))
			)
			.returning();

		return updated ? this.mapRow(updated) : null;
	}
}
