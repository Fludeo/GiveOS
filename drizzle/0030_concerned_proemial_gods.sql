ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "system_role" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "is_staff_account" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "staff_username" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "staff_business_id" text;--> statement-breakpoint
ALTER TABLE "user_businesses" ADD COLUMN IF NOT EXISTS "permissions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_businesses" ADD COLUMN IF NOT EXISTS "is_active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "user" ADD CONSTRAINT "user_staff_business_id_businesses_id_fk" FOREIGN KEY ("staff_business_id") REFERENCES "public"."businesses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_single_superadmin_unique" ON "user" USING btree ("system_role") WHERE "user"."system_role" = 'superadmin';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "user_staff_business_username_unique" ON "user" USING btree ("staff_business_id","staff_username") WHERE "user"."staff_business_id" IS NOT NULL AND "user"."staff_username" IS NOT NULL;
