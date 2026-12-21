import type { BusinessSettings } from '#lib/features/businesses/domain/business.entity';
import type { MemberSection } from '#lib/features/businesses/domain/permissions';
import type { PlanFeatures } from '#lib/features/subscriptions/domain/plan-features';
import type {
	CreditGrantSource,
	PaymentProvider,
	SubscriptionBillingMode,
	SubscriptionPaymentKind,
	SubscriptionPaymentStatus,
	SubscriptionPriceStatus,
	SubscriptionProductKind,
	SubscriptionStatus
} from '#lib/features/subscriptions/domain/subscription.entity';
import type { DraftPayload, DraftStatus } from '#lib/features/drafts/domain/draft.entity';
import type {
	OrderItemConfiguration,
	ProductOptionGroup
} from '#lib/features/orders/domain/product-options.entity';
// GiveOS PostgreSQL Schema - Drizzle ORM
import { v7 as uuidv7 } from 'uuid';
import { sql } from 'drizzle-orm';
import {
	boolean,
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
import type {
	StockLossBatchAllocation,
	StockLossReason,
	StockLossSource
} from '#lib/features/items/domain/stock-loss.entity';
import type {
	AgentFlowState,
	ChatAgentFlowState
} from '#lib/features/ai/domain/agent-flow.entity';

// ==========================================
// Better Auth Schema (PostgreSQL)
// ==========================================

export const SYSTEM_ROLES = ['user', 'superadmin'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const user = pgTable(
	'user',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		email: text('email').notNull().unique(),
		emailVerified: boolean('email_verified').notNull().default(false),
		image: text('image'),
		systemRole: text('system_role').$type<SystemRole>().notNull().default('user'),
		isStaffAccount: boolean('is_staff_account').notNull().default(false),
		staffUsername: text('staff_username'),
		staffBusinessId: text('staff_business_id').references((): AnyPgColumn => businesses.id, {
			onDelete: 'cascade'
		}),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('user_single_superadmin_unique')
			.on(table.systemRole)
			.where(sql`${table.systemRole} = 'superadmin'`),
		uniqueIndex('user_staff_business_username_unique')
			.on(table.staffBusinessId, table.staffUsername)
			.where(sql`${table.staffBusinessId} IS NOT NULL AND ${table.staffUsername} IS NOT NULL`)
	]
);

export const session = pgTable('session', {
	id: text('id').primaryKey(),
	expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
	token: text('token').notNull().unique(),
	createdAt: timestamp('created_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date()),
	ipAddress: text('ip_address'),
	userAgent: text('user_agent'),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' })
});

export const account = pgTable('account', {
	id: text('id').primaryKey(),
	accountId: text('account_id').notNull(),
	providerId: text('provider_id').notNull(),
	userId: text('user_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	accessToken: text('access_token'),
	refreshToken: text('refresh_token'),
	idToken: text('id_token'),
	accessTokenExpiresAt: timestamp('access_token_expires_at', { mode: 'date' }),
	refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { mode: 'date' }),
	scope: text('scope'),
	password: text('password'),
	createdAt: timestamp('created_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date())
});

export const verification = pgTable('verification', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull(),
	value: text('value').notNull(),
	expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
	createdAt: timestamp('created_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date())
});

// ==========================================
// Domain Schema: Businesses (Many-to-Many with Users)
// ==========================================

export const BUSINESS_ROLES = ['owner', 'admin', 'member'] as const;
export type BusinessRole = (typeof BUSINESS_ROLES)[number];

export const businesses = pgTable(
	'businesses',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		name: text('name').notNull(),
		slug: text('slug'),
		description: text('description').notNull().default(''),
		whatsapp: text('whatsapp').notNull().default(''),
		openingHours: text('opening_hours').notNull().default(''),
		settings: jsonb('settings').$type<BusinessSettings>(),
		subscriptionAccountId: text('subscription_account_id').references(
			(): AnyPgColumn => subscriptionAccounts.id,
			{ onDelete: 'set null' }
		),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('businesses_slug_unique').on(table.slug),
		index('businesses_subscription_account_idx').on(table.subscriptionAccountId)
	]
);

export const userBusinesses = pgTable(
	'user_businesses',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		role: text('role').$type<BusinessRole>().notNull().default('owner'),
		permissions: jsonb('permissions').$type<MemberSection[]>().notNull().default([]),
		isActive: boolean('is_active').notNull().default(true),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('user_businesses_user_business_unique').on(table.userId, table.businessId)
	]
);

// ==========================================
// Domain Schema: Items & Multi-level Recipes (Scoped to Business)
// ==========================================

export const ITEM_TYPES = ['raw_material', 'prepared'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

export const UNITS_OF_MEASURE = ['g', 'kg', 'ml', 'l', 'unit'] as const;
export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];
import type { ItemStockBatch, ItemRecipeConfig } from '#lib/features/items/domain/item.entity';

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
		type: text('type').$type<ItemType>().notNull().default('raw_material'),
		baseUnit: text('base_unit').$type<UnitOfMeasure>().notNull().default('g'),
		/** Costo de referencia por lote/unidad de compra (para materias primas) */
		referenceCost: doublePrecision('reference_cost').notNull().default(0),
		/** Cantidad a la que corresponde el costo de referencia (ej. 1 kg o 1000 g) */
		purchaseQuantity: doublePrecision('purchase_quantity').notNull().default(1),
		/** Rendimiento base cuando este ítem se produce mediante una Receta (ej. 1 torta o 1000 g de crema) */
		yieldQuantity: doublePrecision('yield_quantity').notNull().default(1),
		/** Stock actual en unidad base */
		currentStock: doublePrecision('current_stock').notNull().default(0),
		/** Stock mínimo de alerta en unidad base */
		minStock: doublePrecision('min_stock').notNull().default(0),
		notes: text('notes'),
		batches: jsonb('batches').$type<ItemStockBatch[]>().notNull().default([]),
		recipeConfig: jsonb('recipe_config').$type<ItemRecipeConfig>(),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('items_business_code_unique').on(table.businessId, table.code)]
);

