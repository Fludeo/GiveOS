ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_initial_state_id" text;--> statement-breakpoint
ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_states" jsonb;--> statement-breakpoint
ALTER TABLE "agent_flows" ADD COLUMN IF NOT EXISTS "published_at" timestamp;