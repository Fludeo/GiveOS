ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "session_id" text;--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "operation" text DEFAULT 'chat' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "prompt_preview" text;--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "tools_used" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_usage_ledger" ADD COLUMN IF NOT EXISTS "rounds" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_ledger_business_session_idx" ON "ai_usage_ledger" USING btree ("business_id","session_id","created_at");