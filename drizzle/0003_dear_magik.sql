ALTER TABLE "items" ADD COLUMN IF NOT EXISTS "recipe_config" jsonb;
--> statement-breakpoint
DO $$ BEGIN
 IF EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'items' AND column_name = 'prep_time_minutes'
 ) THEN
  UPDATE "items"
  SET "recipe_config" = json_build_object(
   'yieldQuantity', COALESCE("yield_quantity", 1),
   'activeTimeMinutes', COALESCE("prep_time_minutes", 0),
   'passiveTimeMinutes', COALESCE("passive_time_minutes", 0),
   'isScalable', COALESCE("is_prep_time_scalable", false)
  )
  WHERE "recipe_config" IS NULL
   AND ("type" = 'prepared' OR "prep_time_minutes" > 0 OR "yield_quantity" != 1);
 END IF;
END $$;
