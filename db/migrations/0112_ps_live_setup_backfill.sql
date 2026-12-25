-- Every brand that has Pricing setups gets its ONE live setup (2026-12-25,
-- user decision): "12 Dec to 12 Jan" where a brand has it, else the setup
-- opened last; it counts as live since the day it was made. Every other setup
-- becomes a scenario by having no row here. Only inserts: no setup, name or
-- number is changed. Idempotent: a brand with a live setup is skipped.
INSERT INTO "ps_live_periods" ("account_id", "version_id", "name", "data", "started_at", "set_by")
SELECT DISTINCT ON (v."account_id")
  v."account_id", v."id", v."name", v."data", v."created_at", v."updated_by"
FROM "ps_versions" v
WHERE NOT EXISTS (
  SELECT 1 FROM "ps_live_periods" p
  WHERE p."account_id" = v."account_id" AND p."ended_at" IS NULL
)
ORDER BY v."account_id", (v."name" = '12 Dec to 12 Jan') DESC, v."opened_at" DESC, v."updated_at" DESC;
