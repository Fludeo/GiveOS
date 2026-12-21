import postgres from 'postgres';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { migrate as migratePostgres } from 'drizzle-orm/postgres-js/migrator';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import { dev } from '$app/env';

import { getDb, getPgliteClient } from './index';

export async function runMigrations() {
	if (!fs.existsSync('./drizzle')) {
		console.log('[db:migrate] No migrations folder found, skipping.');
		return;
	}

	const isDev = dev || process.env.NODE_ENV === 'development';
	let dbUrl = process.env.DATABASE_URL;
	if (!dbUrl && fs.existsSync('./.env')) {
		const match = fs.readFileSync('./.env', 'utf8').match(/^DATABASE_URL=(.+)$/m);
		if (match) dbUrl = match[1].trim();
	}
	const usePglite = process.env.USE_PGLITE === 'true' || !dbUrl;

	try {
		if (usePglite) {
			getDb();
			const existingClient = getPgliteClient();
			if (existingClient) {
				await existingClient
					.exec(
						'ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "unit_cost" double precision DEFAULT 0 NOT NULL;'
					)
					.catch(() => {});
				await existingClient
					.exec(
						'ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "delivery_date" timestamp;'
					)
					.catch(() => {});

				await existingClient
					.exec(`
						CREATE TABLE IF NOT EXISTS "chat_sessions" (
							"id" text PRIMARY KEY NOT NULL,
							"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
							"channel" text DEFAULT 'whatsapp' NOT NULL,
							"customer_phone" text NOT NULL,
							"customer_name" text DEFAULT '' NOT NULL,
							"last_message_text" text DEFAULT '' NOT NULL,
							"last_message_at" timestamp DEFAULT now() NOT NULL,
							"unread_count" integer DEFAULT 0 NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL,
							"updated_at" timestamp DEFAULT now() NOT NULL
						);
						CREATE INDEX IF NOT EXISTS "chat_sessions_business_idx" ON "chat_sessions" ("business_id");
						CREATE UNIQUE INDEX IF NOT EXISTS "chat_sessions_business_phone_channel_idx" ON "chat_sessions" ("business_id", "customer_phone", "channel");

						CREATE TABLE IF NOT EXISTS "chat_messages" (
							"id" text PRIMARY KEY NOT NULL,
							"session_id" text NOT NULL REFERENCES "chat_sessions"("id") ON DELETE CASCADE,
							"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
							"from_me" boolean DEFAULT false NOT NULL,
							"is_bot" boolean DEFAULT false NOT NULL,
							"sender_name" text DEFAULT '' NOT NULL,
							"text" text NOT NULL,
							"is_read" boolean DEFAULT false NOT NULL,
							"raw_key" jsonb,
							"timestamp" timestamp DEFAULT now() NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL
						);
						ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "is_bot" boolean DEFAULT false NOT NULL;
						CREATE INDEX IF NOT EXISTS "chat_messages_session_idx" ON "chat_messages" ("session_id");
						CREATE INDEX IF NOT EXISTS "chat_messages_business_idx" ON "chat_messages" ("business_id");
						CREATE INDEX IF NOT EXISTS "chat_messages_timestamp_idx" ON "chat_messages" ("timestamp");

						CREATE TABLE IF NOT EXISTS "drafts" (
							"id" text PRIMARY KEY NOT NULL,
							"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
							"session_id" text,
							"title" text DEFAULT 'Borrador activo' NOT NULL,
							"status" text DEFAULT 'active' NOT NULL,
							"payload" jsonb DEFAULT '{"entries":[]}'::jsonb NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL,
							"updated_at" timestamp DEFAULT now() NOT NULL
						);
						CREATE INDEX IF NOT EXISTS "drafts_business_idx" ON "drafts" ("business_id");
						CREATE INDEX IF NOT EXISTS "drafts_business_status_idx" ON "drafts" ("business_id", "status");

						ALTER TABLE "businesses" ADD COLUMN IF NOT EXISTS "slug" text;
						CREATE UNIQUE INDEX IF NOT EXISTS "businesses_slug_unique" ON "businesses" ("slug");

						CREATE TABLE IF NOT EXISTS "push_subscriptions" (
							"id" text PRIMARY KEY NOT NULL,
							"user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
							"endpoint" text NOT NULL,
							"p256dh" text NOT NULL,
							"auth" text NOT NULL,
							"user_agent" text DEFAULT '' NOT NULL,
							"notify_orders" boolean DEFAULT true NOT NULL,
							"notify_messages" boolean DEFAULT true NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL,
							"updated_at" timestamp DEFAULT now() NOT NULL
						);
						CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");
						CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_endpoint_unique" ON "push_subscriptions" ("endpoint");

						CREATE TABLE IF NOT EXISTS "stock_losses" (
							"id" text PRIMARY KEY NOT NULL,
							"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
							"item_id" text REFERENCES "items"("id") ON DELETE SET NULL,
							"item_code_snapshot" text NOT NULL,
							"item_name_snapshot" text NOT NULL,
							"item_type_snapshot" text NOT NULL,
							"base_unit_snapshot" text NOT NULL,
							"batch_id" text,
							"batch_allocations" jsonb DEFAULT '[]'::jsonb NOT NULL,
							"quantity" double precision NOT NULL,
							"unit_cost" double precision DEFAULT 0 NOT NULL,
							"total_loss_cost" double precision DEFAULT 0 NOT NULL,
							"reason" text NOT NULL,
							"source" text DEFAULT 'manual' NOT NULL,
							"idempotency_key" text,
							"reference_order_id" text REFERENCES "orders"("id") ON DELETE SET NULL,
							"notes" text,
							"recorded_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
							"occurred_at" timestamp DEFAULT now() NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL
						);
						CREATE INDEX IF NOT EXISTS "stock_losses_business_occurred_idx" ON "stock_losses" ("business_id", "occurred_at");
						CREATE INDEX IF NOT EXISTS "stock_losses_business_item_idx" ON "stock_losses" ("business_id", "item_id");
						CREATE INDEX IF NOT EXISTS "stock_losses_business_reason_idx" ON "stock_losses" ("business_id", "reason");
						CREATE UNIQUE INDEX IF NOT EXISTS "stock_losses_idempotency_key_unique" ON "stock_losses" ("idempotency_key") WHERE "idempotency_key" IS NOT NULL;
						CREATE TABLE IF NOT EXISTS "agent_flows" (
							"id" text PRIMARY KEY NOT NULL,
							"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
							"name" text NOT NULL,
							"description" text,
							"is_default" boolean DEFAULT false NOT NULL,
							"is_active" boolean DEFAULT true NOT NULL,
							"initial_state_id" text NOT NULL,
							"states" jsonb DEFAULT '[]'::jsonb NOT NULL,
							"created_at" timestamp DEFAULT now() NOT NULL,
							"updated_at" timestamp DEFAULT now() NOT NULL
						);
						CREATE INDEX IF NOT EXISTS "agent_flows_business_idx" ON "agent_flows" ("business_id");
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "agent_flow_state" jsonb;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused" boolean DEFAULT false NOT NULL;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused_at" timestamp;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused_until" timestamp;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_topic_id" text;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_at" timestamp;
						ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_acknowledged_at" timestamp;
						ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "notify_only_paused_messages" boolean DEFAULT false NOT NULL;
						ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "topic_preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;
						ALTER TABLE "drafts" ADD COLUMN IF NOT EXISTS "chat_session_id" text REFERENCES "chat_sessions"("id") ON DELETE SET NULL;
						CREATE INDEX IF NOT EXISTS "drafts_chat_session_idx" ON "drafts" ("chat_session_id");
						ALTER TABLE "sales_products" ADD COLUMN IF NOT EXISTS "direct_stock" double precision;
						ALTER TABLE "sales_products" ADD COLUMN IF NOT EXISTS "direct_cost" double precision;
						ALTER TABLE "sales_products" ADD COLUMN IF NOT EXISTS "default_fulfillment_mode" text NOT NULL DEFAULT 'stock';
						ALTER TABLE "sales_products" ADD COLUMN IF NOT EXISTS "option_groups" jsonb DEFAULT '[]'::jsonb NOT NULL;
						ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "configuration" jsonb;
						ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_initial_state_id" text;
						ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_states" jsonb;
						ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_at" timestamp;
						ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "session_id" text;
						ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "operation" text NOT NULL DEFAULT 'chat';
						ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "prompt_preview" text;
						ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "tools_used" jsonb NOT NULL DEFAULT '[]'::jsonb;
						ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "rounds" integer NOT NULL DEFAULT 1;
						CREATE INDEX IF NOT EXISTS "ai_usage_ledger_business_session_idx" ON "ai_usage_ledger" ("business_id", "session_id", "created_at");
						ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "system_role" text DEFAULT 'user' NOT NULL;
						ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "is_staff_account" boolean DEFAULT false NOT NULL;
						ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "staff_username" text;
						ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "staff_business_id" text REFERENCES "businesses"("id") ON DELETE CASCADE;
						CREATE UNIQUE INDEX IF NOT EXISTS "user_single_superadmin_unique" ON "user" ("system_role") WHERE "system_role" = 'superadmin';
						CREATE UNIQUE INDEX IF NOT EXISTS "user_staff_business_username_unique" ON "user" ("staff_business_id", "staff_username") WHERE "staff_business_id" IS NOT NULL AND "staff_username" IS NOT NULL;
						ALTER TABLE "user_businesses" ADD COLUMN IF NOT EXISTS "permissions" jsonb DEFAULT '[]'::jsonb NOT NULL;
						ALTER TABLE "user_businesses" ADD COLUMN IF NOT EXISTS "is_active" boolean DEFAULT true NOT NULL;
					`)
					.catch(() => {});
			}
			if (isDev) {
				console.log('[db:migrate] Local PGlite environment detected. Skipping auto-migration on boot.');
				return;
			}
			console.log('[db:migrate] Running local PGlite migrations...');
			const client = existingClient || new PGlite(process.env.PGLITE_DATA_DIR || './.pglite_data');
			const migDb = drizzlePglite(client);
			await migratePglite(migDb, { migrationsFolder: './drizzle' });
			console.log('[db:migrate] PGlite migrations completed.');
		} else {
			if (!dbUrl) {
				throw new Error(
					'[db:migrate] DATABASE_URL is not set. PGlite is only allowed in local development.'
				);
			}

			console.log('[db:migrate] Connecting to Postgres for migrations...');
			const migrationClient = postgres(dbUrl, { max: 1 });
			try {
				await migrationClient`
					ALTER TABLE IF EXISTS "order_items" ADD COLUMN IF NOT EXISTS "delivery_date" timestamp;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_messages" ADD COLUMN IF NOT EXISTS "is_bot" boolean DEFAULT false NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "businesses" ADD COLUMN IF NOT EXISTS "slug" text;
				`.catch(() => {});
				await migrationClient`
					CREATE UNIQUE INDEX IF NOT EXISTS "businesses_slug_unique" ON "businesses" ("slug");
				`.catch(() => {});
				await migrationClient`
					CREATE TABLE IF NOT EXISTS "push_subscriptions" (
						"id" text PRIMARY KEY NOT NULL,
						"user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
						"endpoint" text NOT NULL,
						"p256dh" text NOT NULL,
						"auth" text NOT NULL,
						"user_agent" text DEFAULT '' NOT NULL,
						"notify_orders" boolean DEFAULT true NOT NULL,
						"notify_messages" boolean DEFAULT true NOT NULL,
						"created_at" timestamp DEFAULT now() NOT NULL,
						"updated_at" timestamp DEFAULT now() NOT NULL
					);
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "push_subscriptions_user_idx" ON "push_subscriptions" ("user_id");
				`.catch(() => {});
				await migrationClient`
					CREATE UNIQUE INDEX IF NOT EXISTS "push_subscriptions_endpoint_unique" ON "push_subscriptions" ("endpoint");
				`.catch(() => {});
				await migrationClient`
					CREATE TABLE IF NOT EXISTS "stock_losses" (
						"id" text PRIMARY KEY NOT NULL,
						"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
						"item_id" text REFERENCES "items"("id") ON DELETE SET NULL,
						"item_code_snapshot" text NOT NULL,
						"item_name_snapshot" text NOT NULL,
						"item_type_snapshot" text NOT NULL,
						"base_unit_snapshot" text NOT NULL,
						"batch_id" text,
						"batch_allocations" jsonb DEFAULT '[]'::jsonb NOT NULL,
						"quantity" double precision NOT NULL,
						"unit_cost" double precision DEFAULT 0 NOT NULL,
						"total_loss_cost" double precision DEFAULT 0 NOT NULL,
						"reason" text NOT NULL,
						"source" text DEFAULT 'manual' NOT NULL,
						"idempotency_key" text,
						"reference_order_id" text REFERENCES "orders"("id") ON DELETE SET NULL,
						"notes" text,
						"recorded_by_user_id" text REFERENCES "user"("id") ON DELETE SET NULL,
						"occurred_at" timestamp DEFAULT now() NOT NULL,
						"created_at" timestamp DEFAULT now() NOT NULL
					);
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "stock_losses_business_occurred_idx" ON "stock_losses" ("business_id", "occurred_at");
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "stock_losses_business_item_idx" ON "stock_losses" ("business_id", "item_id");
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "stock_losses_business_reason_idx" ON "stock_losses" ("business_id", "reason");
				`.catch(() => {});
				await migrationClient`
					CREATE UNIQUE INDEX IF NOT EXISTS "stock_losses_idempotency_key_unique" ON "stock_losses" ("idempotency_key") WHERE "idempotency_key" IS NOT NULL;
				`.catch(() => {});
				await migrationClient`
					CREATE TABLE IF NOT EXISTS "agent_flows" (
						"id" text PRIMARY KEY NOT NULL,
						"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
						"name" text NOT NULL,
						"description" text,
						"is_default" boolean DEFAULT false NOT NULL,
						"is_active" boolean DEFAULT true NOT NULL,
						"initial_state_id" text NOT NULL,
						"states" jsonb DEFAULT '[]'::jsonb NOT NULL,
						"created_at" timestamp DEFAULT now() NOT NULL,
						"updated_at" timestamp DEFAULT now() NOT NULL
					);
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "agent_flows_business_idx" ON "agent_flows" ("business_id");
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "agent_flow_state" jsonb;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused" boolean DEFAULT false NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused_at" timestamp;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused_until" timestamp;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_topic_id" text;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_at" timestamp;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_acknowledged_at" timestamp;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "push_subscriptions" ADD COLUMN IF NOT EXISTS "notify_only_paused_messages" boolean DEFAULT false NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "push_subscriptions" ADD COLUMN IF NOT EXISTS "topic_preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "drafts" ADD COLUMN IF NOT EXISTS "chat_session_id" text REFERENCES "chat_sessions"("id") ON DELETE SET NULL;
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "drafts_chat_session_idx" ON "drafts" ("chat_session_id");
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "sales_products" ADD COLUMN IF NOT EXISTS "direct_stock" double precision;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "sales_products" ADD COLUMN IF NOT EXISTS "direct_cost" double precision;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "sales_products" ADD COLUMN IF NOT EXISTS "default_fulfillment_mode" text NOT NULL DEFAULT 'stock';
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "sales_products" ADD COLUMN IF NOT EXISTS "option_groups" jsonb DEFAULT '[]'::jsonb NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "order_items" ADD COLUMN IF NOT EXISTS "configuration" jsonb;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "agent_flows" ADD COLUMN IF NOT EXISTS "published_initial_state_id" text;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "agent_flows" ADD COLUMN IF NOT EXISTS "published_states" jsonb;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "agent_flows" ADD COLUMN IF NOT EXISTS "published_at" timestamp;
				`.catch(() => {});
				await migrationClient`
					CREATE TABLE IF NOT EXISTS "assistant_sessions" (
						"id" text PRIMARY KEY NOT NULL,
						"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
						"user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
						"title" text DEFAULT 'Nueva conversación' NOT NULL,
						"messages" jsonb DEFAULT '[]'::jsonb NOT NULL,
						"created_at" timestamp DEFAULT now() NOT NULL,
						"updated_at" timestamp DEFAULT now() NOT NULL
					);
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "assistant_sessions_business_user_idx" ON "assistant_sessions" ("business_id", "user_id", "updated_at");
				`.catch(() => {});
				await migrationClient`
					CREATE TABLE IF NOT EXISTS "ai_usage_ledger" (
						"id" text PRIMARY KEY NOT NULL,
						"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
						"source" text NOT NULL,
						"provider" text DEFAULT 'gemini' NOT NULL,
						"model" text DEFAULT '' NOT NULL,
						"input_tokens" integer DEFAULT 0 NOT NULL,
						"cached_tokens" integer DEFAULT 0 NOT NULL,
						"output_tokens" integer DEFAULT 0 NOT NULL,
						"total_tokens" integer DEFAULT 0 NOT NULL,
						"credits_used" integer DEFAULT 0 NOT NULL,
						"created_at" timestamp DEFAULT now() NOT NULL
					);
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "ai_usage_ledger_business_created_idx" ON "ai_usage_ledger" ("business_id", "created_at");
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "session_id" text;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "operation" text DEFAULT 'chat' NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "prompt_preview" text;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "tools_used" jsonb DEFAULT '[]'::jsonb NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "rounds" integer DEFAULT 1 NOT NULL;
				`.catch(() => {});
				await migrationClient`
					CREATE INDEX IF NOT EXISTS "ai_usage_ledger_business_session_idx" ON "ai_usage_ledger" ("business_id", "session_id", "created_at");
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user" ADD COLUMN IF NOT EXISTS "system_role" text DEFAULT 'user' NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user" ADD COLUMN IF NOT EXISTS "is_staff_account" boolean DEFAULT false NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user" ADD COLUMN IF NOT EXISTS "staff_username" text;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user" ADD COLUMN IF NOT EXISTS "staff_business_id" text REFERENCES "businesses"("id") ON DELETE CASCADE;
				`.catch(() => {});
				await migrationClient`
					CREATE UNIQUE INDEX IF NOT EXISTS "user_single_superadmin_unique" ON "user" ("system_role") WHERE "system_role" = 'superadmin';
				`.catch(() => {});
				await migrationClient`
					CREATE UNIQUE INDEX IF NOT EXISTS "user_staff_business_username_unique" ON "user" ("staff_business_id", "staff_username") WHERE "staff_business_id" IS NOT NULL AND "staff_username" IS NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user_businesses" ADD COLUMN IF NOT EXISTS "permissions" jsonb DEFAULT '[]'::jsonb NOT NULL;
				`.catch(() => {});
				await migrationClient`
					ALTER TABLE IF EXISTS "user_businesses" ADD COLUMN IF NOT EXISTS "is_active" boolean DEFAULT true NOT NULL;
				`.catch(() => {});
				const db = drizzlePostgres(migrationClient);

				console.log('[db:migrate] Running Drizzle migrations...');
				await migratePostgres(db, { migrationsFolder: './drizzle' });
				console.log('[db:migrate] Migrations completed successfully.');
			} finally {
				await migrationClient.end().catch(() => {});
			}
		}
	} catch (error) {
		console.error('[db:migrate] Migration error:', error);
		if (!isDev) {
			throw error;
		}
	}
}
