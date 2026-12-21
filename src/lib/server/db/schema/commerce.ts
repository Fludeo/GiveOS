import { v7 as uuidv7 } from 'uuid';
import {
	boolean,
	doublePrecision,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
import type {
	OrderItemConfiguration,
	ProductOptionGroup
} from '#lib/features/orders/domain/product-options.entity';
import { user } from './auth';
import { businesses } from './businesses';
import { items } from './inventory';

// ==========================================
// Domain Schema: Sales Products, Customers & Hybrid Orders
// ==========================================

export const SALES_PRODUCT_FULFILLMENT_MODES = ['stock', 'jit'] as const;
export type SalesProductFulfillmentMode = (typeof SALES_PRODUCT_FULFILLMENT_MODES)[number];

export const salesProducts = pgTable(
	'sales_products',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		code: text('code').notNull(),
		name: text('name').notNull(),
		salePrice: doublePrecision('sale_price').notNull().default(0),
		description: text('description'),
		isActive: boolean('is_active').notNull().default(true),
		isShortcut: boolean('is_shortcut').notNull().default(false),
		defaultFulfillmentMode: text('default_fulfillment_mode')
			.$type<SalesProductFulfillmentMode>()
			.notNull()
			.default('stock'),
		directStock: doublePrecision('direct_stock'),
		directCost: doublePrecision('direct_cost'),
		pricingTiers: text('pricing_tiers'),
		optionGroups: jsonb('option_groups')
			.$type<ProductOptionGroup[]>()
			.notNull()
			.default([]),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('sales_products_business_code_unique').on(table.businessId, table.code)]
);

export const salesProductItems = pgTable(
	'sales_product_items',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		salesProductId: text('sales_product_id')
			.notNull()
			.references(() => salesProducts.id, { onDelete: 'cascade' }),
		itemId: text('item_id')
			.notNull()
			.references(() => items.id, { onDelete: 'restrict' }),
		quantity: doublePrecision('quantity').notNull().default(1)
	},
	(table) => [
		index('sales_product_items_sales_product_idx').on(table.salesProductId),
		index('sales_product_items_item_idx').on(table.itemId)
	]
);

export const ORDER_STATUSES = ['unconfirmed', 'pending', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'partially_paid', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_ITEM_FULFILLMENT_TYPES = ['immediate', 'preorder'] as const;
export type OrderItemFulfillmentType = (typeof ORDER_ITEM_FULFILLMENT_TYPES)[number];

export const ORDER_ITEM_STATUSES = ['pending_delivery', 'ready', 'delivered', 'cancelled'] as const;
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];

export const customers = pgTable(
	'customers',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		code: text('code').notNull(),
		name: text('name').notNull(),
		phone: text('phone').notNull().default(''),
		phoneNormalized: text('phone_normalized').notNull().default(''),
		email: text('email'),
		notes: text('notes'),
		userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
		metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('customers_business_code_unique').on(table.businessId, table.code),
		index('customers_business_idx').on(table.businessId),
		index('customers_business_phone_norm_idx').on(table.businessId, table.phoneNormalized)
	]
);

export const orders = pgTable(
	'orders',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		orderNumber: text('order_number').notNull(),
		customerId: text('customer_id').references(() => customers.id, { onDelete: 'set null' }),
		customerName: text('customer_name').notNull().default('Cliente Mostrador'),
		customerPhone: text('customer_phone'),
		status: text('status').$type<OrderStatus>().notNull().default('pending'),
		paymentStatus: text('payment_status').$type<PaymentStatus>().notNull().default('pending'),
		totalAmount: doublePrecision('total_amount').notNull().default(0),
		paidAmount: doublePrecision('paid_amount').notNull().default(0),
		deliveryDate: timestamp('delivery_date', { mode: 'date' }),
		notes: text('notes'),
		transactionId: text('transaction_id'),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('orders_business_number_unique').on(table.businessId, table.orderNumber)]
);

export const orderItems = pgTable(
	'order_items',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		orderId: text('order_id')
			.notNull()
			.references(() => orders.id, { onDelete: 'cascade' }),
		salesProductId: text('sales_product_id')
			.notNull()
			.references(() => salesProducts.id, { onDelete: 'restrict' }),
		productName: text('product_name').notNull(),
		quantity: doublePrecision('quantity').notNull().default(1),
		unitPrice: doublePrecision('unit_price').notNull().default(0),
		unitCost: doublePrecision('unit_cost').notNull().default(0),
		fulfillmentType: text('fulfillment_type')
			.$type<OrderItemFulfillmentType>()
			.notNull()
			.default('immediate'),
		status: text('status').$type<OrderItemStatus>().notNull().default('delivered'),
		deliveryDate: timestamp('delivery_date', { mode: 'date' }),
		notes: text('notes'),
		configuration: jsonb('configuration').$type<OrderItemConfiguration | null>()
	},
	(table) => [
		index('order_items_order_idx').on(table.orderId),
		index('order_items_sales_product_idx').on(table.salesProductId),
		index('order_items_fulfillment_status_delivery_idx').on(
			table.fulfillmentType,
			table.status,
			table.deliveryDate
		)
	]
);
