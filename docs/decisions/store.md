# Store module

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- S011 (duplicate header) fires only for a header some field MAPS; a
  duplicate of an unread column is ignored like any unmapped one (W1-13).
- `parseStoreDate` is anchored: a date, an optional time, an optional
  Riyadh `+03:00` — nothing else (another zone's date part is a different
  Riyadh day after 21:00).
- A new field's key never reuses one still stored in `attributes` — a
  deleted field's values must not come back under a re-created one
  (`storeAttributeKeysInUse`).
- Store uploads are PARALLEL to the ads pipeline — **never touch the ads
  pipeline in `csv/` (they share only the `csv/parse.ts` conversion layer),
  `upload_batches` or `performance_records` for them**; own catalog
  (`store/errors.ts`, S-codes) and EXPLICIT header mapping, no auto-detect.
- **Currency is SAR, module-local (`sar()`, printed "1,234.50 SAR"). Never convert to USD here.**
- Exactly 3 CORE fields, 2 SYSTEM-REQUIRED (`utm_source`, `channel`, enforced
  server-side), everything else in `attributes` jsonb.
- **Upsert PATCHES `attributes`**: column present + value sets it, present +
  blank removes it, ABSENT leaves the stored value untouched.
- Sanctioned `store_orders` deletes: batch rollback + the order-cleanup tool.
  No other code deletes from it. The orders table is server-paginated.
- **Orders: status tabs, search, Filters** (user decisions 2026-11-27).
  Tabs are the stages of `orderStatusStage` (All · Awaiting payment · In
  progress · On the way · Delivered · Cancelled · Returned · No status, the
  last only when it has orders); `orderStageSql` is its SQL twin, pinned by a
  DB test. A tab's count is the listing under every OTHER filter, so it is
  exactly what the tab shows and All is their sum. `?stage=` is never
  remembered. The search matches order ID, customer name, phone, email,
  coupon code and tracking number; a leading "#" is dropped, LIKE wildcards
  are literal, and 5+ digits also match the phone by digits (00966 / 966 / 0
  stripped). The Filters dialog: payment method, COD or prepaid, UTM source,
  channel (the SAME key and buckets as Insights), product (`skus` — never
  `products`, which holds the ads pages' product ids), coupon, offer (one
  of several joined with ", "), country (`countries`, the feed's shipping
  country as Salla sends it — added on request the same day). **UTM source
  (`utmSources`, 2026-12-07, user decision) is the order's RAW `utm_source`,
  value by value — never the mapped platform**: it replaced a "Platform"
  filter that bucketed through `store_source_mappings` and was mislabelled
  for what it did. Its options are every value the brand's orders carry, so
  a new source is offered the day an order arrives with it and mapping plays
  no part; the last option, "No UTM source" (`NO_SOURCE`), is the orders
  that carry none. Insights keeps its mapped `platforms` lens — a different
  question under a different key. Options are the brand's own values, all
  time, most-used first, capped at `ORDER_FILTER_OPTION_CAP`; a value with a
  comma can't ride the URL and isn't offered. Filters are remembered per user
  per brand, so the page AND the CSV resolve them through ONE function,
  `resolveStoreOrderFilters` — the export never trusts the URL alone.
