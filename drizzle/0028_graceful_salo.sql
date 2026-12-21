ALTER TABLE "push_subscriptions" DROP COLUMN IF EXISTS "notify_orders";--> statement-breakpoint
ALTER TABLE "push_subscriptions" DROP COLUMN IF EXISTS "notify_messages";--> statement-breakpoint
ALTER TABLE "push_subscriptions" DROP COLUMN IF EXISTS "notify_only_paused_messages";