export const recipeLines = pgTable('recipe_lines', {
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
});

// ==========================================
// Domain Schema: Sales Products & Hybrid Orders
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

export const salesProductItems = pgTable('sales_product_items', {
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
});

export const ORDER_STATUSES = ['unconfirmed', 'pending', 'completed', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'partially_paid', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_ITEM_FULFILLMENT_TYPES = ['immediate', 'preorder'] as const;
export type OrderItemFulfillmentType = (typeof ORDER_ITEM_FULFILLMENT_TYPES)[number];

export const ORDER_ITEM_STATUSES = ['pending_delivery', 'ready', 'delivered', 'cancelled'] as const;
export type OrderItemStatus = (typeof ORDER_ITEM_STATUSES)[number];

// ==========================================
// Domain Schema: Customers (Scoped to Business)
// ==========================================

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

export const orderItems = pgTable('order_items', {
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
});

// ==========================================
// Domain Schema: Chat Sessions & Messages
// ==========================================

export const chatSessions = pgTable(
	'chat_sessions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		channel: text('channel').notNull().default('whatsapp'),
		customerPhone: text('customer_phone').notNull(),
		customerName: text('customer_name').notNull().default(''),
		lastMessageText: text('last_message_text').notNull().default(''),
		lastMessageAt: timestamp('last_message_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		unreadCount: integer('unread_count').notNull().default(0),
		botPaused: boolean('bot_paused').notNull().default(false),
		botPausedAt: timestamp('bot_paused_at', { mode: 'date' }),
		botPausedUntil: timestamp('bot_paused_until', { mode: 'date' }),
		lastAlertTopicId: text('last_alert_topic_id'),
		lastAlertAt: timestamp('last_alert_at', { mode: 'date' }),
		lastAlertAcknowledgedAt: timestamp('last_alert_acknowledged_at', { mode: 'date' }),
		agentFlowState: jsonb('agent_flow_state').$type<ChatAgentFlowState | null>(),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('chat_sessions_business_idx').on(table.businessId),
		uniqueIndex('chat_sessions_business_phone_channel_idx').on(
			table.businessId,
			table.customerPhone,
			table.channel
		)
	]
);

export const chatMessages = pgTable(
	'chat_messages',
	{
		id: text('id').primaryKey(),
		sessionId: text('session_id')
			.notNull()
			.references(() => chatSessions.id, { onDelete: 'cascade' }),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		fromMe: boolean('from_me').notNull().default(false),
		isBot: boolean('is_bot').notNull().default(false),
		senderName: text('sender_name').notNull().default(''),
		text: text('text').notNull(),
		isRead: boolean('is_read').notNull().default(false),
		rawKey: jsonb('raw_key'),
		timestamp: timestamp('timestamp', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('chat_messages_session_idx').on(table.sessionId),
		index('chat_messages_business_idx').on(table.businessId),
		index('chat_messages_timestamp_idx').on(table.timestamp)
	]
);

// ==========================================
// Domain Schema: Dynamic Drafts (JSONB Staging)
// ==========================================

export const drafts = pgTable(
	'drafts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		sessionId: text('session_id'),
		chatSessionId: text('chat_session_id').references(() => chatSessions.id, {
			onDelete: 'set null'
		}),
		title: text('title').notNull().default('Borrador activo'),
		status: text('status').$type<DraftStatus>().notNull().default('active'),
		payload: jsonb('payload')
			.$type<DraftPayload>()
			.notNull()
			.$defaultFn(() => ({ entries: [] })),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('drafts_business_idx').on(table.businessId),
		index('drafts_business_status_idx').on(table.businessId, table.status),
		index('drafts_chat_session_idx').on(table.chatSessionId)
	]
);

// ==========================================
// Domain Schema: Web Push Subscriptions (Scoped to User / Device)
// ==========================================

export const pushSubscriptions = pgTable(
	'push_subscriptions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		endpoint: text('endpoint').notNull(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		userAgent: text('user_agent').notNull().default(''),
		topicPreferences: jsonb('topic_preferences')
			.$type<Record<string, boolean>>()
			.notNull()
			.default({}),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('push_subscriptions_user_idx').on(table.userId),
		uniqueIndex('push_subscriptions_endpoint_unique').on(table.endpoint)
	]
);

