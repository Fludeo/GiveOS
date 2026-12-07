CREATE TABLE IF NOT EXISTS "stock_losses" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL,
	"item_id" text,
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
	"reference_order_id" text,
	"notes" text,
	"recorded_by_user_id" text,
	"occurred_at" timestamp NOT NULL,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stock_losses" ADD CONSTRAINT "stock_losses_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stock_losses" ADD CONSTRAINT "stock_losses_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stock_losses" ADD CONSTRAINT "stock_losses_reference_order_id_orders_id_fk" FOREIGN KEY ("reference_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "stock_losses" ADD CONSTRAINT "stock_losses_recorded_by_user_id_user_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_losses_business_occurred_idx" ON "stock_losses" USING btree ("business_id","occurred_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_losses_business_item_idx" ON "stock_losses" USING btree ("business_id","item_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "stock_losses_business_reason_idx" ON "stock_losses" USING btree ("business_id","reason");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "stock_losses_idempotency_key_unique" ON "stock_losses" USING btree ("idempotency_key") WHERE "stock_losses"."idempotency_key" IS NOT NULL;
