-- Custom SQL migration file, put your code below! --
-- Ads list 15.20 (2026-12): a batch uploaded before the feature never
-- recorded the rows it updated, so its rows_updated is "not recorded" (NULL),
-- not the 0 that 0106's default wrote. Keyed on a FIXED cutoff, never on
-- "= 0": a batch saved after the feature keeps its real 0. The cutoff sits
-- after the last upload before 0106 ran on production (09:20 UTC) and before
-- any upload since.
UPDATE "upload_batches" SET "rows_updated" = NULL WHERE "uploaded_at" < '2026-12-22T09:30:00Z';
