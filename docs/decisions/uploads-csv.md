# The upload pipeline (CSV/XLSX)

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- **Every record keeps its original row in `raw_payload`**, unread by the app
  — the PRD's "query platform fields later", and the only copy of the row.
  Kept on purpose (audit, 2026-12-06, user decision) though nothing reads it.
- **Budgets ride the ads upload (2026-12).** Two optional money fields,
  `campaign_budget` and `adset_budget` (Google: campaign only), become
  REQUIRED per campaign by its budget setup; a campaign without one blocks
  the file (E070), and E071–E074 cover the cells. Only the file's LAST date
  is recorded, in the commit's transaction; the confirm step lists the
  changes. The rules and owners are in `docs/decisions/campaigns.md`
  ("BUDGETS"); the reader is `csv/budgets.ts`, run inside stage 4.

- **An unregistered row says WHICH level is missing (2026-11).** Campaigns
  and ad sets are two levels, both registered by hand
  (`docs/decisions/campaigns.md`). The validate route hands the pipeline the
  registered ad-set names AND the registered campaigns (`registeredParents`,
  keyed `parentKey(network, name)`); a built name that isn't registered is
  **E061** when its campaign is missing (the message names the campaign
  alone; the report links to the Add campaign dialog) and **E062** when the campaign
  exists and only the ad set doesn't — the error carries `campaign:
  { network, name, adSet }`, and the report links to that campaign's page
  with "Add ad set" open on the name (`?addAdSet=`). The campaign is read off
  the BUILT name (`parentOfBuiltName`), never the raw cell. Stage order, the
  dedup key and the commit are unchanged.
- **The confirm step carries the cross-check figures** (R-082, 2026-11): the
  pre-commit summary shows Spend, Conversions, Revenue and Ad sets beside
  Rows / Creatives / Date range, summed from the validated rows by
  `csv/upload-totals.ts` (post-W004 rounding, so they equal what commits; an
  unreported field is a dash, not 0) — a wrong export is caught before it
  lands, not on the Dashboard after.
- **A row number is the row's place in the FILE** (W1-13, 2026-10-23):
  `csv/parse.ts` numbers every line or sheet row first and drops blank ones
  after, so an error below a blank line cites the right row. XLSX date cells
  are read as Excel stores them — a serial in a date-format cell — and
  converted with `SSF.parse_date_code`, never through a JS Date, so the day
  is the same in any server timezone (a UTC+3 process read them a day
  early); the 1904 flag is honoured.
- The upload routes answer **401 signed out, 403 signed in without the
  permission** (`lib/route-auth.ts`). A rollback CLAIMS its batch inside the
  transaction (`… WHERE status = 'active' RETURNING`), so two concurrent
  rollbacks can't both succeed.
- The pipeline is 5 stages, in order; stages 1–2 fail fast, 3–5 collect; and
  **all-or-nothing** — nothing is written unless the whole file is clean.
- Matching is **trim-then-exact** (case-sensitive, no NFC); blank/`-`/`N/A`
  numeric cells read as **0**; E042 is for blank IDENTITY fields only, and a
  missing required column is E010. This is a decision, not a bug.
- **The commit re-checks E024 under its lock (2026-10-31).** A page's product
  may change while no records use it, so the product checked at validate time
  is re-read with the codes (`FOR KEY SHARE`) inside the commit's transaction;
  a row whose creative no longer sells its page's product is a 422 "Validate
  the file again", never a Product A creative filed under a Product B page.
- **A number is read or refused, never guessed (2026-10-31).** `parseNumber`
  (`csv/numeric.ts`, shared by the ads pipeline and the Budget plan sheet)
  takes a comma only as a thousands separator and refuses a magnitude
  suffix: `12,50`, `1.234,56` and `5K` are E040 (they read as 1250, 1.23456
  and 5). The Store parser has held the same line since D6.
- **A file has ONE day/month order (2026-10-31).** An ambiguous `05/03/2026`
  reads day-first (the adapter's order), but a file in which some date only
  reads month-first (`05/28/2026`) and none only day-first is read month-first
  on EVERY row (`fileDateFormats` in `csv/pipeline.ts`). Never resolve the
  order per row: a US-locale export then mixed both readings in one file.
- **CSV or XLSX through ONE conversion layer** — nothing downstream may branch
  on the format. SheetJS is the reader; never add a second one.
- **ONE upload limit: 4 MB, on every surface (D5, 2026-10-23)** —
  `MAX_FILE_BYTES` / `FILE_TOO_LARGE_MESSAGE` in `csv/limits.ts` (dependency-
  free, re-exported by `csv/parse.ts`; the browser reads it without pulling
  SheetJS into three pages — W2-6), shown up front by the shared Dropzone —
  which ALL FOUR surfaces use (the Budget plan sheet moved onto it 2026-11-01)
  and which accepts `.csv`, `.xlsx`, `.xlsm`, `.xls` (it refused `.xlsm` before
  the parser ever saw one). It is what the host accepts: Vercel refuses a
  function body over 4.5 MB, and the server-action surfaces get 4.5 MB
  through `serverActions.bodySizeLimit` (Next's default is 1 MB — files over
  it failed while every screen promised 10 MB, and the Store panel hung).
  Raise it only by uploading to file storage first, never by editing the
  number.
- **An ad name may end in ` @code`** — one space, `@`, the code of a landing
  page registered on Landing pages → All pages (the Library's Landing pages tab until 2026-12). `lib/landing-code.ts`
  splits the trimmed cell at the FIRST ` @`; the creative matches on the part
  before it (trim-then-exact, unchanged), the code matches the registry
  exactly and case-sensitively. Malformed → E022, unregistered → E023. No
  marker = the product's own page (`landing_page_id` NULL).
- **The landing page is part of the record identity** (`perf_identity_uq`,
  NULLS NOT DISTINCT): E050, E051 and the upsert partition all key on it, so
  one creative may run to two pages in one ad set on one day.
- **A landing code can't change on a live ad (E052, both modes).** Platforms
  export a live ad's CURRENT name for every past day; a day already stored
  under a different landing page that the file does not also carry is a
  rename, and importing it would count the day twice. "Carries" counts every
  row whose identity resolves, even one failing another check. The way out
  the message gives is the one an uploader can take: upload only the days
  after the rename.
- **Stage 5 is ONE query per file** (`findExisting(days, platform)`, IN-lists
  per column, keyed in the pipeline). Upsert reuses those rows for its
  partition — never a per-day lookup (≈9,000 sequential queries for 300 ads
  × 30 days).
- COUNT metrics round to the nearest whole number at NORMALIZATION and say so
  (W004); which fields are counts is declared once in `FIELD_META.kind`.
- Adding an internal field means all five places; the mapping UI DERIVES from
  `FIELD_LIST`/`FIELD_META` — never re-list fields in a component.
- Upsert reuses the import validation (so the file must carry all mapped
  columns) and its UPDATES are not rollback-able.
- **Every saved file leaves a line in the history (Ads list 15.20, 2026-12,
  user decision)** — the commit ALWAYS opens a batch, carrying
  `rows_imported` and `rows_updated`; the Rows cell reads "120 updated",
  "80 new · 40 updated" or a plain "80". An update-only batch has no rows of
  its own, so its Roll back is off and says why (`RollbackRefused`) and
  `rollbackBatch` refuses it too (`updateOnly`, lib/upload-batches); the
  budgets that file recorded stay with it.
- **All-or-nothing holds in upsert too (W1-8, 2026-10-23):** the commit
  updates EVERY record matched at validate time or rolls back — a matched
  record removed in between (rollback, cleanup) is a 409 "Some records
  changed since validation. Validate the file again.", never a 200 that
  silently dropped the row.
- `performance_records` has exactly five sanctioned exit paths (the fifth,
  2026-12-25: deleting a whole brand, `deleteBrand`); no other code deletes
  from it.
- **A cleanup deletes EXACTLY what was previewed, or nothing (W1-7,
  2026-10-23).** The client sends the filters it PREVIEWED (a response for
  older filters is dropped) with the count it showed (`expectedRows`,
  required); the server refuses when its own count differs and deletes
  inside a transaction that rolls back unless it removed that many rows
  (`lib/cleanup-guard.ts`). After a delete the range resets to the picker's
  default, never null ("Last 7 days" on the pill, all time on the server).
  The store order-cleanup tool follows the same rule.
- **The cleanup tool picks at BOTH levels (2026-11-24).** "Ad sets" matches
  by stored name (`CleanupMatch.campaigns`, the key that predates the split);
  "Campaigns" matches a whole campaign by id (`parentCampaignIds`) — every ad
  set under it at the time of the preview, resolved to ad-set ids scoped to
  the active brand BEFORE the delete's transaction. The pickers AND together
  like every filter there, so a campaign plus one of its ad sets is that ad
  set. Both are recorded in the audit event's `filters`.
- **An upload may be in SAR; everything stored is USD (2026-12).** The
  optional `currency` field (blank/absent = USD) is read per row by ONE
  helper, `csv/currency.ts`: `SAR` converts every `kind: "money"` field
  (spend, conversion value, both budgets) at the BRAND's one USD→SAR rate
  (Admin → Brands; the validate route reads it through
  `db/queries/fx.ts` and hands it to the pipeline as `sarPerUsd`)
  during normalization — never at insert — so the confirm screen, the
  totals and the stored rows state the same USD figure. Any other code is
  E075 (refused, never guessed); the conversion is never silent (W005, one
  line). Counts are never converted; the raw payload keeps the original
  cells; the commit's audit names the rate (`meta.currency`), so a past
  upload keeps the rate it used. The rate is the brand's one setting (user
  decision 2026-12-05, which replaced the fixed constant). Not the Store module: its SAR is module-local and
  unconverted.

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Forgiving CSV matching is intentional

<!-- was CLAUDE.md L469–477 -->

- **Forgiving CSV matching is INTENTIONAL as of 2026-07 (validation-spec v1.2).**
  The pipeline trims cells then matches creative names byte-exactly (case-
  sensitive, no NFC), and reads blank/`-`/`—`/`N/A`/`null` numeric cells as `0`
  in every numeric column (E042 is for blank identity fields — date/campaign_
  name/adset_name — only; a missing required column is E010). This was a
  deliberated product decision, NOT a bug — do **not** "fix" `csv/pipeline.ts`
  back to strict-with-NFC or make blank numeric cells raise E042. The spec was
  amended to match the code (not the reverse).


### The admin record-cleanup tool

<!-- was CLAUDE.md L507–512 -->

- The admin record-cleanup tool (`/uploads`, `app/actions/cleanup.ts`) is a
  sanctioned hard-delete exit path for `performance_records`, added at the
  user's request. It overrides the original "rollback is the only exit path"
  rule. Gated by the `upload.cleanup` permission. Guardrails: ≥1
  filter required, preview-then-confirm, audit-logged. Keep these whenever
  touching cleanup.

### Upload UPSERT mode

<!-- was CLAUDE.md L680–695 -->

- **Upload UPSERT mode** (the New-upload `upsert` toggle). The normal
  import (`runPipeline`) still defaults to strict insert: a row already in the
  DB → E051 reject (guards against re-uploading the wrong file). With the
  toggle ON, the validate route runs the SAME full validation but skips the
  E051 check, then partitions the validated rows against the table's unique
  identity `(creative, platform, campaign ➤ adset, date)` into **inserts**
  (new) and **updates** (existing, by record id). The commit inserts the new
  rows under one batch and UPDATEs the existing rows in place (full-row,
  last-value-wins; video columns null for non-video). Built for TikTok-style
  attribution backfill — re-upload the rolling window each day, existing days
  get their back-attributed conversions, the newest day is inserted. Because
  upsert reuses the import validation, the file must carry ALL mapped columns
  (a full export), not a partial one. Updates overwrite in place, so they're
  NOT rollback-able like an insert batch (the batch-rollback only undoes the
  inserted rows). Audit: `upload.commit` with meta `{rowsImported, rowsUpdated,
  upsert:true}`.

### CSV internal fields have one source of truth

<!-- was CLAUDE.md L819–833 -->

- **CSV internal fields have ONE source of truth — `csv/platforms/types.ts`.**
  Adding a metric the upload pipeline understands (e.g. `add_to_cart`,
  `add_payment`) means: (1) the schema column + migration, (2) `INTERNAL_FIELDS`
  + a `FIELD_META` entry (label + `required`) in `types.ts`, (3) each adapter's
  `headerMap` candidate, (4) `csv/pipeline.ts` parse + `ParsedRow`, (5) the
  commit route's `metricValues`. The mapping-admin UI (rows, add-header
  dropdown, platforms-readiness card) **derives** from `FIELD_LIST`/`FIELD_META`
  — do NOT re-list fields in those components. This was a real bug: those three
  UI components each kept their OWN hand-copied field list, so a new field
  landed in the pipeline but never showed in the CSV-mapping surface. Fixed
  by making them read `FIELD_LIST`; the `Record<InternalField, …>` types on
  `FIELD_META` and every adapter `headerMap` now make the compiler REJECT any
  field that isn't described everywhere (verified by injecting a probe field →
  5 adapter errors + 1 FIELD_META error). New optional metrics go in
  `FIELD_META` with `required: false` so existing uploads keep validating.

### Landing-page codes in ad names (2026-10)

- **The ask:** some ads send traffic to a landing page instead of the product's
  own page; the team marks them by ending the ad name with ` @code`. The
  upload must accept those names, attach the row to the registered creative,
  and keep the code. Decided with the user before building (reviewer pass):
  the code joins the record identity (an A/B test runs `Promo_01` and
  `Promo_01 @lp2` in one ad set on one day — without it, E050 rejected the
  whole file); a code changing on a live ad is refused (E052); the parse is
  strict (one space, `@`, letters/digits/`-`/`_`; anything else E022, case
  matters); creative names may not contain ` @`; all platforms; and — added
  by the user — a **landing-page registry** (name, code, link, optional short
  description) on the Library's Landing pages tab beside Products (since
  2026-12 the All pages tab of Landing pages), with
  uploads rejecting an unregistered code (E023, wording approved).
- **Why E052 needs the "file does not also carry it" clause:** checking only
  "stored under a different page" would refuse a legitimate upsert re-upload of
  an A/B day (both pages stored, both in the file). The rename signature is a
  stored page the file has NO row for that day.
- **Schema:** migration 0054 — `landing_pages` table, nullable
  `performance_records.landing_page_id` (no cascade), and the old unique index
  replaced by the `perf_identity_uq` constraint. A constraint, not an index,
  because only drizzle's `unique()` builder can say NULLS NOT DISTINCT
  (Postgres 15+). Once a record uses a landing page its code is locked and it
  can't be deleted (`app/actions/landing-page.ts`).
- **Visibility:** the upload summary card lists the codes in the file with
  their row counts (main-page rows aren't listed), and the creative's records
  table offers a `defaultHidden` "Landing page" column. **Trends → LPs
  (`/trends/landing-pages`, 2026-10-25; since 2026-12 the main-menu Landing
  pages, `/landing-pages`)** is the breakdown: one row per
  landing page over the resolved range, with the NULL bucket as its own row
  named **"Product page"** (the user's wording — an ad with no ` @code` goes
  to the product's own page; `PRODUCT_PAGE_LABEL` in `lib/landing-code.ts` is
  the one spelling). Decided with the user before building: the eight metrics
  visible (spend · impressions · clicks · CTR · conversions · CPA · revenue ·
  ROAS, the rest of the query's fields `defaultHidden`); TWO row modes, by
  page and by page × platform (a client view switch, both rollups sent with
  the page); google EXCLUDED like the other Trends children
  (`PLATFORMS_WITH_CREATIVES`); the range is URL → the user's saved range →
  the last 30 days; the table first, the chart under it — one line per page,
  per day: Spend, Conversions, ROAS, CTR, CvR, CPA, CPC (the ratios added at
  the user's ask after the first render; the daily query carries the
  component sums and the chart derives each DAY's ratio from that day's sums,
  a gap where the denominator is 0, never a zero); platform AND product filters through the
  standard `FilterStrip`. Queries in `db/queries/landing-page-performance.ts`
  (every ratio a `lib/metrics` fragment; `tests/db/landing-page-performance
  .test.ts` pins the per-page sums, the NULL bucket, Excluded, the google
  drop and brand scoping). Still no landing-page FILTER anywhere.
  **Ads list batch 8 (2026-12):** CPM and CvR lead the table's visible
  numbers (10.10) and the landing page's own page shows them beside its five
  tiles (11.9); the chart draws ONE product at a time (a product picker, the
  biggest spender first) — its own page dashed, each landing page solid — and
  a platform picker (All, or one platform the product ran on) keeps only that
  platform's records so pages are compared on the same platform; "All" adds
  the platforms' daily SUMS before any ratio (`landingPageDaily` carries the
  platform for this). Both picks are local to the tab. "Break down by" Day ·
  Week · Month opens a page row (`landingPageRowPeriods`; the `?open=` key is
  `lpRowKey` in `lib/landing-row-key.ts`, product · page · platform).
- **Every landing page sells ONE product (2026-10-29, user: "a big bug" —
  the first LPs page summed every product's no-code ads into one Product
  page row, which compared nothing with anything).** `landing_pages
  .product_id` (migration 0064), required by the registry on every save
  (the dialog's Product picker; the action re-validates the id against the
  brand) and locked with the code once records use the page. Decided with
  the user, each with the recommendation taken: (1) an upload whose creative
  belongs to another product than its `@code`'s page is REFUSED — **E024**,
  checked in Stage 3 beside E023 from two maps the validate route passes
  (`creativeProducts`, `landingPageProducts`), skipped for a page with no
  product yet; (2) pages registered before the rule are BACKFILLED
  (migration 0065, data-only: the product their records point to when that
  is one product), the rest stay NULL and read "Needs a product" in the
  registry (the next edit must pick one — a page with none may be given one
  even while in use) and group under "No product" on LPs; (3) Trends → LPs
  GROUPS by product — one `DataTable` row per product, open by default on
  its own page (first, the baseline) and its landing pages, the wrapper
  owning the sort like the Funnel platform table; a landing-page record
  counts under its PAGE's product, a no-code record under its creative's;
  the chart's lines are "Product · Page", coloured per product with the own
  page dashed; (4) a product with NO registered landing page is left off
  the page entirely — nothing to compare — and the Products filter is the
  product a row counts under, so a filtered group arrives whole.

### A landing page's own page (2026-11-12)

- **The ask:** "a landing page detail page, just like the creative" — its
  results, by platform, campaign and creative. Decided with the user before
  building: `/landing-pages/<code>` (the code is unique per brand and locked
  once records use it), reached from the page name on Library → Landing pages
  and from each registered page's row on Trends → LPs (carrying the range).
  The body is the creative page's (five tiles with deltas, the chart by
  platform, the Campaigns / Platforms table) plus a **Creatives** table (the
  campaign page's, under its own columns key), scoped by the new
  `KpiFilters.landingPageIds` (record-level, `perf_landing_page_idx`, so every
  shared aggregate takes it with no join). ALL platforms, google included, as
  on the creative page — Trends → LPs drops google only because it compares
  platforms. An **Edit** button reuses the registry's dialog for a holder of
  `catalog.landing_pages`; Comments and Activity follow the page
  (`landing_page` anchor — comments-notifications.md). No Compare link:
  Compare sides didn't take landing pages (until 2026-11-22, below). The MCP
  reads it through `get_landing_pages` with `code`.

### Landing pages in Compare (2026-11-22, user ask)

- Each Compare side gains a FOURTH picker, **Landing page**, after Creative
  (user choice: last, so nothing above it changes) — `?aLandingPages=` /
  `b…` / `c…`, CSV of registered page ids. It cascades like the others: it
  lists only the pages the side's platforms · campaigns · creatives sent
  traffic to (`compareDimensions` now left-joins `landing_pages`).
- **"Product page"** (sub-line "No @code") is offered too (user choice) — the
  records whose ad name carried no code, the sentinel `OWN_LANDING_PAGE`
  (`"own"`, never a uuid) in the same param. `KpiFilters.ownLandingPage`
  reads it as `landing_page_id IS NULL`, ORed with `landingPageIds` when both
  are chosen (`sideLandingFilter`, `lib/compare-params.ts`).
- The landing page detail page gets **Compare** with the page as side A over
  its range: in the rail from `lg` (`RailLinks`), the in-page "Compare…"
  button below it — exactly the creative page's pair. No Canvas link (the
  Canvas has no landing-page node).
- MCP: not relevant — Compare is a view over `kpis` / `compareSideSeries`,
  which the MCP already reads per landing page through `get_landing_pages`.

### Landing pages — the independent review's fixes (2026-10-20)

- The feature was clarified, built, migrated and shipped from ONE session;
  the user then had a fresh session review commit c4cb61e read-only. No
  data, tenancy or permission bug; the fixes it prompted:
  - **Stage 5 went from one query per (creative, campaign, day) to one per
    file**, and upsert stopped re-querying the same rows for its partition.
  - **Spurious E052:** the "file carries this page" set was built from
    ACCEPTED rows only, so a main-page row failing E040 made its valid
    `@code` sibling look like a rename. It is now built from every row whose
    identity resolves.
  - **E052's way out was unreachable** — "rename the ad back, or roll back
    that batch" (rollback is 24 h and not in the editor preset). It now says
    to upload only the days after the rename (user decision).
  - **E023 sent uploaders to a tab they couldn't see** (`catalog.landing_pages`
    isn't in the editor preset). The tab is now READ-ONLY for anyone with
    `upload.import` (user decision); writes stay gated.
  - **Code-lock race:** the code lock and delete guard checked, then wrote,
    outside a transaction. Both now run under `SELECT … FOR UPDATE` on the
    landing page, and the upload commit re-reads its landing pages `FOR KEY
    SHARE` inside its transaction and refuses (422) if a code changed — the
    two locks conflict, so they can't interleave.

### One day/month order per file (2026-10-31)

`parseDate` tried `DD/MM/YYYY` then `MM/DD/YYYY` on each row by itself, so a
CSV re-saved from a US-locale Excel (`10/5/2026` … `10/13/2026`) read its
1st–12th as day-first (10 May) and its 13th–31st as month-first (13 Oct) —
silently, unless a misread day happened to land in the future (E031). The
order is now decided once per file from the cells that settle it; a file whose
dates never settle it keeps day-first, as before.

### Uploads in Saudi riyals (2026-12-05)

Some ad accounts bill in SAR while the app speaks USD everywhere. The user
asked for a Currency column, USD by default, SAR converted at 3.77 across
every money metric (budget, spend, revenue). Decided with the user: a code
other than USD/SAR refuses the upload; the preview says how many rows were
converted (W005); only USD is stored (the commit's audit keeps the rate);
the rate is a fixed constant, not a Configuration setting. Header names
assumed (`Currency`, `Currency code`) — fixable in CSV mapping like any
other.

### One rate for the whole system (2026-12-05)

The same day, the user found the USD→SAR rate set in three places (Budget's
plan page, each Pricing version's Settings at 3.75 or 3.77, and this
constant) and ruled: one rate, in configuration, applied everywhere. The rate
is now the brand's (`accounts.usd_to_sar_rate`, Admin → Brands); the
validate route reads it and the pipeline takes it as `sarPerUsd`. The
constant is gone. A past upload is unaffected: its rows are USD and its audit
names the rate it used.

### A cap on how big an .xlsx may unpack to (2026-12-06, audit)

SheetJS inflates the whole workbook before anything else runs, so a 4 MB
"zip bomb" could take the function's memory down. `parseXlsx` now reads the
zip's central directory first (`zipDeclaredSize`) and refuses a workbook that
declares more than 200 MB unpacked (`MAX_XLSX_UNPACKED_BYTES`) with E001 —
"too large once opened". Real 4 MB workbooks unpack to ~10–40 MB.

### SheetJS from its own CDN, 0.18.5 → 0.20.3 (2026-12-06, user-approved)

npm's last `xlsx` is 0.18.5, which carries two advisories on exactly what
this app does — parsing an uploaded file on the server (prototype pollution,
GHSA-4r6h-8v6p-xvw6; ReDoS, GHSA-5pgg-2g8v-p4x9). SheetJS publishes the fixed
releases only at cdn.sheetjs.com, so `package.json` names that tarball and
the lockfile pins its sha512. **To upgrade later, change the tarball URL —
`npm update` will never move it.** Same library, same API: the conversion
layer needed no change. Checked against a workbook written by openpyxl (not
SheetJS, so the test isn't the library reading itself): every cell's type,
value and number format reads identically in both versions, and `parseFile`
gives the same rows. The one difference is in `sheet_to_json`, which in
0.20 hands date-formatted cells back as `Date`s — `parseXlsx` already turns
those cells into ISO strings before calling it, which is why nothing moved.

### An update-only upload leaves a line (2026-12, Ads list 15.20)

A pure-update upsert used to create no batch, so a daily TikTok re-upload
that only back-filled conversions left no trace in the history — the user
could not tell it had been saved. The user decided: every upload gets its
line, the history keeps its columns, the Rows cell says new and updated, and
an update-only line has no Undo (updated rows are not returned to their old
values, 15.22) with a hover note saying why. Migration
`0106_upload_rows_updated` added `upload_batches.rows_updated` with a
default of 0, which shipped; `0107_upload_rows_updated_nullable` made it
NULLABLE with no default, and `0108_upload_rows_updated_blank_old` (custom,
data) set it NULL on every batch from before the feature — by a fixed
`uploaded_at` cutoff, never by "= 0". An older batch's updates were never
recorded, so it reads blank (a plain count on screen, an empty "Updated
rows" cell in the CSV), never a 0 that looks like a fact. Every commit since
writes it.
