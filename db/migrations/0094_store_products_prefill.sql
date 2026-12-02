-- Store products, pre-filled (2026-12-02, user decision: "pre-filled, you correct").
-- DATA ONLY, run AFTER the code that reads store_products is live (the old code
-- never reads these tables; this file only moves cost rows the new code reads).
--
-- 1. One product per Salla name the brand's order lines carry — names compared
--    normalised exactly as price-structure/actual/buckets.ts normalizeName does
--    (case, spacing, أ/إ/آ → ا, ة → ه, ى → ي, Arabic-Indic digits, diacritics,
--    tatweel; no word dropped); a line with no name groups by its SKU.
-- 2. Every line key (SKU, or name when Salla sent none) attached to its product.
-- 3. Costs: a row keyed by a product's NAME that is no line key (set as "the
--    product's cost" since 2026-12-02) becomes that product's cost; a product
--    whose SKUs all carry the SAME cost history gets it once, on the product,
--    and the identical SKU rows go — every line's cost is unchanged.

CREATE TEMP TABLE _sp_keys ON COMMIT DROP AS
WITH lines AS (
  SELECT account_id, COALESCE(sku, name) AS k, name, count(*) AS n
    FROM store_order_items
   WHERE COALESCE(sku, name) IS NOT NULL
   GROUP BY 1, 2, 3
), named AS (
  SELECT DISTINCT ON (account_id, k) account_id, k, COALESCE(name, k) AS label
    FROM lines
   ORDER BY account_id, k, (name IS NULL), n DESC, name
)
SELECT account_id, k, label,
       lower(btrim(regexp_replace(
         regexp_replace(
           translate(label, 'أإآةى٠١٢٣٤٥٦٧٨٩', 'اااهي0123456789'),
           '[' || chr(1611) || '-' || chr(1631) || chr(1648) || chr(1600) || ']', '', 'g'),
         '\s+', ' ', 'g'))) AS g
  FROM named;
--> statement-breakpoint
INSERT INTO store_products (account_id, name)
SELECT DISTINCT ON (account_id, g) account_id, label
  FROM (
    SELECT account_id, g, label, count(*) AS n
      FROM _sp_keys
     GROUP BY 1, 2, 3
  ) x
 ORDER BY account_id, g, n DESC, label
ON CONFLICT (account_id, name) DO NOTHING;
--> statement-breakpoint
INSERT INTO store_product_skus (account_id, sku, store_product_id, salla_name, is_new)
SELECT k.account_id, k.k, p.id, k.label, false
  FROM _sp_keys k
  JOIN store_products p
    ON p.account_id = k.account_id
   AND lower(btrim(regexp_replace(
         regexp_replace(
           translate(p.name, 'أإآةى٠١٢٣٤٥٦٧٨٩', 'اااهي0123456789'),
           '[' || chr(1611) || '-' || chr(1631) || chr(1648) || chr(1600) || ']', '', 'g'),
         '\s+', ' ', 'g'))) = k.g
ON CONFLICT (account_id, sku) DO NOTHING;
--> statement-breakpoint
-- 3a. A cost keyed by a product's name that no line carries as its key → the product's cost.
UPDATE store_product_costs c
   SET store_product_id = p.id, product_key = NULL
  FROM store_products p
 WHERE c.account_id = p.account_id
   AND c.product_key = p.name
   AND c.store_product_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM store_product_skus s WHERE s.account_id = c.account_id AND s.sku = c.product_key
   );
--> statement-breakpoint
-- 3b. Every SKU of a product with the same cost history → one history on the product.
CREATE TEMP TABLE _sp_promote ON COMMIT DROP AS
WITH sig AS (
  SELECT s.account_id, s.store_product_id, s.sku,
         string_agg(c.effective_from::text || ':' || c.unit_cost_sar::text, ',' ORDER BY c.effective_from) AS h
    FROM store_product_skus s
    LEFT JOIN store_product_costs c ON c.account_id = s.account_id AND c.product_key = s.sku
   GROUP BY 1, 2, 3
)
SELECT account_id, store_product_id, min(sku) AS one_sku
  FROM sig
 GROUP BY 1, 2
HAVING count(*) FILTER (WHERE h IS NULL) = 0
   AND count(DISTINCT h) = 1
   AND NOT EXISTS (
     SELECT 1 FROM store_product_costs c2
      WHERE c2.account_id = sig.account_id AND c2.store_product_id = sig.store_product_id
   );
--> statement-breakpoint
INSERT INTO store_product_costs (account_id, product_key, store_product_id, unit_cost_sar, effective_from, created_by_user_id, created_at)
SELECT c.account_id, NULL, pr.store_product_id, c.unit_cost_sar, c.effective_from, c.created_by_user_id, c.created_at
  FROM _sp_promote pr
  JOIN store_product_costs c ON c.account_id = pr.account_id AND c.product_key = pr.one_sku;
--> statement-breakpoint
DELETE FROM store_product_costs c
 USING _sp_promote pr, store_product_skus s
 WHERE s.account_id = pr.account_id
   AND s.store_product_id = pr.store_product_id
   AND c.account_id = s.account_id
   AND c.product_key = s.sku;
