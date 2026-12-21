-- Migration 0032: Unified Items (replenishment_mode), Flexible Lot Sizing, Indexes & production_orders

-- 1. Strict 3-step migration on "items"
ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "replenishment_mode" text DEFAULT 'buy' NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name = 'items' AND column_name = 'type'
	) THEN
		UPDATE "items"
		SET "replenishment_mode" = 'make'
		WHERE "type" = 'prepared'
		   OR EXISTS (
				SELECT 1 FROM "recipe_lines" rl
				WHERE rl."parent_item_id" = "items"."id"
		   );
		ALTER TABLE "items" DROP COLUMN "type";
	END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "items_business_replenishment_mode_idx" ON "items" ("business_id", "replenishment_mode");
--> statement-breakpoint

-- 2. Strict migration on "stock_losses"
ALTER TABLE "stock_losses" ADD COLUMN IF NOT EXISTS "item_replenishment_mode_snapshot" text DEFAULT 'buy' NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (
		SELECT 1 FROM information_schema.columns
		WHERE table_schema = 'public' AND table_name = 'stock_losses' AND column_name = 'item_type_snapshot'
	) THEN
		UPDATE "stock_losses"
		SET "item_replenishment_mode_snapshot" = CASE
			WHEN "item_type_snapshot" = 'prepared' THEN 'make'
			ELSE 'buy'
		END;
		ALTER TABLE "stock_losses" DROP COLUMN "item_type_snapshot";
	END IF;
END $$;
--> statement-breakpoint

-- 3. New indexes on FKs & frequent queries
CREATE INDEX IF NOT EXISTS "recipe_lines_parent_item_idx" ON "recipe_lines" ("parent_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recipe_lines_component_item_idx" ON "recipe_lines" ("component_item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sales_product_items_sales_product_idx" ON "sales_product_items" ("sales_product_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sales_product_items_item_idx" ON "sales_product_items" ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_order_idx" ON "order_items" ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_sales_product_idx" ON "order_items" ("sales_product_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_fulfillment_status_delivery_idx" ON "order_items" ("fulfillment_type", "status", "delivery_date");
--> statement-breakpoint

-- 4. New table: production_orders
CREATE TABLE IF NOT EXISTS "production_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"business_id" text NOT NULL REFERENCES "businesses"("id") ON DELETE CASCADE,
	"item_id" text NOT NULL REFERENCES "items"("id") ON DELETE RESTRICT,
	"planned_quantity" double precision NOT NULL,
	"produced_quantity" double precision DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"reference_order_item_id" text REFERENCES "order_items"("id") ON DELETE SET NULL,
	"planning_batch_id" text,
	"parent_production_order_id" text REFERENCES "production_orders"("id") ON DELETE SET NULL,
	"consumed_snapshot" jsonb,
	"generated_batch_id" text,
	"scheduled_for" timestamp,
	"completed_at" timestamp,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_orders_business_status_scheduled_idx" ON "production_orders" ("business_id", "status", "scheduled_for");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_orders_business_item_status_idx" ON "production_orders" ("business_id", "item_id", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_orders_planning_batch_idx" ON "production_orders" ("planning_batch_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_orders_parent_idx" ON "production_orders" ("parent_production_order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "production_orders_reference_order_item_idx" ON "production_orders" ("reference_order_item_id");
