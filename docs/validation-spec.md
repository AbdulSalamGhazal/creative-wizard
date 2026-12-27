# Urjwan Creative Management System — Validation Specification

**Version:** 1.3
**Owner:** Salam — Urjwan
**Related document:** `urjwan-ccms-prd.md`
**Status:** Live — updated 2026-07 to document production behavior (upsert mode,
XLSX ingestion, the campaign registry / E060 / E061 / E062, and the encoding decision).
v1.2 blesses the implemented **trim-then-exact** creative-name matching and the
**blank-numeric-cell → 0** rule as the intended contract (see §4 / §5.1); the
prior "known divergence" is now a settled decision, not a bug.
v1.3 (2026-10) adds **landing-page codes**: an ad name may end in ` @code`
naming a registered landing page (§4.2, E022 / E023), the landing page joins
the record identity (§3.4 / §3.5), and a code that changed on a live ad is
refused (E052).
Per-platform header mappings are DB-driven (`/uploads?tab=mapping`, the Upload ads page's CSV mapping tab), so
§9's static tables are historical.

---

## 1. Purpose & Scope

This document defines exactly what makes an uploaded CSV file "valid." It covers every check the system performs, every error it can produce, and the wording of every message the user can see.

The validation layer is the seam between messy real-world platform exports and the system's clean internal data model. It is the most user-facing module in the system — if it is sharp, clear, and forgiving in the right ways, the whole product feels solid; if not, the team will resent every upload.

This spec is the contract between the product (what the team expects when they upload) and the implementation (what Claude Code will build).

---

## 2. General Principles

The validation layer obeys these rules without exception:

1. **All-or-nothing.** A single error rejects the entire file. No partial imports, no "import what you can."
2. **Collect all errors.** Validation does not stop at the first row-level error. Every problem in the file is surfaced in one report.
3. **Deterministic.** The same input file produces the same result every time.
4. **Idempotent.** A record is uniquely keyed by `(creative, platform, ad set, date, landing page)`, where the ad set is resolved through the `campaigns` **registry** (one row per ad set, stored as a `campaign_id` FK — see §4.1) and the landing page through the landing-page registry (NULL = the product's own page — see §4.2). The same creative can run in multiple ad sets, or to multiple landing pages, on the same day (distinct keys → allowed), but re-uploading the *same* ad set's day is rejected as a duplicate — no silent double-counting. (Upsert mode deliberately relaxes this — see §8.1.)
5. **Read-only until success.** Nothing is written to the database until validation passes end-to-end and the user confirms import.
6. **Never modifies the input.** The original CSV file is preserved as uploaded; transformations happen on parsed in-memory data.

Some checks produce **warnings** (e.g. encoding fallback, unknown columns ignored). Warnings do not block import — they appear in the post-import summary or alongside other findings.

---

## 3. Validation Pipeline

Validation runs as a five-stage pipeline. The first two stages are **fail-fast** — if they fail, the file cannot be processed further. Stages 3–5 are **error-collecting** — all errors found across them are reported together.

| Stage | Name             | Behavior        | If failed                                              |
| ----- | ---------------- | --------------- | ------------------------------------------------------ |
| 1     | File integrity   | Fail-fast       | Return single error; cannot proceed.                   |
| 2     | Schema           | Fail-fast       | Return schema errors; cannot proceed to row checks.    |
| 3     | Row content      | Collect errors  | Continue collecting from stages 4 and 5; report at end. |
| 4     | Intra-file dupes | Collect errors  | Continue collecting from stage 5; report at end. |
| 5     | Database dupes   | Collect errors  | Report at end. |

### 3.1 Stage 1 — File integrity

- File size ≤ 4 MB (E001) — one limit on every upload surface, set by what the host accepts (Vercel refuses a request body over 4.5 MB); 10 MB until 2026-10-23, when files over 1 MB were in fact failing (D5)
- File parses as CSV (E002)
- File is not empty after stripping headers and blank rows (E003)
- File encoding must be UTF-8 (E004). *(v1.1 decision: the Windows-1256
  fallback originally planned here was never implemented and is formally
  dropped; the W001 code stays reserved but unused. Exports from all four
  platforms are UTF-8 in practice.)*
- **XLSX ingestion:** `.xlsx` / `.xlsm` / `.xls` files are accepted alongside
  `.csv`, routed by extension **or** by the `PK\x03\x04` magic bytes (a
  workbook renamed `.txt` still reads). The FIRST worksheet is converted
  in-memory to rows of strings and then flows through the identical pipeline —
  every rule below applies unchanged. Conversion rules (`csv/parse.ts`, the one
  layer): date cells → ISO `YYYY-MM-DD` in UTC (both the 1900 and 1904
  workbook date systems, since SheetJS resolves the epoch before we see a
  `Date`); numbers → plain decimal strings, never exponent form; formulas →
  their cached value; booleans → `TRUE`/`FALSE`; empty cells → `""`. A workbook
  with several sheets still reads the first one, and says so (W003).
- A file that is neither (a PDF, an image, an `.xls` renamed) is rejected as
  E002 "This doesn't look like a CSV or Excel file", not as an encoding problem
  — a NUL byte in the first 4 KB is the test. A workbook that cannot be opened
  is E002 with the reason split out: password-protected gets its own sentence,
  everything else reads as corrupt or partly downloaded.

### 3.2 Stage 2 — Schema

- All required headers for the selected platform are present (E010).
- Headers are matched **case-insensitively** and after trimming whitespace. Platform exports are inconsistent here, but headers come from the platform — not from a user — so leniency is safe.
- Unknown extra columns are allowed and ignored (warning W002).
- Duplicate header columns are rejected (E012) — ambiguity is not tolerated.

### 3.3 Stage 3 — Row content

For each row, the following are checked **independently** (one row can produce multiple errors):

- All required fields present (E042)
- Numeric fields parse and are non-negative (E040, E041)
- Date field parses and is not in the future (E030, E031)
- Creative-name field is non-empty (E021)
- A ` @code` suffix on the creative-name field is well-formed (E022) — §4.2
- Creative-name field (the part before any ` @code`) matches a registered name
  in the library (E020)
- The ` @code` names a **registered landing page** for this account (E023) —
  like campaigns, a landing page must exist before an upload references it
- That landing page sells the **creative's product** (E024) — every page is
  registered under one product (2026-10-29); a page that still has none
  (registered earlier, not settled by the backfill) is not checked
- Campaign + ad set resolve to a **registered ad set** for this account —
  TWO levels, both registered by hand (2026-11, §4.1). The row says which
  one is missing: the **campaign** is not registered (E061), or the campaign
  is and only this **ad set** under it is not (E062). Like creatives, both
  must exist before an upload can reference them, otherwise a rename at the
  source would silently spawn a new one
- The ad set's stored name must not already belong to a **different
  platform** (E060) — registered there, or carrying records there (the
  registry is checked as well as the stored records, 2026-11-24, so a name
  registered elsewhere that has never run is refused too) — one stored name =
  one platform; allowing the same name
  on two platforms would silently merge them (Instagram/Facebook stay
  distinct via the name tag, §4.1)

### 3.4 Stage 4 — Intra-file duplicates

Rows are keyed by `(creative_name, campaign_name, date, landing_code)` (platform is constant per file; no code = the product's own page). Two rows that share a key are a duplicate within the file → **E050** (reported once, listing the row numbers). Different ad sets — or different landing pages — are distinct keys, so a creative running in several ad sets, or to several landing pages in one ad set, on the same day is allowed.

### 3.5 Stage 5 — Database duplicates

Every distinct `(creative_name, platform, campaign_name, date)` in the file is looked up in **ONE query for the whole file** (IN-lists per column, keyed precisely in the pipeline; upsert mode reuses the same rows for its insert/update partition), returning the landing page of every record already stored for it:

- If a record already exists with the **same landing page** → **E051** (blocking), naming the existing batch so the user can roll it back and re-import. Upsert mode skips this (§8.1).
- If the day is stored under a **different landing page that the file does not also carry** for that day → **E052** (blocking, in BOTH modes). "Carries" counts every row of the file whose identity resolves — even one failing another check — so a broken main-page row never makes its `@code` sibling look like a rename. Platforms export a live ad's *current* name for every past day, so an ad renamed from `X` to `X @lp2` would otherwise re-import its old days as new rows and count them twice. A file that carries both pages for the day is an A/B test, not a rename, and passes.
- The database enforces the identity with the unique constraint `perf_identity_uq` on `(creative_id, platform, campaign_id, date, landing_page_id)` **NULLS NOT DISTINCT** (two main-page rows are still a duplicate) — the campaign name and landing code from the file are resolved to their registry rows' ids at commit time.

---

## 4. Creative-Name Matching Rules

Matching is **trim-then-exact** (2026-07 decision):

- **Whitespace is trimmed** off every cell — including the creative name — before matching. `URJ_VID_001 ` (trailing space) and `URJ_VID_001` match.
- After the trim, the match is **byte-exact**: **case-sensitive** (`URJ_VID_001` and `urj_vid_001` are different names) and with **no Unicode normalization** on either side — the stored library name and the CSV cell must be byte-identical once trimmed.
- A name that doesn't match a registered creative → **E020** (not registered). An empty creative-name cell → **E021**.
- No fuzzy matching, no "did you mean" suggestions.

The trim-then-exact rule is intentional: trailing/leading whitespace in a platform export is a formatting artifact, not a naming choice, so forgiving it removes a whole class of false mismatches — while case- and character-exactness still push the team to maintain naming discipline at the source. This is the settled contract; do **not** re-tighten it to strict-with-NFC.

> A "did you mean" hint based on Levenshtein distance is a nice-to-have for a later version, after the team has lived with the exact-match version for a while.

### 4.1 Campaign identity & the registry

**Two levels (2026-11).** A CAMPAIGN (`parent_campaigns`: a name on one ad
network — Meta = Instagram + Facebook, TikTok, Snapchat, Google) holds AD SETS
(`campaigns` rows — the object this spec used to call "the campaign"). Both
are registered by hand: the campaign with its first ad sets in "Add
campaign", later ad sets with "Add ad set" on the campaign's page.

An ad set's stored name is built ONLY through `buildCampaignName()`
(`lib/campaign.ts`): `Campaign ➤ Adset`, with a short platform tag appended
for the two Meta channels — `(IG)` for Instagram, `(FB)` for Facebook — so the
same Meta ad set split across the two stays distinct. That stored name is the
upload-matching key and is unique per brand. An uploaded row's campaign and ad
set cells are built into it and matched against the registry; when it is not
registered, the campaign it belongs to is read back off the BUILT name
(`parentOfBuiltName`: the network of the file's platform + the part before the
first ` ➤ `) — never off the raw cell — and the row is E061 when that campaign
is not registered, E062 when it is and only the ad set is missing. A stored
name already on another platform → E060. The perf row stores the ad set's
`campaign_id` (uuid FK), so renaming an ad set — or a campaign, which rebuilds
its ad sets' names in one transaction — never touches historical rows.


### 4.2 Landing-page codes (v1.3)

An ad that sends traffic somewhere other than the product's own page carries
the code of a registered landing page at the end of its name:
`<creative name> @<code>` — exactly one space, `@`, then letters, digits, `-`
or `_` (≤ 64). The rules live in `lib/landing-code.ts`:

- The cell is trimmed (§4), then split at the FIRST ` @`. The creative is
  matched on the part before it, trim-then-exact as always (E020); the code is
  matched against the account's landing pages **exactly, case-sensitively**
  (E023).
- Anything after the marker that is not one valid code is **E022**: `X @`,
  `X @ lp2`, `X @a @b`, and `X  @lp2` (two spaces). `X@lp2` has no marker and
  is read as a plain name (so E020 if unregistered — no "did you mean").
- A registered page belongs to ONE product. The creative before the marker
  must be that product's, or the row is **E024** — sending another product's
  ad to the page is a naming mistake, and importing it would file the row in
  the wrong product's comparison on Landing pages. A page with no product yet
  (pre-2026-10-29, unsettled by the backfill) skips the check.
- No marker = the product's own page; the record stores `landing_page_id`
  NULL.
- Creative names may not contain ` @` (create, rename, bulk import), so a
  registered name can always be matched.
- Codes are registered on the Library's **Landing pages** tab (anyone who can
  upload sees the list read-only). A code is
  unique per account (a case-only variant is refused too); once a record uses
  it, the code is locked and the page can't be deleted.

---

## 5. Field Validation Rules

### 5.1 Numeric fields

Applies to: `spend`, `impressions`, `clicks`, `conversions`, `conversion_value`, `video_views_3s`, `video_views_15s`.

- Must parse as a number.
- Comma thousand separators are accepted: `"1,234.56"` parses as `1234.56`.
- Currency symbols and trailing unit strings are stripped: `"$1,234"`, `"1234 USD"` parse to `1234`.
- Decimal point only as the decimal separator (no European comma-as-decimal in v1; flagged as future work if any platform exports that way). A cell that would need a guess is **E040, never read**: a comma that isn't a thousands separator (`12,50`, `1.234,56`) or a magnitude suffix (`5K`, `1.2M`) — until 2026-10-31 these read as 1250, 1.23456 and 5.
- **Negative values are rejected** (E041). Refunds, adjustments, and credits are out of scope for v1.
- Empty values and the empty markers `"-"`, `"—"`, `"N/A"`, `"null"` (case-insensitive, trimmed) are treated as `0` in **every** numeric column — optional *and* required. A day with no conversions is a real, valid row, so a blank numeric cell never fails a row. A **required** numeric field is only enforced at the header stage: if its COLUMN is absent from the mapping the file is rejected with **E010** (`Required column missing`, §3.2) — never per-cell E042.
- `impressions` and `clicks` are stored as integers; decimal values are accepted and rounded to the nearest whole number with W004 (some platforms export `1234.0`, which changes nothing and says nothing) — the same rule as every count column, see §6.

### 5.2 Date field

- Must parse to a valid calendar date.
- ISO 8601 (`YYYY-MM-DD`) is canonical; per-platform accepted formats are documented in §9.
- A file has ONE day/month order. `05/03/2026` alone is ambiguous and reads day-first (the adapters list `DD/MM/YYYY` first); but when any date in the file only reads month-first (`05/28/2026`) and none only reads day-first, the whole file is read month-first. (Resolved per row, a US-locale export silently read its 1st–12th as day-first and its 13th–31st as month-first.)
- Dates more than 24 hours in the future are rejected (E031).
- No lower bound — historical backfill is explicitly supported per the PRD.

### 5.3 Creative-name field

- Required, non-empty (an empty cell → E021).
- **Trimmed**, then split at an optional ` @code` landing-page suffix (§4.2), then the part before it is matched against the library **byte-exactly** — case-sensitive, no case folding, no Unicode normalization. See §4.

---

## 6. Edge Cases & File Quirks

| Situation                                                 | Behavior                                                                                |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Fully empty rows                                          | Silently skipped.                                                                       |
| Totals / subtotals row at the bottom (Meta exports these) | Detected and skipped if the row lacks a date or creative name. Documented per platform. |
| BOM character at the start of the file                    | Stripped silently.                                                                      |
| Semicolon delimiter instead of comma                      | Detected automatically: if the header row contains no commas, semicolon is used.        |
| Trailing empty columns                                    | Ignored.                                                                                |
| Quote-wrapped fields containing commas                    | Handled per RFC 4180.                                                                   |
| Mixed line endings (CRLF / LF)                            | Normalized at parse time.                                                               |
| A workbook with several sheets                            | First sheet only, with a W003 warning naming it (S061 on the store side).               |
| A number Excel shows as `1E+21`                           | Written as plain digits — the validators parse strings, and exponent form reads as 0.    |
| A password-protected workbook                             | E002, with the password instruction rather than "could not be parsed".                   |
| An ad account billed in Saudi riyals                       | An optional **Currency** column (headers `Currency` / `Currency code`, or mapped in Configuration → CSV mapping). Blank or absent = USD. `SAR` (any case) converts every MONEY field — spend, conversion value, both budgets — to USD at the brand's ONE USD→SAR rate (set on Configuration → Brands, read by the validate route through `db/queries/fx.ts`; 3.77 by default; 2026-12-05 — it was a fixed constant before), at normalization, kept to 4 decimals, so the preview, the totals and the stored rows agree; W005 says how many rows. Any other code is E075. Counts are never converted; the raw payload keeps the SAR cells; the commit's audit records the rate (`meta.currency`). *(2026-12, user decision.)* |
| Fractional conversions (Google data-driven attribution)    | Rounded to the NEAREST whole number at normalization, with a W004 warning per field. Google's DDA splits one conversion across touchpoints, so a day reads `11.5`; the count columns are `integer`, and an unrounded value made Postgres reject the WHOLE commit (22P02 `invalid input syntax for type integer`) — a 400-row file imported nothing. Money columns are `numeric(14,4)` and keep every decimal. |

---

## 7. Error Taxonomy

Every error carries a stable code, a severity, a template, and an example. Codes are stable across releases so the team builds muscle memory.

**Severity:**
- `FATAL` — pipeline cannot continue; only this error is reported.
- `ERROR` — collected and reported alongside other errors at the end.
- `WARNING` — non-blocking; shown in the post-import summary.

| Code  | Severity | Template                                                                                                  | Example                                                                                                       |
| ----- | -------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| E001  | FATAL    | File exceeds the 4 MB upload limit.                                                                       | —                                                                                                             |
| E002  | FATAL    | The file could not be parsed as CSV.                                                                      | —                                                                                                             |
| E003  | FATAL    | The file contains no data rows.                                                                           | —                                                                                                             |
| E004  | FATAL    | The file encoding is not supported. Save as UTF-8 and re-upload.                                          | —                                                                                                             |
| E010  | FATAL    | Required column missing: `{column}`.                                                                      | "Required column missing: `Amount spent (USD)`."                                                              |
| E012  | FATAL    | Duplicate header column: `{column}`.                                                                      | "Duplicate header column: `Impressions`."                                                                     |
| E020  | ERROR    | Row {n}: creative `'{name}'` is not registered in the library.                                            | "Row 47: creative `'URJ_VID_023'` is not registered in the library."                                          |
| E021  | ERROR    | Row {n}: creative name is empty.                                                                          | —                                                                                                             |
| E022  | ERROR    | Row {n}: `'{cell}'` has a malformed landing page code. Use `Name @code` — one space, then @ and letters, digits, - or _. | "Row 12: `'Promo_01 @ lp2'` has a malformed landing page code. …" |
| E023  | ERROR    | Row {n}: landing page `'@{code}'` is not registered. Add it in Library → Landing pages first.              | "Row 12: landing page `'@lp2'` is not registered. Add it in Library → Landing pages first." |
| E024  | ERROR    | Row {n}: landing page `'@{code}'` belongs to a different product than creative `'{name}'`. Use one of that product's landing pages, or fix the ad name. | "Row 12: landing page `'@lp2'` belongs to a different product than creative `'URJ_VID_002'`. …" |
| E030  | ERROR    | Row {n}: invalid date `'{value}'`.                                                                        | "Row 12: invalid date `'31/13/2026'`."                                                                        |
| E031  | ERROR    | Row {n}: date `'{value}'` is in the future.                                                               | "Row 12: date `'2027-01-01'` is in the future."                                                               |
| E040  | ERROR    | Row {n}: `'{field}'` is not a valid number (`'{value}'`).                                                 | "Row 88: `'Spend'` is not a valid number (`'twelve'`)."                                                       |
| E041  | ERROR    | Row {n}: `'{field}'` must be non-negative (got `{value}`).                                                | "Row 88: `'Spend'` must be non-negative (got `-12.45`)."                                                      |
| E042  | ERROR    | Row {n}: required field `'{field}'` is missing. *(Identity fields only — `date`, `campaign_name`, `adset_name`. A blank numeric cell is `0`, never E042; a missing required column is E010.)* | "Row 88: required field `'campaign_name'` is missing." |
| E050  | ERROR    | Rows {rows}: duplicate within file — same creative `'{name}'`, ad set `'{ad set}'`, platform `{platform}`, date `{date}`. | — |
| E051  | ERROR    | Row(s) {rows}: `'{name}'` / ad set `'{ad set}'` on `{platform}` for `{date}` was already imported (batch {id}). Roll back that batch to re-import. | — |
| E052  | ERROR    | Row(s) {rows}: `'{name}'` / ad set `'{ad set}'` on `{platform}` for `{date}` was already imported under a different landing page (`'{stored}'`, batch {id}). The ad was renamed on the platform after that day was imported — upload only the days after the rename. | — |
| E060  | ERROR    | Ad set “{name}” already exists on {platforms}, but this file is for {platform}. An ad set name must belong to a single platform — … Rename this ad set for {platform} and upload again. | "Ad set “Summer ➤ Broad” already exists on TikTok, but this file is for Snapchat. …" |
| E061  | ERROR    | Row {n}: {network} campaign `'{campaign}'` is not registered. Create it on the Campaigns page first. *(The CAMPAIGN is missing on the file's ad network — named, because another network may have a campaign of that name. The report links to the Add campaign dialog.)* | "Row 12: Meta campaign `'Summer'` is not registered. Create it on the Campaigns page first." |
| E062  | ERROR    | Row {n}: ad set `'{ad set}'` is not registered in campaign `'{campaign}'`. Add it on that campaign's page first. *(2026-11 — the campaign IS registered; the report links to that campaign with "Add ad set" open on the name.)* | "Row 12: ad set `'Broad'` is not registered in campaign `'Summer'`. Add it on that campaign's page first." |
| E070  | ERROR    | Campaign `'{campaign}'` has no budget setup ({n} rows). Set its budget on the campaign's page, then upload again. *(2026-12 — one per campaign; the report links to the campaign with the setup dialog open, or to the Campaigns list's "Budget: Setup needed" filter for several.)* | "Campaign `'Summer'` has no budget setup (12 rows). Set its budget on the campaign's page, then upload again." |
| E071  | ERROR    | `'{owner}'` shows two different budgets in this file: {amounts}. One budget belongs to it on one day — fix the export. *(The owner is the campaign under a campaign budget, else the ad set — Meta's IG and FB rows of one ad set together.)* | "`'Summer ➤ Broad'` shows two different budgets in this file: $100 (rows 2, 3), $150 (row 9). …" |
| E072  | ERROR    | The file has no {campaign budget \| ad set budget} column, which campaign(s) {names} need(s). Add it to the export, or map its header in Configuration → CSV mapping. | "The file has no ad set budget column, which campaign `'Summer'` needs. …" |
| E073  | ERROR    | Row {n}: {field} is blank for ad set `'{name}'`, which spent. Every running {campaign \| ad set} needs its budget in the file. *(A row with no spend may leave it blank.)* | "Row 14: ad set budget is blank for ad set `'Summer ➤ Broad (IG)'`, which spent. …" |
| E074  | ERROR    | Row {n}: {field} `'{value}'` is not a valid amount. — or, when the ad-set column says "Using campaign budget": campaign `'{campaign}'` runs on a campaign budget, but it's set up with a budget per ad set. Change its budget setup to Campaign. | "Row 3: ad set budget `'abc'` is not a valid amount." |
| E075  | ERROR    | Row {n}: currency `'{value}'` isn't supported — use USD or SAR. *(2026-12 — the optional Currency column; blank = USD. Refused, never guessed.)* | "Row 3: currency `'AED'` isn't supported — use USD or SAR." |
| W001  | WARNING  | *(reserved — the Windows-1256 fallback was never implemented; see §3.1)*                                  | —                                                                                                             |
| W002  | WARNING  | Unknown column ignored: `{column}`.                                                                       | "Unknown column ignored: `Custom note`."                                                                      |
| W004  | WARNING  | {n} fractional values in `'{field}'` were rounded to the nearest whole number — {Label} is stored as a whole count.                                        | "2 fractional values in `'conversions'` were rounded to the nearest whole number — Conversions is stored as a whole count. Google's data-driven attribution reports conversions fractionally." |
| W005  | WARNING  | {n} rows were converted from SAR to USD at {rate} — spend, conversion value and budgets are stored in USD. *(2026-12, csv/currency.ts — one line per file; an all-USD file says nothing.)* | "240 rows were converted from SAR to USD at 3.77 — spend, conversion value and budgets are stored in USD." |
| W003  | WARNING  | This workbook has {n} sheets — only the first one ("{sheet}") was read.                                    | "This workbook has 3 sheets — only the first one (“Summary”) was read."                                        |

The error report rendered to the user is GROUPED BY PROBLEM (2026-11, R-012): one line per (severity, code, value) — "Creative … is not registered · 38 rows (3, 7, 12 … +35)" — with each row's own message behind a disclosure, the code shown muted, and every entry exportable as CSV ("Download errors"). Distinct problems are few even when rows are many, so a file with hundreds of errors stays reviewable without list virtualization. The ads and Store order uploads share the one report (`components/upload/validation-report.tsx`, grouping in `lib/validation-report.ts`); the ads report links each unregistered creative / campaign / landing page to the page that registers it.

---

## 8. Re-upload & Rollback Behavior

- An admin can roll back any upload batch within 24 hours of its creation.
- Rollback deletes all `performance_records` rows attached to that batch.
- Re-uploading a file that overlaps existing data is **rejected** row-by-row
  with E051 (strict mode). To replace a batch uploaded by mistake, roll the
  batch back first and re-import — or use **upsert mode** (§8.1) when the goal
  is updating existing days in place.
- Rollback is logged on the `upload_batches` row with the reverting user and timestamp.
- Beyond 24 hours, batches cannot be rolled back via the UI — an admin must operate on the database directly. This trade-off favors data safety over convenience.

### 8.1 Upsert mode (v1.1)

The New-upload form has an **upsert** toggle, built for TikTok-style rolling
attribution backfill (re-upload the same window daily; old days gain their
late-attributed conversions, the newest day is inserted):

- Runs the **same full validation pipeline**, but **skips the E051 check**
  (the landing-page rename guard, E052, still applies).
- Validated rows are partitioned against the unique identity
  `(creative, platform, ad set, date, landing page)`: **new** rows are inserted under a
  fresh batch; **existing** rows are UPDATEd in place (full row,
  last-value-wins on every metric column; identity, batch ownership and
  exclusion flags untouched).
- Because it reuses the import validation, the file must carry **all mapped
  columns** (a full export) — partial files don't validate.
- In-place updates are **not rollback-able**: batch rollback only removes the
  rows the batch inserted. Every commit opens a batch (2026-12, Ads list
  15.20) carrying `rows_imported` and `rows_updated`, so an update-only file
  still leaves a history line ("120 updated"); with no rows of its own it is
  refused a rollback, in the UI and by the action.
- Audit: `upload.commit` with `{rowsImported, rowsUpdated, upsert: true}`.

---

## 9. Per-Platform Schemas

> **Pending real CSV samples.** Each section below will be populated from an actual export.

### 9.1 Meta (Facebook / Instagram Ads)

| Internal field    | Meta column header (TBD) | Type   | Required |
| ----------------- | ------------------------ | ------ | -------- |
| creative_name     | TBD                      | string | Yes      |
| date              | TBD                      | date   | Yes      |
| spend             | TBD                      | number | Yes      |
| impressions       | TBD                      | number | Yes      |
| clicks            | TBD                      | number | Yes      |
| conversions       | TBD                      | number | No       |
| conversion_value  | TBD                      | number | No       |
| video_views_3s    | TBD                      | number | No       |
| video_views_15s   | TBD                      | number | No       |

**Quirks to document:** subtotal row at the bottom, currency suffix in column names, accepted date formats, breakdown columns.

### 9.2 TikTok Ads

Same template as 9.1 — pending sample.

### 9.3 Snapchat Ads

Same template as 9.1 — pending sample.

### 9.4 Google / YouTube Ads

Same template as 9.1 — pending sample.

---

## 10. Performance Budget

- Files up to 4 MB / ~20,000 rows complete the full pipeline (stages 1–5) in **under 10 seconds**.
- The error report UI renders even for files with thousands of errors: it groups them by problem (see §7), so the list holds distinct problems, not rows.
- Database duplicate-checking (stage 5) uses a single indexed query per file, not per row.

---

## 11. What This Spec Does Not Cover

- Authentication and authorization checks (covered in tech spec).
- The visual design of the upload modal and error report (covered later in design artifacts).
- The exact wording of post-import success summaries (a UX detail finalized during build).
- Historical migration tooling (a separate spec if it becomes needed).
