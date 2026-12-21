CREATE TABLE IF NOT EXISTS "ai_prompt_caches" (
	"cache_key" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'gemini' NOT NULL,
	"model" text NOT NULL,
	"resource_name" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"updated_at" timestamp NOT NULL
);
