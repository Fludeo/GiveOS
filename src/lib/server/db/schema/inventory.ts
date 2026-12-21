import { v7 as uuidv7 } from 'uuid';
import { sql } from 'drizzle-orm';
import {
	doublePrecision,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import type { ItemRecipeConfig, ItemStockBatch } from '#lib/features/items/domain/item.entity';
import type {
	StockLossBatchAllocation,
	StockLossReason,
	StockLossSource
} from '#lib/features/items/domain/stock-loss.entity';
import { user } from './auth';
import { businesses } from './businesses';
import { orders } from './commerce';

// ==========================================
// Domain Schema: Items, Multi-level Recipes & Stock Losses
// ==========================================

export const REPLENISHMENT_MODES = ['buy', 'make', 'both'] as const;
export type ReplenishmentMode = (typeof REPLENISHMENT_MODES)[number];

export const UNITS_OF_MEASURE = ['g', 'kg', 'ml', 'l', 'unit'] as const;
export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];

export const items = pgTable(
	'items',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		code: text('code').notNull(),
		name: text('name').notNull(),
		replenishmentMode: text('replenishment_mode')
			.$type<ReplenishmentMode>()
			.notNull()
			.default('buy'),
		baseUnit: text('base_unit').$type<UnitOfMeasure>().notNull().default('g'),
		/** Costo de referencia por lote/unidad de compra */
		referenceCost: doublePrecision('reference_cost').notNull().default(0),
		/** Cantidad a la que corresponde el costo de referencia (ej. 1 kg o 1000 g) */
		purchaseQuantity: doublePrecision('purchase_quantity').notNull().default(1),
		/** Rendimiento base matemático cuando este ítem tiene una Receta (ej. 1 torta o 1000 g de crema) */
		yieldQuantity: doublePrecision('yield_quantity').notNull().default(1),
		/** Stock actual en unidad base */
		currentStock: doublePrecision('current_stock').notNull().default(0),
		/** Stock mínimo de seguridad / vidriera en unidad base */
		minStock: doublePrecision('min_stock').notNull().default(0),
		notes: text('notes'),
		batches: jsonb('batches').$type<ItemStockBatch[]>().notNull().default([]),
		recipeConfig: jsonb('recipe_config').$type<ItemRecipeConfig>(),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('items_business_code_unique').on(table.businessId, table.code),
		index('items_business_replenishment_mode_idx').on(table.businessId, table.replenishmentMode)
	]
);

export const recipeLines = pgTable(
	'recipe_lines',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		parentItemId: text('parent_item_id')
			.notNull()
			.references(() => items.id, { onDelete: 'cascade' }),
		componentItemId: text('component_item_id')
			.notNull()
			.references(() => items.id, { onDelete: 'restrict' }),
		quantity: doublePrecision('quantity').notNull(),
		unit: text('unit').$type<UnitOfMeasure>().notNull(),
		notes: text('notes'),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(table) => [
		index('recipe_lines_parent_item_idx').on(table.parentItemId),
		index('recipe_lines_component_item_idx').on(table.componentItemId)
	]
);

export const stockLosses = pgTable(
	'stock_losses',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		itemId: text('item_id').references(() => items.id, { onDelete: 'set null' }),
		itemCodeSnapshot: text('item_code_snapshot').notNull(),
		itemNameSnapshot: text('item_name_snapshot').notNull(),
		itemReplenishmentModeSnapshot: text('item_replenishment_mode_snapshot')
			.$type<ReplenishmentMode>()
			.notNull()
			.default('buy'),
		baseUnitSnapshot: text('base_unit_snapshot').$type<UnitOfMeasure>().notNull(),
		batchId: text('batch_id'),
		batchAllocations: jsonb('batch_allocations')
			.$type<StockLossBatchAllocation[]>()
			.notNull()
			.default([]),
		quantity: doublePrecision('quantity').notNull(),
		unitCost: doublePrecision('unit_cost').notNull().default(0),
		totalLossCost: doublePrecision('total_loss_cost').notNull().default(0),
		reason: text('reason').$type<StockLossReason>().notNull(),
		source: text('source').$type<StockLossSource>().notNull().default('manual'),
		idempotencyKey: text('idempotency_key'),
		referenceOrderId: text('reference_order_id').references((): AnyPgColumn => orders.id, {
			onDelete: 'set null'
		}),
		notes: text('notes'),
		recordedByUserId: text('recorded_by_user_id').references(() => user.id, {
			onDelete: 'set null'
		}),
		occurredAt: timestamp('occurred_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('stock_losses_business_occurred_idx').on(table.businessId, table.occurredAt),
		index('stock_losses_business_item_idx').on(table.businessId, table.itemId),
		index('stock_losses_business_reason_idx').on(table.businessId, table.reason),
		uniqueIndex('stock_losses_idempotency_key_unique')
			.on(table.idempotencyKey)
			.where(sql`${table.idempotencyKey} IS NOT NULL`)
	]
);