// ==========================================
// Domain Schema: Stock Losses / Mermas Ledger
// ==========================================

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
		itemTypeSnapshot: text('item_type_snapshot').$type<ItemType>().notNull(),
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
		referenceOrderId: text('reference_order_id').references(() => orders.id, {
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

// ==========================================
// Domain Schema: Customizable Agent Flows
// ==========================================

export const agentFlows = pgTable(
	'agent_flows',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		description: text('description'),
		isDefault: boolean('is_default').notNull().default(false),
		isActive: boolean('is_active').notNull().default(true),
		initialStateId: text('initial_state_id').notNull(),
		states: jsonb('states').$type<AgentFlowState[]>().notNull().default([]),
		publishedInitialStateId: text('published_initial_state_id'),
		publishedStates: jsonb('published_states').$type<AgentFlowState[] | null>(),
		publishedAt: timestamp('published_at', { mode: 'date' }),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [index('agent_flows_business_idx').on(table.businessId)]
);

// ==========================================
// Domain Schema: Internal Assistant Sessions
// ==========================================

export interface AssistantSessionMessage {
	id: string;
	role: 'user' | 'assistant';
	text: string;
	createdAt: string;
	toolsExecuted?: Array<{ name: string; args: Record<string, any>; result: any }>;
	durationMs?: number;
}

export const assistantSessions = pgTable(
	'assistant_sessions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		title: text('title').notNull().default('Nueva conversación'),
		messages: jsonb('messages').$type<AssistantSessionMessage[]>().notNull().default([]),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('assistant_sessions_business_user_idx').on(table.businessId, table.userId, table.updatedAt)
	]
);

// ==========================================
// Domain Schema: AI Usage & Credits Ledger
// ==========================================

export type AiUsageSource = 'assistant' | 'bot';

export const aiUsageLedger = pgTable(
	'ai_usage_ledger',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		businessId: text('business_id')
			.notNull()
			.references(() => businesses.id, { onDelete: 'cascade' }),
		source: text('source').$type<AiUsageSource>().notNull(),
		sessionId: text('session_id'),
		operation: text('operation').notNull().default('chat'),
		promptPreview: text('prompt_preview'),
		toolsUsed: jsonb('tools_used').$type<string[]>().notNull().default([]),
		rounds: integer('rounds').notNull().default(1),
		provider: text('provider').notNull().default('gemini'),
		model: text('model').notNull().default(''),
		inputTokens: integer('input_tokens').notNull().default(0),
		cachedTokens: integer('cached_tokens').notNull().default(0),
		outputTokens: integer('output_tokens').notNull().default(0),
		totalTokens: integer('total_tokens').notNull().default(0),
		creditsUsed: integer('credits_used').notNull().default(0),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('ai_usage_ledger_business_created_idx').on(table.businessId, table.createdAt),
		index('ai_usage_ledger_business_session_idx').on(table.businessId, table.sessionId, table.createdAt)
	]
);

