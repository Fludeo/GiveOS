CREATE TABLE IF NOT EXISTS "chat_events" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"session_id" text NOT NULL,
	"channel" text DEFAULT 'whatsapp' NOT NULL,
	"customer_phone" text NOT NULL,
	"type" text NOT NULL,
	"mode" text,
	"actor_type" text DEFAULT 'system' NOT NULL,
	"actor_user_id" text,
	"actor_name" text,
	"message_id" text,
	"flow_id" text,
	"flow_name" text,
	"from_state_id" text,
	"from_state_name" text,
	"to_state_id" text,
	"to_state_name" text,
	"title" text NOT NULL,
	"summary" text,
	"payload" jsonb NOT NULL,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "actor_user_id" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chat_events" ADD CONSTRAINT "chat_events_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chat_events" ADD CONSTRAINT "chat_events_session_id_chat_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."chat_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chat_events" ADD CONSTRAINT "chat_events_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chat_events" ADD CONSTRAINT "chat_events_message_id_chat_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."chat_messages"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_events_business_created_idx" ON "chat_events" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_events_session_created_idx" ON "chat_events" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_events_business_phone_idx" ON "chat_events" USING btree ("business_id","customer_phone","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_events_message_idx" ON "chat_events" USING btree ("message_id");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;