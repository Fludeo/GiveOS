import { v7 as uuidv7 } from 'uuid';
import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';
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
import { user } from './auth';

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