export const aiPromptCaches = pgTable('ai_prompt_caches', {
	cacheKey: text('cache_key').primaryKey(),
	provider: text('provider').notNull().default('gemini'),
	model: text('model').notNull(),
	resourceName: text('resource_name').notNull(),
	expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
	updatedAt: timestamp('updated_at', { mode: 'date' })
		.notNull()
		.$defaultFn(() => new Date())
});

// ==========================================
// Domain Schema: Subscriptions, Plans, Multi-Country Prices & Credit Wallet
// ==========================================

export const subscriptionAccounts = pgTable(
	'subscription_accounts',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		ownerUserId: text('owner_user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		countryCode: text('country_code').notNull().default('AR'),
		billingEmail: text('billing_email'),
		taxId: text('tax_id'),
		featureOverrides: jsonb('feature_overrides').$type<Partial<PlanFeatures> | null>(),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('subscription_accounts_owner_unique').on(table.ownerUserId)]
);

export const subscriptionProducts = pgTable(
	'subscription_products',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		code: text('code').notNull(),
		kind: text('kind').$type<SubscriptionProductKind>().notNull().default('plan'),
		name: text('name').notNull(),
		description: text('description').notNull().default(''),
		isActive: boolean('is_active').notNull().default(true),
		isDefaultFree: boolean('is_default_free').notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0),
		features: jsonb('features').$type<PlanFeatures>().notNull(),
		creditsAmount: integer('credits_amount').notNull().default(0),
		referenceAmountUsdCents: integer('reference_amount_usd_cents').notNull().default(0),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('subscription_products_code_unique').on(table.code)]
);

export const subscriptionPrices = pgTable(
	'subscription_prices',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		productId: text('product_id')
			.notNull()
			.references(() => subscriptionProducts.id, { onDelete: 'cascade' }),
		countryCode: text('country_code').notNull().default('AR'),
		currency: text('currency').notNull().default('ARS'),
		provider: text('provider').$type<PaymentProvider>().notNull().default('mercadopago'),
		billingMode: text('billing_mode')
			.$type<SubscriptionBillingMode>()
			.notNull()
			.default('prepaid'),
		durationDays: integer('duration_days'),
		unitAmountCents: integer('unit_amount_cents').notNull().default(0),
		version: integer('version').notNull().default(1),
		status: text('status').$type<SubscriptionPriceStatus>().notNull().default('active'),
		externalPriceId: text('external_price_id'),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('subscription_prices_product_country_status_idx').on(
			table.productId,
			table.countryCode,
			table.status
		)
	]
);