- **Every Orders column sorts, on the SERVER (2026-12-07, user request).**
  `?sort=` names any column — a core key, a built-in `_` column (products,
  source, synced / created / updated at, upload file; the keys live in
  `store/order-status.ts`) or a custom field's key — and `orderRowSort`
  orders the WHOLE filtered result for the page and the CSV alike; the old
  page-only client sort (off once orders spanned pages) is gone. Empty cells
  sort last in both directions; a number field sorts numerically (a cell
  that isn't a plain number reads as empty, never a 22P02); Products sorts by
  the order's first line; a key the brand has no field for falls back to the
  date. Text sorts case-insensitively ("direct" before "Instagram") and
  opens A→Z. The sort is never remembered. No index backs
  a jsonb-attribute sort (the key is the brand's own) — it runs over the
  range the `(account_id, order_date)` index already narrowed.
- **An order's time is the feed's alone (2026-11-28, user request).**
  `store_orders.ordered_at` = the instant of `created_at`, read as Riyadh
  wall time (`+03:00` or no zone; anything else, or a bare date, is NULL);
  migration 0090 backfilled it from the raw log. A file carries the day,
  never the time, so a file-only order stays NULL. The Date cell shows
  `YYYY-MM-DD HH:MM` (Riyadh, 24-hour, the time muted); the date sort orders
  a day by it, an untimed order counting as the START of its day (server and
  client agree). `order_date` stays THE date — every range, trend and
  filter reads it, never `ordered_at`. The CSV keeps the plain date.
- Insights is **store facts only, SAR only**; the previous-period comparison
  is a TOGGLE (`?compare=1`), OFF by default and not remembered (2026-11-27,
  superseding v1's "no comparison"). Every scan carries the SAME range and
  filters (trend · KPIs · sections · products · breakdown), so the tiles and
  the sections add up to each other; the comparison adds its scans only
  when on. A rate's previous value is shown as itself ("23.0% before"), never
  as a % change of a %.
- **Eight tiles, gross profit among them** (user decision 2026-12-27, reversing
  2026-12-24's "no profit on Insights"): orders · revenue · revenue kept ·
  average order · gross profit · delivery rate · cancelled or returned ·
  returning customers. Profit counts only orders NOT lost, so it sits beside
  revenue kept, and only products with a cost: units without one are counted
  under it (`storeInsightsProfit`; the MCP's `gross_profit.on_orders_kept`). The
  Products table still shows no costs.
- **Delivery rate = delivered ÷ (delivered + cancelled + returned + on the
  way)** — `deliveryRate`, the one formula. On-the-way orders COUNT against
  it (user: a late one is usually a return Salla hasn't updated). Orders not
  shipped yet are in neither half. It is a reading, never Pricing's brand
  delivery rate, which stays a setting.
- **COD vs prepaid is ONE card beside the trend** (2026-12-27;
  `storeInsightsPayment`, one scan): each side leads with its lost rate, then
  share, average order, delivery rate and SAR lost; the lost rate over time;
  the city and platform with the most LOST COD orders (by count, never by
  rate: one lost of one is 100%). Its dialog holds every reading over time and
  the full lists.
  Prepaid = every order paid online; an order waiting for payment or with no
  method is neither, counted beside the title.
- **People read "Returned"**, never "Refunded"; the stored status slugs and
  MCP keys stay `refunded`.
- **The decision sections** (user-chosen 2026-11-27): Products ·
  How customers pay · Where orders end up · New and returning customers ·
  Cities · Discounts and offers · Shipping companies; since 2026-12-24 also
  Bought together (the ten pairs seen most, by the user's products) and When
  customers order (weekday × hour, Riyadh time, timed orders only). Six of them are ONE
  scan (`storeInsightsSections`, a MATERIALIZED CTE grouped six ways, each
  lens capped at `SECTION_VALUE_CAP`); `foldSection` folds the tail into
  "Other" from the range total and always shows the "Not reported" bucket.
  "Where orders end up" is a ring of the Orders page's stages (`stageTotals`)
  around the delivery rate, which is NOT the delivered slice; every Salla
  status opens under it (2026-12-27).
  **Lost = cancelled, deleted or refunded** — `IS_CANCELLED_SQL` /
  `IS_REFUNDED_SQL` mirror `orderStatusTone` and a DB test pins them to it. A
  status is a flag: every order still counts in every total.
- **Returning = not the customer's first order with the brand, EVER** — the
  rank runs over the brand's orders, not the range's: every order up to the
  range's end of every customer the range has (an order's rank needs only
  those before it — the audit, 2026-12-05, trimmed it from every order). A customer is the
  phone, else `id:<salla_customer_id>`; it is a join key and is never shown.
  `history_from` (the brand's first order) is stated in the ⓘ because nothing
  before it can count.
- **Products on Insights are the user's own** (Store → Products), each
  opening to its SKUs; a SKU no product holds stands alone. An order with two
  colours of one product is ONE order of it. `storeInsightsProducts` reads
  costs only when asked (`{ costs: true }`, the MCP).
- **"Break down by" offers TEXT fields only, minus `BREAKDOWN_EXCLUDED_KEYS`**
  (name, phone, email, tracking number, Salla customer id) and minus the UTM
  and source fields (`BREAKDOWN_ATTRIBUTION_KEYS`, 2026-12-24: Attribution's
  question): personal data is
  never charted, and an ID is a row per order, not a breakdown. Numbers and
  dates are measures and the trend, never dimensions. A remembered `?by=`
  that is no longer offered falls back. A blank value is its own visible
  bucket; the CSV exports the full breakdown.
- Attribution is **counts only — no claimed-vs-store revenue comparison anywhere**. Δ =
  claimed − store; Δ% divides by the STORE side; attribution is EXPLICIT
  mapping only on both axes; unmapped stays its own bucket.
- **An extreme ratio is shown in a form that stays readable** (R-080,
  2026-11) — presentation only, the math is unchanged: a Δ% whose store base
  is under `RECON_PCT_MIN_STORE` (5) orders is shown greyed (`reconPctReadable`), with
  the reason in the cell's title and the page ⓘ.
- Every totals row on Attribution is computed from the range SUMS, never by
  averaging per-day figures.
- Insights' two lenses must bucket EXACTLY as Attribution does — the two
  pages may never tell different stories about the same day.
- **An amount is a plain number or an error — never a guess (D6,
  2026-10-23).** `parseStoreNumber` strips only currency markers (SAR, ر.س,
  ﷼, $) and spaces, then accepts `1234.56` / `1,234.56` / `-50` and nothing
  else: `(100)`, `−100`, `1.234,56`, `123٫50`, `1E3` and a decimal comma
  are S040/S043, not a silently wrong SAR total.
- **What the table can't hold is a VALIDATION error**: an order ID past 64
  characters is S021 ("Order ID is longer than 64 characters."), a total
  `numeric(12,2)` can't store is S041 ("Order total is too large to
  store.") — user-approved wording (D8). Never let a value validate and then
  fail the commit.
- The orders CSV resolves its range exactly as the page (URL → saved range →
  last 7 days), server-side; a missing bound is never "all time".
- Attribution's day rows (`dayRows`) are EVERY day either side has data on —
  an ads-only day is a row with a store side of 0 (D7), so the totals equal
  the KPI tiles.
- Insights' "Other" is the RANGE total minus the shown values; the group cap
  never makes the rows stop summing to the total.
- The order-cleanup tool deletes EXACTLY the previewed count or nothing —
  the ads tool's rule (`lib/cleanup-guard.ts`, uploads-csv.md).
- **The order-cleanup tool deletes whatever its filter matches, feed orders
  included** (user decision, 2026-12-06) — even by batch, where a rollback
  of the same batch DETACHES the orders the feed has since written and keeps
  them. Cleanup is the deliberate "delete these orders" tool; a deleted feed
  order comes back on the feed's next write of it. A ROLLBACK never deletes a
  feed-held order: its delete repeats the `connector_updated_at IS NULL`
  check, and its warning count (`storeBatchRowsUpdatedSince`) leaves those
  orders out.
- **ONE Attribution page (`/store/attribution`, 2026-12-24)** replaces UTMs and
  Reconciliation; their URLs redirect and keep `from` / `to` /
  `includeExcluded`. **Platform level only** — never per ad, ad set or
  creative (user decision). Instagram and Facebook stay separate, with no
  Meta line.
- **Its three unknowns split Unattributed by cause**: `NO_SOURCE` (no
  `utm_source` at all) · `UNMAPPED_SOURCE` (a value nobody mapped) ·
  `OTHER_SOURCE` (mapped to "not an ad platform"). They sum to Unattributed
  per day and the platform buckets are identical — the same LEFT JOIN on the
  unique `(account_id, raw_value)` mapping, pinned in
  `tests/db/store-utms.test.ts` against `reconciliationByPlatform`.
- **The page's math is `lib/store-attribution.ts`, pure, and nowhere else**
  (the MCP's `get_store.attribution` calls the same functions):
  - **The most it can be** = ad-UTM orders + every order without a UTM.
    Claimed orders above it are claimed twice or came from another source.
  - **The score** = UTM orders per 100 claimed, over the sums. Three rules
    keep it fair: the last 7 days of ads data are left out (per platform, at
    ITS newest day, so a late upload isn't punished), under 30 claimed orders
    there is no score, and a platform is read against its own past first,
    then the others.
  - **Estimated orders** = UTM orders + the no-UTM orders shared in
    proportion to UTM orders. It is an estimate and is marked "≈".
  - **Flags look at full Sunday–Saturday weeks only**, against the four weeks
    before: no-UTM share up 5 points or more; app orders down 20% or more AND
    10 points worse than the website's.
- **All orders count, the app included; "Website only" is a switch** on the
  platforms section (it recounts the UTM side, never the claimed side).
- **No period comparison beyond those two baselines** (a score's own past,
  the no-UTM share's previous window). The sources table's trend is still the
  `halfSplitTrend` of the selected range, NULL on a one-day range.
- **Attribution config stays ONE mechanism, and it lives on this page**
  (`config.store`): the Mappings panel and the inline list of unmapped values
  assign through the SAME `SourceAssignmentSelect`. Uploads and fields keeps
  the field settings only.
- **Every scan is range-bounded and account-scoped** and reaches back only
  `historyFrom(range)`: per day × bucket × channel · per source value (capped
  at `BREAKDOWN_GROUP_CAP`) · per day × the top `TOP_SOURCE_SERIES` values ·
  claimed per day × platform. The mapping panel's DISTINCT scans stream in
  behind the page. Never a scan per value.
- **The order panel opens for every order, linked to Salla or not**
  (2026-12-24): the facts the order carries, empty ones left out, then the
  customer's other orders. `customerOtherOrders` matches on the phone, else
  the Salla customer id — the Insights customer key — and returns the newest
  `CUSTOMER_ORDERS_CAP`; the key itself never leaves the server.
- **Upload is a button on Orders, not a sidebar page**; `/store/uploads`
  ("Uploads and fields") holds the history, undo, cleanup and field settings.
- **"Returned", never "Refunded", in anything a person reads** (user,
  2026-12-24). Keys, slugs and MCP values keep `refunded`.

- **The Salla feed is the SECOND entry path (2026-11-18)** — the Urjwan
  Connector pushes signed order webhooks (`POST /api/webhooks/connector`) and
  a nightly pull catches up (`GET /api/cron/store-sync`). Both, and the
  backfill script, end in ONE function, `ingestConnectorEvents`
  (`lib/connector/ingest.ts`). Nothing else writes connector data. When a
  linked store goes quiet for longer than its normal, the daily alerts say so
  (comments-notifications.md).
- **The feed has no user and no active brand.** Ingest never calls `auth()`
  or `getActiveAccountId()`; the brand is the `store_connections` row for the
  event's `store`, every query takes the account id explicitly and runs on
  the ingest transaction. A store with no row is stored raw and NEVER applied.
- **Every event is kept whole** in `store_connector_events` (dedup on
  `event_id`; a pulled order's id is its own version). `store_orders` holds
  only what the pages read; the raw log is what later analysis reads. Don't
  trim the payload. Personal data (name, phone, email) was opened on the
  connector side at the user's request (2026-11-21). The one thing that
  cannot be kept is something that is not an event at all (no id, type or
  store — the log is keyed by event id): it is dropped, but COUNTED
  (`IngestResult.malformed`, in the webhook's reply) and logged by field
  name, never by payload (2026-12-05; it used to vanish without a trace).
- **Every request to the connector's read API has a 15 s limit**
  (`REQUEST_TIMEOUT_MS`, `lib/connector/client.ts`). A stall is a
  `ConnectorApiError(0, "timeout")`, so the nightly sync records it on the
  store; without the limit a hung connector got the whole run killed and
  nothing was recorded (2026-12-05).
- **The ordering guard:** a connector write lands only when its `updated_at`
  is not older than `store_orders.connector_updated_at`. An older event after
  a newer one is logged, never applied.
- **The feed owns three attributes** — `utm_source`, `channel`
  (`attribution.device`), `order_status` (`status.slug`) —
  `CONNECTOR_OWNED_KEYS`. Each connector write replaces them as a set (a null
  removes the key) and leaves every other key alone. Date = the Riyadh day of
  `created_at`.
- **The total is the SAR total** — `amounts.total_sar`, because the module is
  SAR. Every other connector amount is in the order's own currency. A payload
  from before the connector sent it uses `amounts.total` only when the order
  is SAR or names no currency; a foreign-currency order with no SAR total is
  logged and NOT applied — a QAR figure is never filed as riyals.
- **The feed OWNS every other Salla order field too** (2026-11-23, "columns
  for all data received from Salla"): the keys of `store/feed-fields.ts` (25, plus the two offer keys below)
  — payment method and COD/prepaid, coupon code and discount, discount,
  subtotal, shipping, COD fee, VAT, city, country, shipping company,
  tracking number, delivered day, refund amount, tags, UTM medium / campaign
  / term / content, Salla source, entry, currency, rate, Salla customer id.
  They are part of `CONNECTOR_OWNED_KEYS`, so a later version that drops a
  coupon or a tag removes it, and an upload can't change them on a feed
  order. Money is SAR (× the rate) stored as a JSON NUMBER, like an uploaded
  number field; a foreign order with no rate gets no money keys. Migration
  0078 seeds the field rows (a test pins it to the list); only payment
  method, coupon code, discount and city are shown by default on Orders —
  the rest start hidden (`FEED_FIELDS_HIDDEN_BY_DEFAULT`). A key the list
  adds is a key an upload of the same name loses on feed orders: check the
  brands' upload fields before adding one.
- **Special offers are not coupons** (2026-11-23): Salla special offers
  ("ساعتين + الثالثة مجانا!") used to reach us inside `coupons[]`; since
  2026-11-23 13:42 Riyadh the connector sends them as `offers[]` (name +
  discount excl. VAT) and `amounts.offers_discount`, and `coupons[]` holds
  real codes only (`amounts.discount` stays coupons + offers). Two feed
  fields, `offers` ("Offer") and `offers_discount`, hidden by default,
  seeded by migration 0080. The connector sends 0 for an order with no
  offer; Wizard writes nothing then, like a coupon-less order. An order
  received before the switch shows its offer as a coupon until it is
  pulled again (30-day re-pull). MCP: `get_store.by_offer`.
- **Sale prices are per ITEM** (user decision 2026-11-23: "Yes, per item";
  live from the connector 14:46 Riyadh that day). Each line stores
  `unit_price_sar` (what it sold at) and `original_unit_price_sar` (the
  product's regular price before a Salla sale price), both per unit, EXCL.
  VAT, × the rate (migration 0081); NULL when not sent. The order panel shows
  a discounted line's regular total struck through above what it sold for,
  INCL. VAT like every panel figure (`store/sale-price.ts`: the regular unit
  price × 1.15, rounded per unit as the store lists it, × quantity — so
  304.35 excl. reads 350.00, two units 700.00, never 700.01). The order's markdown is the `sale_discount` feed
  field ("Sale discount (excl. VAT)", hidden by default, migration 0082; 0 =
  not written) — it is NOT part of `discount`, which stays coupons + offers.
  The markdown never touches COGS or gross profit: those already use what the
  line sold for. MCP: `get_store.top_products[].sale_discount_sar`.
- **Product costs keep HISTORY** (user decision 2026-11-23):
  `store_product_costs` holds a unit cost (SAR) per product FROM a day; a
  line costs the row with the latest `effective_from` on or before its
  order's date (`lineUnitCost`), so a new cost never rewrites past COGS.
  **The products are the USER's list, keyed by SKU** (user decision
  2026-12-02, replacing that morning's grouping by Salla name: "make a table,
  our unique key is the SKU"): `store_products` (a name the user chooses) +
  `store_product_skus` (each Salla line key — SKU, or name when Salla sent
  none — in ONE product, unique per brand). A cost is the product's
  (`store_product_id`, every SKU) or one SKU's own (`product_key`), which
  WINS from its day — `lineUnitCost` = the SKU's cost in force, else its
  product's; a DB check keeps exactly one of the two set. The list was
  pre-filled once (migration `store_products_prefill`: one product per Salla
  name, normalised, no word dropped; a SKU-group whose cost histories were
  identical moved to the product — no line's cost changed). A SKU the list
  doesn't hold joins the product whose SKUs carry the same Salla name
  (`attachNewSkus`, run in the feed's transaction as lines are written),
  flagged `is_new` until the user keeps or moves it; nothing matches → it
  stays Unassigned (its own cost still counts). **Only a SKU's FIRST
  sighting is auto-placed** (2026-12-05): one that already had an order line
  — in another order, or in the orders being rewritten, read before their
  lines are replaced — stays where the user left it, Unassigned included.
  It reads the WRITTEN orders' keys, then probes the (account, sku) index for
  them in other orders — never the brand's whole history of unassigned lines
  on every webhook (audit, 2026-12-05).
  The scan used to take every SKU no product held on every feed write, so
  "Move to Unassigned" was undone by the next order of a matching name. The
  cost of the rule: an Unassigned SKU does not join a product the user
  creates LATER under its name; they place it. The page edits the list
  (rename, move SKUs, merge, delete an empty product) and takes BULK input
  — rows pasted from a spreadsheet or the downloaded template uploaded — via
  ONE reader (`store/product-sheet.ts`, S07x codes): preview first, then one
  transaction — and Apply writes ONLY the lines the preview listed
  (`planSheet` drops a row that restates today's value; before 2026-12-05 an
  unchanged cost row still replaced that product's dated history). **The page is Store → Products** (`/store/products`; the old
  `/store/costs` redirects — 2026-12-04, user: "we might use it for more
  than costing"): ONE editable grid — products with their SKUs inline, a
  cost typed into its cell saves on Enter or leaving it, a column pasted from
  a spreadsheet fills the cells below (one batch), SKUs ticked and moved, a
  product's menu renames / merges / deletes. **A typed cost covers EVERY
  order** (user decision 2026-12-04, "always from the first order"): it
  replaces the target's history and is stored from `ALL_ORDERS_FROM`
  (2000-01-01); an emptied cell clears it. Dated rows written before keep
  working (`lineUnitCost` still reads history). New product details join as
  columns of the same grid. **"Ads from"** (2026-12-04): each product names
  the Library products whose ad spend it carries (`store_product_ad_links`);
  a Library product on several products is split by their net revenue in
  the range (Pricing · Results); the page warns about Library products with
  spend that no product claims. **The same links from the ads side** is the
  page's second view, **Ad costs** (`?view=ads`, 2026-12-24): one row per
  advertised product, who carries it, each share and its money over the last
  30 days. A share is by net revenue, or TYPED (`share_pct`): typed on every
  link of an advertised product or on none, adding to 100 (0 allowed), and
  one function does both — `shareFractions` (`price-structure/actual/ad-shares.ts`),
  for the preview, CML and the MCP. Changing a list from the product's side
  clears that advertised product's percentages (they no longer add up); a
  merge sums them. **"Plan product"** (2026-12-04): each
  product names the Pricing product it counts toward on Pricing · Results
  (`store_products.plan_product_id`, a Pricing product id — the documents
  are jsonb, so no FK; offered from every version's products, shown only to
  those who can open Pricing; a link the open version lacks falls back to the
  name). It moves a comparison, never the CML. Editing is `config.store`; the page is
  read-open. (Top products on Insights still rank SKUs.)
- **The cost file: SKU, cost — and a cost can WAIT** (user decision
  2026-12-28: "column 1 the SKU, column 2 the cost, and that's it. So even if
  the product did not show at all through the connector, its value is still
  stored"). Store → Products → **Upload costs** takes a two-column CSV or
  Excel file through `csv/parse.ts`; ONE reader (`store/cost-file.ts`), checked
  the moment the file is chosen, saved whole or not at all
  (`previewCostFile` / `applyCostFile`, `config.store`, audited as
  `store.cost_set` with `source: "cost file"`). A header row is optional (it
  is one when a cell names the SKU column; the cost column is the one named
  cost, else the one after the SKU); the parser keeps the first row apart, so a
  file needs two rows. The decisions, all the user's:
  - Every cost lands on **the SKU itself** (`product_key`), never the
    product, replaces what was saved for that SKU and covers every order
    (`replaceSkuCosts`, from `ALL_ORDERS_FROM`). A blank cost cell changes
    nothing. The cost is **before VAT**, like every cost here.
  - A row that restates the cost IN FORCE for the SKU (its own, else its
    product's) is "same as saved" and writes nothing — so the downloaded list
    (`costFileCsv`: every SKU with the cost in force) uploaded back unchanged
    pins no SKU.
  - A SKU the brand does not know (no order line, no product holds it) is
    **not refused: its cost WAITS**. No table and no refill job — the row is
    an ordinary SKU cost, and `lineUnitCost` finds it by the same text when
    the SKU's first line is written. "Waiting" is only a READ
    (`listWaitingCosts`: SKU costs whose key no line and no product carries),
    shown as the grid's **Waiting** tab (edit in place, remove) and to the MCP
    as `get_store.costs_waiting`.
  - Codes: S070 no SKU column · S077 no cost column · S073 not an amount ·
    S078 a cost with no SKU · S072 the same SKU twice with DIFFERENT costs
    (the same cost twice is read once) · S079 (warning) an unknown SKU that
    differs from a known one only by capitals or spaces: it waits, named.
    Matching is trim-then-exact.
  - **NO door on Store → Products refuses a SKU because no order carries it**
    (S071 retired 2026-12-28). The five-column Products sheet stays beside
    the cost file (it also moves SKUs between products) and follows the same
    rule: a waiting SKU's cost — `sku_cost`, else `product_cost` — is kept on
    the SKU through the same `replaceSkuCosts`, a `waiting` preview line. A
    waiting SKU cannot join a product yet, so a product name on its row (or a
    second cost) is skipped and SAID (S080, a warning); a look-alike is S079
    there too.
  - Two columns, SKU and cost (`sku, cost`, or no header), pasted or uploaded
    into the Products sheet are read as the cost file reads them: the SKU's
    own cost. A named target (`product_cost`, `sku_cost`) keeps its meaning.
  - The in-table column paste fills cells that are already on screen; it
    matches no SKU, so it has nothing to refuse.
- **Gross profit = product sales BEFORE VAT − product cost** (user decision:
  "the VAT isn't yours"; `store/vat.ts`, 15%). Shipping and COD fees are not
  in it. A line with no cost is never guessed: the order panel shows the cost
  of the costed lines and withholds the profit ("Add the missing costs");
  the MCP reports COGS and profit over the costed units and counts the rest
  as `units_without_cost`. Pricing's per-version unit costs are NOT read —
  that module has no current version and keys products its own way. The
  other direction exists since 2026-11-27: Pricing · Results READS the
  orders, lines and Product costs through this module's own fragments
  (`lineProductKey`, `lineUnitCost`, `attrNum`, `IS_LOST_SQL`) —
  price-structure.md. **Open question (2026-11-27):** a line total is "what
  the customer paid for that line", but coupons and offers are order-level
  (Salla: total = sub_total − discount + shipping + COD fee + VAT). If the
  feed's line totals are BEFORE that discount, gross profit here is
  overstated by the coupon + offer discount (Nov 1–26: ~19.6k SAR excl.
  VAT). Pricing · Actual splits at the order, so it is unaffected; verify on
  real line payloads before changing Insights.
- **Salla statuses are coloured by stage** (user decision 2026-11-23):
  waiting grey · on the way (shipped, out for delivery) blue (`Chip` tone
  `info`, the theme's blue) · delivered green · returned amber · cancelled /
  deleted red — `orderStatusTone`, every status a `Chip`.
- **The feed FILLS three customer keys, it does not own them** —
  `customer_name`, `phone` (written `+<digits>`, the export's form), `email`
  (`CONNECTOR_CUSTOMER_KEYS`). Written when sent, never removed when absent
  (no personal-data grant means the keys are missing, not empty), and an
  upload may still set them. Migration 0075 gives each linked brand the three
  fields it lacked.
- **An order's products come from the feed ONLY** — `store_order_items`, one
  row per `order.items[]` line (sku, name, quantity, `line_total_sar`). The
  set is REPLACED in the same statement batch as the order, for exactly the
  rows the ordering guard let through, so an older version never replaces
  newer lines and record mode writes none. An upload never writes lines; an
  uploaded-only order has none and says so. Deleting the order deletes them
  (FK cascade); a detached order keeps them.
- **A line is priced incl. VAT, in SAR** (user decision: "what the customer
  paid for that line") — `total × exchange_rate`, rate 1 for SAR or no
  currency, NULL for a foreign order with no rate (never a foreign figure as
  riyals). Shipping, COD fee and discounts are not split onto lines: the
  order panel shows them as one "Shipping, fees and discounts" row = total
  paid − the lines, only when non-zero. A line with no numeric quantity is
  skipped; a fractional one rounds.
- **Top products** (`storeTopProducts`, MCP `get_store.top_products`) group by
  SKU (the SKU carries the colour) and count every order like every Store
  total; orders without lines are reported apart, never as zero sales.
- **THE SALLA FEED WINS over an upload (user decision).** An order the feed
  holds (`connector_updated_at` set) is never an S051, in either mode; the
  upload keeps the feed's date, total and three attributes and only patches
  the other columns — decided on the STORED row at commit. The review states
  the count. Rollback DETACHES such a row (batch → NULL) instead of deleting it.
- **`upload_batch_id` NULL = the feed inserted the order.** Nothing may
  assume a batch on an order. What the user SEES is the Orders table's
  **Source** column (Salla / Upload, offered only to a linked brand), derived
  from `connector_updated_at` — an uploaded order the feed has since written
  reads Salla.
- **The feed's status field is labelled "Salla status"** (user-approved), so
  it never shares a name with a status column a brand uploads.
- **Every order counts, whatever its status** (user decision, confirmed
  2026-11-18 for `payment_pending` — "not a placed order yet" — and `deleted`
  too): a status is a visible flag, never a filter on any Store total.
  Wording comes from `orderStatusLabel` (the connector's documented slugs);
  `status.label` is each store's own Arabic text and is never shown. A refund
  carries no amount and the total does not drop.
- **`CONNECTOR_MODE` is `record` unless it is literally `live`** — record logs
  events and touches no order. A wrong or missing value fails towards
  "nothing changed".
- **Webhook status codes are the retry contract:** 401 only for a bad or
  stale signature (the connector drops the batch); anything on our side is
  5xx so it retries. Never answer a signed batch with a 4xx.

- **Store → Products is the ONE place a product is created or named**
  (user decision 2026-12-24). The Library (`products.store_product_id`,
  unique) and Pricing (`storeProductId` in the version document) PICK from
  it and follow its name: `renameStoreProduct` renames the Library product in
  the same transaction, and refuses when another Library product has the
  name; Pricing overlays the names on every read and save (`withStoreNames`).
  A product made before the rule keeps its own name until someone picks —
  nothing is ever matched or renamed on its own. A Store product the Library
  uses can't be deleted; a merge hands its pick, its ads and its plan product
  over. Pricing's own pick beats the "Plan product" link, which then shows
  read-only.
- **THE STUDIO LAYOUT (2026-12-26).** Same functions, new places. Every card
  title is `StoreHeading` / `StoreCard` (`components/store/store-card.tsx`),
  and a table's title and tools sit INSIDE its card (`heading`).
  - Orders: CSV and Upload beside the title, the Salla connection as a strip
    under it, whose "Feed settings" opens the Order fields tab for people who
    may edit fields (user decision 2026-12-27), status tabs, then four tiles (`StoreOrderTotals`). The delivery
    rate always covers every status, and says so while one tab is open. No
    tiles before the first order.
  - The order panel: status beside the title, products and total, profit in its
    tinted box, customer and delivery as one list, the other orders. Its
    arrows walk the list as filtered and sorted, across pages (2026-12-27).
  - Insights: tiles 4 + 4; the trend beside COD vs prepaid; products; the
    section cards by threes; hours beside pairs; Break down by, with the CSV.
    A ranked list keeps its share bar in a narrow card: it goes under the name.
  - Attribution: each table owns its switch, Mappings and CSV.
  - Products: search, filters, Show SKUs and a visible **New product** button in
    the "All products" card; the rest stays in its ⋯ menu.
  - Uploads: the cleanup tool is a `DangerZone`; a file's validation report is
    the lower half of the upload card (`ValidationReport inset`: a line, not a
    card in a card; 2026-12-27).

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Store module

<!-- was CLAUDE.md L120–120 -->

- **Store module (2026-07) — a **Store** sidebar section split into `/store/uploads` (upload history + `/new` flow) and `/store/orders` (orders table); `/store` redirects to `/store/orders`. Manual Salla order uploads, PARALLEL to the ads pipeline (never touch `csv/`, `upload_batches`, `performance_records` for it).** Own error catalog `store/errors.ts` (S-codes; reuses `csv/parse.ts` for parsing only), EXPLICIT header mapping from `store_order_fields.headers` (case-insensitive trim, no auto-detect). Grain = one order (`store_orders`); exactly 3 CORE fields (`order_id`/`order_date`/`total_amount`) locked by `CORE_KEYS` in `store/fields.ts` — only label + headers editable, seeded per account (migration 0030 + `createAccount`). Custom fields → `attributes` jsonb. Upsert toggle like the ads upload; rollback deletes a batch's INSERTS only (updates keep their original `upload_batch_id`). **Currency is SAR, module-local (`sar()` in `lib/format.ts`) — NEVER convert to USD here** (ad-spend blending is a later phase). Config = the **Order fields** tab on `/store/uploads` (`config.store`); upload = `store.upload`. Migration 0030 (additive: `store_orders`/`store_order_fields`/`store_upload_batches` + core seed). Orders table is server-paginated (100/page) — never an unbounded query. **Every defined field is offered in the Orders Columns menu** (viewer's per-browser choice, persisted as a HIDDEN-key set so new fields default visible — **[superseded 2026-10: per user, per brand in `user_table_prefs`, like every `DataTable`; `docs/decisions/tables-columns.md`]**); the per-field `show_in_table` toggle was RETIRED 2026-08 (column kept dead, no longer read — like `creatives.status`; don't reintroduce reads). **Sanctioned `store_orders` delete paths = batch rollback + the order-cleanup tool** (`/store/uploads`, `store.cleanup`, in the editor preset): filtered hard-delete (date range / batch / order-id[s], ≥1 required), preview → type-DELETE-to-confirm → account-scoped transactional delete, audited `store.bulk_delete` (count from the actual DELETE, never an empty `inArray`) — mirrors the ads `upload.cleanup` tool. No other code deletes from `store_orders`.

### System-required store fields

<!-- was CLAUDE.md L1385–1398 -->

- **SYSTEM-REQUIRED store fields (2026-09) — a THIRD tier.** `utm_source` and
  `channel` (`SYSTEM_REQUIRED_KEYS` in `store/fields.ts`) exist in every account,
  can't be deleted, and can't have `required` switched off — enforced SERVER-side
  in `app/actions/store-field.ts`, not just hidden in the UI. They are NOT core:
  core stays exactly the three identity columns, and these two live in
  `attributes` jsonb like any other custom field. Label + accepted headers stay
  editable. **"Required" means the COLUMN must be present in every upload
  (S010) — blank CELLS are fine**: plenty of orders genuinely have no UTM, so the
  pipeline COUNTS blanks per field (`blankCounts`) and the upload review states
  it in neutral prose ("1,240 rows · 312 without a UTM source"), with no warning
  styling. An ordinary required custom field still errors on a blank (S042) —
  the two tiers differ on purpose. `createAccount` seeds all five rows (3 core +
  these 2); migration 0046 promotes an existing field KEEPING its label and
  headers, or seeds it where missing.

### Store → Insights

<!-- was CLAUDE.md L1399–1445 -->

- **Store → Insights (`/store/insights`, 2026-09) is STORE FACTS ONLY, SAR ONLY
  — a STANDING user decision.** No spend, no ROAS, no platform-claimed
  conversions, ever: Attribution owns claimed-vs-store and Budget owns the
  money plans, and a third surface mixing them is a second, disagreeing
  reconciliation. Every figure comes from `store_orders`. **NO period
  comparison in v1** (user decision) — the selected range only, so no tile
  carries a delta and nothing implies a trend the page didn't measure.
  Read-open to any brand member, like Orders.
  - **TWO SCANS per render, both bounded by the resolved range and both
    carrying the SAME filters** (`db/queries/store-insights.ts`): the per-day
    orders+revenue series (the KPIs are summed from it in JS, never re-queried)
    and ONE `GROUP BY` over the chosen dimension. `lib/db.ts` is `max: 1`, so
    an extra scan is a serial round-trip; never fetch per value. The range is
    resolved SERVER-side (`resolvePreferredRange` → last 30 days) like every
    other range-filtered page.
  - **The "Analyze by" list is DERIVED from `store_order_fields`** — never
    hand-listed, so a field added in Order fields appears with its configured
    label: system-required first, then the account's customs by `sort_order`,
    then the two mapped LENSES ("Platform (via UTM mapping)", "Channel
    (Website / Application)"). The three CORE fields are excluded on purpose
    (`order_id` is unique per row, `order_date` IS the trend, `total_amount` is
    the measure). Default = UTM source. The choice is URL-backed (`?by=`),
    validated against the derived list (a DELETED field's remembered value
    falls back, never scans a column nobody offers) and remembered per user per
    brand like a filter (0049; it is declared through FilterShell's
    `persistKeys` because it sits with the analyzer, not in the bar).
  - **LENS CONSISTENCY IS AN INVARIANT:** the two lenses bucket EXACTLY as
    Attribution does — the same unique mappings, the same
    `COALESCE(mapping, sentinel)`, the same Unattributed / Unmapped semantics
    (the sentinels now live in `store/sources.ts` + `store/channels.ts`, which
    `db/queries/reconciliation.ts` re-exports). Pinned in
    `tests/db/store-insights.test.ts` against `reconciliationByPlatform`
    output on shared fixtures: the two pages must
    never tell different stories about the same day.
  - **A BLANK value is its own visible bucket** ("No UTM source", named from
    the field's own label), never dropped and never merged — a blank cell and
    an absent column are the same answer. Values + blank sum to the range total
    BY CONSTRUCTION (one GROUP BY, no fan-out), which is test-pinned, and the
    `%`-of-orders share bar is a share of that total.
  - **Long tail:** past `TOP_VALUE_LIMIT` (40) values the tail folds into ONE
    "Other (N values)" row that KEEPS its orders and revenue, so the totals
    still reconcile; it sinks to the bottom whatever the sort (a null
    `sortValue`, the primitive's own rule) because it is a summary, not a
    value. **The CSV exports the FULL breakdown regardless** — the fold is a
    reading aid, an export is data. The query caps groups at
    `BREAKDOWN_GROUP_CAP`, since a free-text field can have as many values as
    there are orders.

### Store → Reconciliation (merged into Attribution, 2026-12-24)

<!-- was CLAUDE.md L1446–1507 -->

- **Store → Reconciliation is COUNTS ONLY, by explicit user decision (2026-08).**
  `/store/reconciliation` compares store ORDER COUNTS vs platform-claimed
  CONVERSION counts per day. **Δ = claimed − store as of 2026-09-19 — the
  INFLATION framing, a user decision that SUPERSEDES the original
  `store − claimed`: POSITIVE Δ means platforms claim MORE than the store
  recorded** (actual 80, claimed 100 → Δ +20, Δ% +25%). Δ% divides by the STORE
  side (what actually happened is the base) and is still NULL when store = 0.
  The math lives ONLY in `reconDelta`/`reconDeltaPct` (`lib/reconciliation.ts`)
  and `channelDeltas` (`store/channels.ts`) — never re-derive a delta in a
  component, and do NOT "fix" the sign back. There is deliberately **no
  revenue comparison anywhere** on the page (no exchange rate, no revenue delta,
  no platform revenue): store revenue (SAR) and spend (USD) exist only as
  optional context columns, hidden by default, and are NEVER diffed against each
  other. Do **not** add a revenue/ROAS comparison without asking — it was
  explicitly scoped out. Δ% is warn-tinted by |MAGNITUDE| (over- and under-claim
  are both discrepancies — not good/bad green/red), and "—" when store = 0; the
  tone rule is sign-independent, so the 2026-09-19 flip left it untouched, as it
  left `reconMatchRate` (claimed ÷ store).
  **Attribution is EXPLICIT-mapping only** (house rule), on TWO axes since
  2026-09 (migration 0046) and nothing else is configurable:
  (1) **utm_source → platform** via `store_source_mappings`; the "which field is
  the source?" PICKER IS RETIRED — the source is always `utm_source`, pinned in
  code as `STORE_SOURCE_FIELD_KEY`, with `accounts.store_source_field_key`
  backfilled to it and NO LONGER READ (a kept-dead column, like
  `store_order_fields.show_in_table`).
  (2) **channel → Website | Application** via `store_channel_mappings` (unique
  `(account_id, raw_value)`; app-side enum, no DB enum). Unmapped/blank on either
  axis stays its own visible bucket — Unattributed for sources, Unmapped for
  channels — and is NEVER folded into a neighbour.
  **The page has TWO views (toggle FIRST in the controls row): Channels
  (DEFAULT) · Platforms.** The old **Overview** view was MERGED AWAY in 2026-09:
  it showed store orders vs claimed with revenue/spend for context, which is a
  strict SUBSET of Channels (Store total · Claimed + the two context columns), so
  its table, columns-menu branch and CSV variant were deleted rather than
  maintained. Mode is client state defaulting to `"channel"` and has never been a
  URL param, so no saved link can ask for the removed view. Channels is a
  **DataTable** (flat columns → the canonical home; sortable throughout, day
  desc by default, evenly-sized columns, pinned totals row): Store total ·
  Website · Application · Unmapped (column only when > 0) · Claimed (all
  platforms) · **Δ incl. app** = claimed − (Website + Application) · **Δ incl.
  app %** · **Δ excl. app** = claimed − Website · **Δ excl. app %** — the number
  and its share are SEPARATE sortable columns, each Δ% warn-tinted by
  |magnitude| and sorted by SIGNED value with "—" (store 0) last in both
  directions. Revenue (SAR) and Spend (USD) are the hidden-by-default context
  columns that came over from Overview; the CSV exports exactly the visible
  columns in the on-screen sort. Rationale, stated on the page: platform pixels
  largely see WEBSITE purchases, so Δ excl. app is the honest attribution gap and
  Application explains the rest. Platforms leads with Day · Store total ·
  Unattributed · Unattributed % (= unattributed ÷ store total,
  `unattributedShare`, NULL → "—" when the store total is 0) and then one
  four-column group per platform. **Every totals row on this page is computed
  from the range SUMS (`sumChannelDays`, `sumPlatformDays`), never by averaging
  the per-day figures** — test-pinned, because a mean of daily ratios is a
  different and wrong number. **Invariant (test-pinned): Website + Application +
  Unmapped = Store total every day** — buckets reconcile by construction via the
  unique mapping, exactly like platforms. Never
  auto-match source values. Buckets reconcile by construction (unique mapping →
  no fan-out → per-platform + unattributed = overview count). Pure Δ/Δ%/lag math
  lives in `lib/reconciliation.ts`; queries in `db/queries/reconciliation.ts`
  reuse `sumConversions`/`sumSpend` from `lib/metrics` and the per-platform
  freshness scan for the "still attributing" lag hint. Migration 0031 (additive).


### Store upsert PATCHES attributes

<!-- was CLAUDE.md L1955–1965 -->

- **Store upsert PATCHES `attributes`; it does not replace them (2026-09).** A
  store export is often a partial view of the order, so the pipeline reports
  which configured custom fields actually had a mapped COLUMN in the file and
  `writeStoreBatch` uses that: column PRESENT + value → set the key; column
  PRESENT + blank → REMOVE the key (explicit clears still work); column ABSENT →
  leave the stored value untouched. Never go back to writing the whole object on
  an update — that wiped every custom value whose column wasn't in that file.
  Note the drizzle trap: an array inside a raw `sql` template expands to
  `($1,$2)` (a row expression), so the cleared-keys list is bound as ONE
  `text[]` literal.

### Wave 1 store fixes (2026-10-23)

The system audit found five store readings that were quietly wrong. The
Orders CSV exported every order ever on a paramless visit while the page
showed "Last 7 days" — the button sent raw URL params and a missing bound
read as unbounded, the exact trap `orderConds`' own comment warns about
(B-06). A legacy `.xls` never saw the orders already imported: the light
parse that collects existing order ids had no file name, so BIFF took the
CSV path, failed, and returned nothing — strict mode then validated and died
on the unique index at commit, and upsert classed every existing order as
new (B-08). `createStoreField` looped forever on a 47+-character label that
collided, because the suffix was sliced off the end (B-13). Insights stopped
summing past 1,000 groups (B-16). And amounts like `(100.00)`, `1.234,56` or
`123٫50` were stored as wrong numbers with no error (B-12).

The user decided three of them: reject an unreadable amount rather than
interpret it (D6); show ads-only days in Reconciliation's Channels view
rather than align the tiles (D7, B-15); and the wording of the two new
S-codes for values `store_orders` can't hold (D8, B-27). Pinned by
`tests/db/store-uploads.test.ts` through the real actions and by unit tests
in `store/pipeline.test.ts`, `store/channels.test.ts` and
`lib/store-insights.test.ts`.


### Store → UTMs (2026-10-25; merged into Attribution, 2026-12-24)

The user asked for a UTMs page in the Store section: "explore the utms,
visualise, analyse, compare", plus a section comparing the orders each
platform claims (through the Ads uploads) with what the UTMs show, "to
compare the accuracy of each platform" — arranged for the business, with no
irrelevant charts. Eight questions settled the shape before anything was
built. The Salla export carries **`utm_source` only** (no medium, campaign,
content or term), so a drill-down explorer was impossible and became
**Compare sources** (pick up to six, overlaid over time, one table). The
source values are "in general one value per platform, but some cases where
different values point to one platform — the system should offer a
configuration mechanism": it already does (`store_source_mappings`, many
values → one platform), so the page surfaces the unmapped values in range
and lets `config.store` holders assign them inline through the Order fields
tab's own select, extracted into `SourceAssignmentSelect` rather than
forked. The accuracy section is **counts only** (cost per order and a
ratio-over-time line were offered and declined), its UTM side is **all**
UTM-attributed orders (a website-only column was declined), and it is
visualised as **paired range bars per platform plus one small panel per
platform over time**. The sections the user chose: Coverage KPIs ·
Sources over time · Compare · Hygiene, with Platform accuracy.

Design decisions made inside those answers: the stacked trend stacks by
attribution BUCKET (platform colours, then Other / Unmapped / No UTM) rather
than by raw value, because the raw values are one-per-platform in practice
and the table beneath carries them; the Unattributed bucket is split three
ways because its three causes have three different fixes; the Compare
selection defaults to the top three sources so the section is useful on
first load; and the page sits between Insights and Reconciliation in the
sidebar — store facts, then the UTM reading, then the per-day tables.

Standing rules that bind it: no revenue comparison, no period comparison
(the half-vs-half trend measures only the selected range), explicit mapping
only, every total a component sum. The dev seed gained a Store section
(mappings + ~90 days of UTM-tagged orders, two values deliberately left
unmapped) and had four stale `ON CONFLICT` targets repaired on the way —
products, creatives, angles and platform field mappings had gained
`account_id` in their unique indexes, and the perf identity its
`landing_page_id`, after the seed was last run.

### The Salla connector feed (2026-11-18)

- Until now every store order arrived through a manual Salla export. The
  Urjwan Connector (a separate system in front of Salla, run by Mohamad) now
  pushes order events and offers a read API. The first version of its order
  object had no UTM source — Reconciliation and UTMs would have gone blind —
  so the build waited until the connector added an `attribution` block.
- Decisions taken with the user before building: count every order and store
  its status; three stores → three brands (`urjwan` → Urjwan, `misbah` →
  Mesbah, `urjwan_brush` → Brush, seeded by migration 0074); uploads stay and
  the feed wins on a clash; order events only (no carts, shipments, products,
  coupons, personal data); keep every payload whole for later analysis but
  show only Status as a new column; the connection line sits under the Orders
  title and is absent for an unlinked brand.
- `store_orders.upload_batch_id` had to become nullable: a batch needs a
  file name and a signed-in uploader, and the feed has neither. Synthetic
  batches were rejected — they would flood the upload history and make feed
  orders deletable by a rollback.
- Channel is `attribution.device` (`mobile` / `desktop` / `mobile-app`) as a
  starting point: the connector says the sales channel is "source plus
  device", and device is the part that separates the app. These are new raw
  values, mapped once on the Order fields tab. To be confirmed against real
  payloads in the test phase, together with `reference` = the export's order
  number and `amounts.total` = the export's total.
- The "delayed" state is 6 hours without an event or a failed catch-up. A
  small store can be quiet that long overnight; tune `CONNECTION_QUIET_MS`
  if it cries wolf.
- Go-live order: migrations → deploy in `record` mode → Mohamad points
  delivery at the URL → compare 10–20 orders with an export → `live` →
  `db/connector-backfill.ts`.
- Test phase (2026-11-20): 516 orders compared with uploads. Dates matched on
  all; nine totals differed, and Salla itself showed the feed's figure on
  eight (edited after the export). The ninth was a Qatar order: the feed sent
  305.88 QAR with no currency, which would have been stored as SAR. Mohamad
  added `currency`, `exchange_rate` and `amounts.total_sar` on 2026-11-21, and
  the total switched to `total_sar`. Live since 2026-11-20 evening; the 30-day
  backfill ran 2026-11-21 (2,488 orders, 46 totals corrected).
- Personal data (2026-11-21): first left out on purpose; the user then asked
  for name, phone and email, so the connector opened them. They fill the
  same keys Urjwan's uploads already used rather than new ones, so an
  uploaded and a fed order read alike.
- Products per order (2026-11-22): every feed event already carried
  `items[]`; the user asked to see them. Chosen: a Products column plus a
  row-click panel, prices incl. VAT, and top products on the MCP. The lines
  got their own table rather than a read of the raw log so the page (100
  orders) and top products stay one indexed query each; migration 0077
  backfilled them from the log, so no re-pull was needed.
- Every Salla field (2026-11-23): the feed had sent ~20 more fields per
  order since the start, kept only in the raw log. All became owned order
  fields at once rather than a chosen few, hidden by default bar four, so
  Insights' "Analyze by", the CSV and the Columns menu offer them without
  crowding the table. A 30-day re-pull fills them on the orders the
  connector still holds; older orders keep what they had.
- Product costs (2026-11-23): once every order carried its lines, the user
  wanted Wizard to know the COGS. Chosen: a Store → Product costs page keyed
  by SKU (the unit Salla sells), costs with "from" dates so history holds,
  COGS and gross profit on the order panel and the MCP — not Insights or
  Budget for now. Pricing already held unit costs, but per pricing version,
  with optional SKUs and no "current" version, so it could not be the source.
  (Insights took gross profit on 2026-11-27, below.)

### Store → Insights, the decision page (2026-11-27)

The user asked for Insights to be rebuilt "as a marketing analyst and a
business stakeholder": the orders now carry ~25 Salla fields, and the old
page's only lens was a free "Analyze by" over any field — which happily
charted phone numbers. A mockup and four questions settled it: all four
offered sections (products and margin · payment and outcome · customers and
cities · discounts and offers); the comparison as a toggle, off by default
("toggle to show comparison or not, default is no"); cancelled and refunded
orders keep counting, with their rate as a tile and a column (the
alternative, net totals, would have made Insights disagree with Orders and
Reconciliation); and the explorer kept, curated.

Choices made inside those answers: six tiles (orders · revenue · AOV · gross
profit with margin · cancelled-or-refunded rate · returning share); a rate's
"before" is printed as the previous rate rather than a delta chip, because a
% change of a % reads two ways; shipping companies got days-to-deliver,
since `delivered_date` was already in every feed order; the section lists
are ranked bars, not tables, and Products is a `DataTable` with its own
columns key. The MCP's `get_store` gained `by_status`, `by_city`,
`by_coupon`, `by_shipping_company`, `outcomes`, `customers`,
`promotions_sar` and `gross_profit`, and every split carries `lost_orders`.

### The Products sheet download gets the formula guard (2026-12-06, audit)

`productSheetCsv` wrote cells raw while every other export went through
`neutralizeFormula`: a Salla name or SKU starting with = + - @ would run
when the sheet was opened in Excel. It now writes those with a leading
apostrophe like the rest, and `readProductSheet` strips that apostrophe back
off, so the template still round-trips (pinned in `product-sheet.test.ts`).
The bulk-creative template builds its rows through `matrixToCsv` for the same
reason.

### Store → Attribution, and the Orders panel (2026-12-24)

The Store list, step 1 (Insights and Products are step 2). The user wants the
module to help a marketing team notice things, and the question behind both
old pages was one question: how far can each platform's numbers be believed?
UTMs and Reconciliation answered halves of it on two pages, so they became
one: the picture (claimed, the most it can be, store orders), one row per
platform with its score, orders without a UTM, app beside website, sources,
then the day table with a By channel / By platform switch.

Two answers of 2026-10-25 changed: a score over time and a website-only count
were declined then and asked for now. Compare sources went (it is deeper than
platform), as did the claimed-vs-UTM bars and the orders-by-source chart,
whose question the score answers. A Meta line and a totals line above the
Orders table were offered and declined.

Measured on the live brand before building (24 Nov – 23 Dec): 21% of website
orders and 67% of app orders had no UTM, and the platforms claimed 2,141
orders where the most possible was 2,034 — which is why the ceiling and the
app/website pair lead their sections.

### Store → Insights and Products (2026-12-24, Store list step 2)

Insights lost its gross profit and gained the questions a marketing team asks:
what share is delivered, what was kept, how COD compares with prepaid and
where its losses come from, what is bought together and when people order. On
the live brand (24 Nov – 23 Dec) COD lost 45% of its orders and prepaid 3%,
which is why COD vs prepaid is the first section under the trend. A "Worth
noticing" list was offered and declined.

Products became the one place of names because the Library, the Store and
Pricing each kept their own (the Library's in English, the Store's in Arabic)
and matched by name. Renaming every existing product to its Store name on
deploy was considered and dropped: which one is which is the user's call, so
each is picked once, by hand. Sharing an advertised product's cost was only
editable from the store product's side and only by revenue; the user asked to
see it from the ads side and to have both ways ("by revenue or by percentage
entered manually"). A product inside a bundle still counts for all its
orders. Migration `store_product_naming_and_ad_shares` (additive).

### The cost file, and costs that wait (2026-12-28)

Typing a cost per product was "a headache", and
the Products sheet refused every SKU that had not sold yet (S071), so costs
for a new product could not go in ahead of its launch. Three mockups
(`redesign/cost-upload/`: inside Products · a flat cost list · uploads with
a receipt and undo); the user picked the first and took all ten
recommendations as put. The finding that shaped the build: a SKU's own cost
was already keyed by plain text with no foreign key, so a cost for a SKU
nobody ordered is picked up by `lineUnitCost` on its own — the feature
needed a reader that stops refusing, and a list of what is still waiting,
not a new table. The shared parser keeps the first row as a header, so a
one-row file with no header is refused in its own words rather than as
"no data rows".

### The other door still refused (2026-12-28, same day)

Hours after the cost file landed the user pasted SKUs and costs and was
refused: "it's refusing the rows that has no order carries the SKU… It should
accept every SKUs, even if there is no order of it. Then when we receive an
order… it matches." The cost file kept unknown SKUs; the older "Paste or
upload a sheet" in the page menu — the ONLY place on the page that takes a
paste — still raised S071. Leaving the old sheet "beside" the new upload with
its old rule was the mistake: a rule about what the page accepts has to hold
at every door of the page. S071 is retired; the sheet keeps the cost waiting
and warns (S080) about the product cell it cannot place. The same paste
exposed a second trap: two columns with no header fell on the template's
order, where column 2 is the ignored Salla name, so the paste "changed
nothing"; and under `sku, cost` the cost became the PRODUCT's. Two columns now
mean what they mean in the cost file.
