-- The fair test (2026-12, user decision): a creative is rated on its first
-- 5 days of spend, once it spent at least the minimum there, and the minimum
-- becomes $300 for EVERY brand ("Move all brands to $300"). This moves each
-- brand's GENERAL rule; per-platform overrides (platform_rating_rules) keep
-- the values their admins set.
UPDATE "rating_rules" SET "min_spend" = 300, "updated_at" = now();