export const subscriptions = pgTable(
	'subscriptions',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		accountId: text('account_id')
			.notNull()
			.references(() => subscriptionAccounts.id, { onDelete: 'cascade' }),
		productId: text('product_id')
			.notNull()
			.references(() => subscriptionProducts.id, { onDelete: 'restrict' }),
		priceId: text('price_id').references(() => subscriptionPrices.id, { onDelete: 'set null' }),
		provider: text('provider').$type<PaymentProvider>().notNull().default('manual'),
		billingMode: text('billing_mode')
			.$type<SubscriptionBillingMode>()
			.notNull()
			.default('prepaid'),
		externalSubscriptionId: text('external_subscription_id'),
		status: text('status').$type<SubscriptionStatus>().notNull().default('active'),
		currentPeriodStart: timestamp('current_period_start', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		currentPeriodEnd: timestamp('current_period_end', { mode: 'date' }),
		gracePeriodEndsAt: timestamp('grace_period_ends_at', { mode: 'date' }),
		lastCreditGrantAt: timestamp('last_credit_grant_at', { mode: 'date' }),
		canceledAt: timestamp('canceled_at', { mode: 'date' }),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [uniqueIndex('subscriptions_account_unique').on(table.accountId)]
);

export const subscriptionPayments = pgTable(
	'subscription_payments',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		accountId: text('account_id')
			.notNull()
			.references(() => subscriptionAccounts.id, { onDelete: 'cascade' }),
		subscriptionId: text('subscription_id').references(() => subscriptions.id, {
			onDelete: 'set null'
		}),
		productId: text('product_id')
			.notNull()
			.references(() => subscriptionProducts.id, { onDelete: 'restrict' }),
		priceId: text('price_id').references(() => subscriptionPrices.id, { onDelete: 'set null' }),
		kind: text('kind').$type<SubscriptionPaymentKind>().notNull(),
		provider: text('provider').$type<PaymentProvider>().notNull().default('manual'),
		externalPaymentId: text('external_payment_id'),
		checkoutUrl: text('checkout_url'),
		idempotencyKey: text('idempotency_key').notNull(),
		status: text('status').$type<SubscriptionPaymentStatus>().notNull().default('pending'),
		amountCents: integer('amount_cents').notNull().default(0),
		currency: text('currency').notNull().default('ARS'),
		countryCode: text('country_code').notNull().default('AR'),
		durationDays: integer('duration_days'),
		creditsAmount: integer('credits_amount'),
		notes: text('notes'),
		paidAt: timestamp('paid_at', { mode: 'date' }),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date()),
		updatedAt: timestamp('updated_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('subscription_payments_idempotency_unique').on(table.idempotencyKey),
		index('subscription_payments_account_created_idx').on(table.accountId, table.createdAt)
	]
);

export const aiCreditGrants = pgTable(
	'ai_credit_grants',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		accountId: text('account_id')
			.notNull()
			.references(() => subscriptionAccounts.id, { onDelete: 'cascade' }),
		paymentId: text('payment_id').references(() => subscriptionPayments.id, {
			onDelete: 'set null'
		}),
		subscriptionId: text('subscription_id').references(() => subscriptions.id, {
			onDelete: 'set null'
		}),
		source: text('source').$type<CreditGrantSource>().notNull(),
		totalCredits: integer('total_credits').notNull(),
		remainingCredits: integer('remaining_credits').notNull(),
		expiresAt: timestamp('expires_at', { mode: 'date' }),
		notes: text('notes'),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [index('ai_credit_grants_account_expires_idx').on(table.accountId, table.expiresAt)]
);

export const paymentWebhookEvents = pgTable(
	'payment_webhook_events',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		provider: text('provider').$type<PaymentProvider>().notNull(),
		externalEventId: text('external_event_id').notNull(),
		eventType: text('event_type').notNull(),
		payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
		status: text('status').notNull().default('received'),
		error: text('error'),
		processedAt: timestamp('processed_at', { mode: 'date' }),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('payment_webhook_events_provider_event_unique').on(
			table.provider,
			table.externalEventId
		)
	]
);

export const subscriptionAuditLogs = pgTable(
	'subscription_audit_logs',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => uuidv7()),
		actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		accountId: text('account_id').references(() => subscriptionAccounts.id, {
			onDelete: 'set null'
		}),
		action: text('action').notNull(),
		entityType: text('entity_type').notNull(),
		entityId: text('entity_id').notNull(),
		payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
		reason: text('reason'),
		createdAt: timestamp('created_at', { mode: 'date' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		index('subscription_audit_logs_account_created_idx').on(table.accountId, table.createdAt)
	]
);
