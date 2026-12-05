-- Each brand's delivery rate moved from the Pricing version's settings to
-- accounts.delivery_rate (2026-12-05). So no brand's numbers move on deploy,
-- the brand takes the rate of its most recently OPENED version that holds a
-- valid one (0.01–1, the range Configuration → Brands accepts). A brand with
-- no such version keeps the column default, 0.85 — the old default too.
-- Idempotent: a second run rewrites nothing.
UPDATE "accounts" AS a
SET "delivery_rate" = v.rate
FROM (
  SELECT DISTINCT ON ("account_id")
    "account_id",
    round(("data"->'settings'->>'deliveryRate')::numeric, 4) AS rate
  FROM "ps_versions"
  -- CASE, not AND: Postgres may evaluate AND's sides in either order, and a
  -- non-number cast to numeric would fail the whole migration.
  WHERE CASE WHEN jsonb_typeof("data"->'settings'->'deliveryRate') = 'number'
    THEN ("data"->'settings'->>'deliveryRate')::numeric END BETWEEN 0.01 AND 1
  ORDER BY "account_id", "opened_at" DESC, "updated_at" DESC
) AS v
WHERE a."id" = v."account_id"
  AND a."delivery_rate" IS DISTINCT FROM v.rate;
