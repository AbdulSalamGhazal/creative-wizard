-- A grant per page (2026-12-25). Opening a page used to be free, so a member
-- whose permissions were picked by hand keeps every page; Pricing's three
-- pages go to whoever held one of its grants. Presets (NULL) need nothing, and
-- a removed member stays exactly as they left.
UPDATE "users" SET "permissions" = ARRAY(
  SELECT DISTINCT p FROM unnest(
    "permissions"
    || ARRAY[
      'open.overview', 'open.library', 'open.ads', 'open.campaigns', 'open.canvas',
      'open.funnel', 'open.landing_pages', 'open.compare', 'open.breakdown', 'open.fatigue',
      'open.budget_daily', 'open.budget_plan', 'open.budget_costs',
      'open.orders', 'open.insights', 'open.attribution', 'open.store_products'
    ]::text[]
    || CASE
      WHEN "permissions" && ARRAY['price_structure.view', 'price_structure.edit', 'price_structure.versions']::text[]
      THEN ARRAY['open.price_results', 'open.price_lab', 'open.price_plan']::text[]
      ELSE ARRAY[]::text[]
    END
  ) AS p
)
WHERE "permissions" IS NOT NULL AND "role" <> 'admin' AND "removed_at" IS NULL;
--> statement-breakpoint
-- What a brand's admins are told about by default, for the brands that already
-- exist. "mesbah-temp" is about to be deleted by its owner.
INSERT INTO "notification_routes" ("account_id", "event_type", "user_id")
SELECT a."id", e."event_type", u."id"
FROM "accounts" a
CROSS JOIN (VALUES
  ('upload.rolled_back'), ('store.upload_rolled_back'), ('budget.plan_saved'),
  ('budget.plan_restored'), ('pricing.live_changed'), ('pricing.committed')
) AS e("event_type")
JOIN "users" u ON u."role" = 'admin' AND u."deactivated_at" IS NULL AND u."removed_at" IS NULL
WHERE a."slug" <> 'mesbah-temp'
ON CONFLICT DO NOTHING;
