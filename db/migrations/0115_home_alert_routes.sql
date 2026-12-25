-- The four daily alerts (2026-12-25) go to a brand's admins by default, for
-- the brands that already exist; a new brand gets them when it is created.
-- "mesbah-temp" is about to be deleted by its owner.
INSERT INTO "notification_routes" ("account_id", "event_type", "user_id")
SELECT a."id", e."event_type", u."id"
FROM "accounts" a
CROSS JOIN (VALUES
  ('alert.ads_missing'), ('alert.orders_stopped'), ('alert.off_plan'), ('alert.cost_missing')
) AS e("event_type")
JOIN "users" u ON u."role" = 'admin' AND u."deactivated_at" IS NULL AND u."removed_at" IS NULL
WHERE a."slug" <> 'mesbah-temp'
ON CONFLICT DO NOTHING;
