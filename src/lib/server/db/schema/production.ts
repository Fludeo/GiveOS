import { v7 as uuidv7 } from 'uuid';
import {
	doublePrecision,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import type {
	ProductionConsumedEntry,
	ProductionOrderSource,
	ProductionOrderStatus
} from '#lib/features/production/domain/production-order.entity';
import { businesses } from './businesses';
import { items } from './inventory';
import { orderItems } from './commerce';

// ==========================================
// Domain Schema: Production Orders (MRP & Manual)
// ==========================================

export const productionOrders = pgTable(
	'production_orders',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		itemId: text('item_id')
			.notNull()
			.references(() => items.id, { onDelete: 'restrict' }),
		plannedQuantity: doublePrecision('planned_quantity').notNull(),
		producedQuantity: doublePrecision('produced_quantity').notNull().default(0),
		status: text('status').$type<ProductionOrderStatus>().notNull().default('planned'),
		source: text('source').$type<ProductionOrderSource>().notNull().default('manual'),
		referenceOrderItemId: text('reference_order_item_id').references(() => orderItems.id, {
			onDelete: 'set null'
		}),
		planningBatchId: text('planning_batch_id'),
		parentProductionOrderId: text('parent_production_order_id').references(
			(): AnyPgColumn => productionOrders.id,
			{ onDelete: 'set null' }
		),
		consumedSnapshot: jsonb('consumed_snapshot').$type<ProductionConsumedEntry[] | null>(),
		generatedBatchId: text('generated_batch_id'),
		scheduledFor: timestamp('scheduled_for', { mode: 'date' }),
		completedAt: timestamp('completed_at', { mode: 'date' }),
		notes: text('notes'),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('production_orders_business_status_scheduled_idx').on(
			table.businessId,
			table.status,
			table.scheduledFor
		),
		index('production_orders_business_item_status_idx').on(
			table.businessId,
			table.itemId,
			table.status
		),
		index('production_orders_planning_batch_idx').on(table.planningBatchId),
		index('production_orders_parent_idx').on(table.parentProductionOrderId),
		index('production_orders_reference_order_item_idx').on(table.referenceOrderItemId)
	]
);
