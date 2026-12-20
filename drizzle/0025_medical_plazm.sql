DROP TABLE IF EXISTS "whatsapp_auth_keys" CASCADE;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "bot_paused_until" timestamp;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_topic_id" text;--> statement-breakpoint
ALTER TABLE "chat_sessions" ADD COLUMN IF NOT EXISTS "last_alert_at" timestamp;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "notify_only_paused_messages" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD COLUMN IF NOT EXISTS "topic_preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;