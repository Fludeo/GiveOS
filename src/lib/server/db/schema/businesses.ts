import { v7 as uuidv7 } from 'uuid';
import {
	boolean,
	index,
	jsonb,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';
import type { BusinessSettings } from '#lib/features/businesses/domain/business.entity';
import type { MemberSection } from '#lib/features/businesses/domain/permissions';
import { user } from './auth';
import { subscriptionAccounts } from './subscriptions';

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
