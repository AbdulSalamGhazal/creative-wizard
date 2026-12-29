# Price Structure

The module that replaces the marketing team's standalone offer-pricing tool
(2026-11): the price structure of every product and offer (customer pays →
net revenue → COGS → marketing → **Clean Money Left**), the ROAS each offer
and each sales mix needs for the team's targets A and B, the real results
beside the plan, and one **live setup** per brand with any number of
saved **scenarios** beside it. Pages, in this order (user, 2026-12-25):
**Results** · **Lab** · **Plan**. Routes
under `/price-structure`; its own tables (`ps_*`), actions, engine and
component folder; three grants (view · edit · make live).

**Words.** On screen a stored document is a *setup*: the *live setup* or a
*scenario*. Code and tables keep `version` (`ps_versions`, `ps_version`,
`price_structure.versions`, `?v=`), so links, comments and grants hold.

**Its NAME is Pricing (user, 2026-11-08).** Every label a person reads —
the sidebar section, page eyebrows, tab titles ("Pricing · Plan"), the
access refusal, the Team page's permission group, the audit filter — says
Pricing. "Price Structure" stays the module's code name (`price-structure/`,
`ps_*`, `price_structure.*` permission keys) and its URLs (`/price-structure/…`,
so links and comment anchors keep resolving).

## Invariants

- **One colour per part of a riyal, on every Pricing chart and table**
  (`components/price-structure/palette.ts`). **One exception, decided by the
  user on 2026-12-27: Home's CML card** draws its bar in its mockup's colours
  (COGS grey, Ads violet, Extra costs amber, CML green). Home only; the
  Pricing pages keep theirs.
- **The engine is pure and is the contract.** `price-structure/engine/*` has
  no I/O, no React, no globals; the same functions run on the server and in
  the browser. The brief's §5 formulas and §11 acceptance numbers are its
  tests (`acceptance.test.ts`); a number the UI shows comes from the engine,
  never from arithmetic in a component.
- **Every blended figure is a weighted sum via component totals**
  (`blend()`): ROAS = Σ gross ÷ Σ spend, CML % = Σ CML ÷ Σ net revenue — never
  an average of per-offer ratios. Shares are normalised when used
  (`planLines`), so a plan whose shares don't add up still blends to 100%.
- **Units are fixed.** Percentages are stored as fractions (0.15), money is
  SAR unless the field ends in `Usd`, ad spend is per PLACED order and
  everything else per DELIVERED order. Full precision in storage and
  calculation; rounding only in `price-structure/format.ts`.
- **x ÷ 0 is never NaN**: 0 → 0, positive → +∞, negative → −∞ (`safeDiv`),
  and an infinite value shows as "—". `blend()`'s ROAS goes through it too —
  an empty plan's ROAS is 0, not ∞ (it read as ∞ and banded B until the
  audit, 2026-12-05). A status against a target treats +∞ as
  B when higher is better and as Miss otherwise.
- **"ROAS for A / B" has ONE source**: `resolveRoasTarget` (eligible = enabled
  targets on CML %, CML per order or CML per unit; the chosen `roasTargetId`,
  else the first CML % target, else the first eligible). There is no
  break-even ROAS anywhere in the module, and no OPEX.
- **No undelivered-order cost (2026-11-27, user decision: "never used, and
  won't be").** CML = net revenue − COGS − marketing, nothing else; the
  delivery rate only spreads each placed order's ad spend over the delivered
  ones. A stored document or an export that still carries `undeliveredCost`
  reads without it (the schema strips the key); an import with a non-zero one
  says it was dropped. Shipping costs, when the module meets them, are
  deducted outside CML, never as a per-order setting.
- **A version is one jsonb document** (`ps_versions.data`), validated by
  `price-structure/schema.ts` on every write AND every read; a stored row the
  schema rejects is skipped with a log line, never handed to the engine.
  Versions belong to the brand (`account_id` on every read and write).
- **Saves carry the revision they were based on.** `UPDATE … WHERE revision =
  $n` is the only write path for a document; a refused save is merged
  three-way by section (`components/price-structure/merge.ts`), and an edit
  the server ALSO changed ASKS which to keep, theirs or mine (2026-12-25;
  it used to take the server copy). Saving a scenario, deleting one, "Make
  live" and "Apply to live" are audited; an autosave is
  audited as `price_structure.version_edit` ONE line per person per SECTION
  per sitting (2026-11-07, `price-structure/edit-sections.ts`: name · notes ·
  settings · products · targets · plans · actuals; a sitting is 30 minutes) —
  a save that changes only sections this person's sitting already names
  writes nothing, so the history reads "edited products, targets", never a
  line per keystroke.
- **ONE setup is live per brand; the rest are scenarios** (user decision
  2026-12-25). Live = the open row in `ps_live_periods` (`ended_at` NULL, a
  partial unique index allows one). "Make live" closes it and opens another,
  in a transaction under the brand's advisory lock, only if BOTH setups are
  still at the revisions the preview compared; the one it replaces becomes a
  scenario. A brand's first setup is live from the start, and the live setup
  can't be deleted (the `NOT EXISTS` is in the DELETE itself). Each period
  keeps the document as it went live, so a past day can be held against the
  prices it really had; several changes in one Riyadh day are one period.
- **The live setup is never autosaved.** What a member changes on it is a
  private TRIAL (`ps_trials`, one per member per setup, kept between visits,
  shown to nobody else, never on the MCP) until "Apply to live", "Save as
  scenario" or "Undo all". `updateVersionIfRevision` refuses a live setup's
  document in the statement, so a scenario made live a moment ago can't take
  a late autosave: that edit becomes a trial. When the live setup moves under
  a trial, what the member changed stays theirs and the rest follows
  (`rebaseTrial`). Both windows list every difference in words first
  (`price-structure/changes.ts`). A scenario saves as you type.
- **A product's cost comes from the Store** (2026-12-25): one picked from
  Store → Products takes its cost there on every read and save
  (`withStoreFacts`), unless another was typed to test it (`costTyped`),
  which the Lab says and one click drops.
- **An offer's ad cost is set one of three ways** (`adMode`): cost per order,
  ROAS, or "Reach the target" (`target` + `targetMargin`), where the ROAS
  follows from the CML % and moves with the price. A target even no ads can
  reach spends nothing and says so (`missesWithoutAds`). "What would it take"
  moves the other levers against the ad cost as it stands (`withFixedAdCost`).
- **Try prices is not part of the setup**: the prices a person compares stay
  in their browser; "Use this price" is what writes, so it is the filled
  button (2026-12-27). One unit at full price,
  the same evaluation as an offer (`try-prices.ts`).
- **"Needs adjusting most" (Results, By product; 2026-12-27) is
  `ResultsModel.needsAdjusting`**: the planned product whose real CML is
  furthest below its plan in SAR, over the days with ads. Decided in
  `actual/results.ts`, never in a component; nothing while CML is withheld or
  when no product is below plan.
- **A setup is a comment + Activity ENTITY (2026-11-07, user decision)** —
  anchor type `ps_version`, on the Lab (its product and offer paths too) and
  Plan, registered by the `VersionProvider` for the open `?v=`, so switching
  setup switches the thread and the history; a new scenario starts with an
  empty thread. Its thread and Activity are the module's members' only (any
  of the three grants, `viewAnchorRefused`), and mentioning someone without a
  grant is refused out loud. Comments, the rail and Activity are HOST
  infrastructure, like auth and the design system.
- **The open setup is this tab's `?v=`.** A bare URL opens the user's last
  setup for the brand (`ps_user_state`), then the live one; the header says
  which is open. Sidebar links inside the
  module carry `?v=` like Budget's `?month=` (`CARRIED_PARAMS`). The old
  Overview, Products & offers, Targets and Versions URLs 308 to the Lab,
  keeping `?v=` and the product and offer; CML, Actual and Plan · vs actual
  308 to Results.
- **The module imports nothing from other modules' code or tables — except
  Results, which READS the Store and the Ads** (2026-11-27, user
  request: "enhance the price module so it can see the data from the store
  module")**, and Plan, which reads Budget** (its extra costs and targets; the
  one write between them is "Commit to Budget", which is BUDGET's action and
  writer — below). For the Store and the Ads only `db/queries/price-structure-actual.ts` crosses the line, and
  only to read `store_orders`, `store_order_items`, `store_product_costs`,
  `store_products` (its SKUs, "Ads from" and "Plan product" links)
  (through the Store's own `lineProductKey` / `lineUnitCost` / `IS_LOST_SQL`,
  never a copy) and `performance_records` × `creatives`. Nothing in Pricing
  writes another module's table; the one other page that reads Pricing is
  Store → Products, for the names its "Plan product" column offers
  (`brandPricingProducts`). **A product here is PICKED from Store → Products**
  (`storeProductId`, 2026-12-24) and shows its name, overlaid on every read
  and save (`withStoreFacts`); one not picked keeps its own, and a duplicate
  starts unpicked. From the
  host the module uses auth/permissions, tenancy, the design system,
  `lib/format`, the shared `readSheetRows` action, the CSV download helper,
  and the comments/Activity infrastructure (`CommentAnchor`, the audit).
- **Actual CML is REAL money** (user decisions 2026-11-27): CML = net revenue
  − COGS − ad spend. Net revenue = each order's total − its VAT, which
  INCLUDES the shipping and COD fees the customer paid (the shipping COST is
  outside CML, deducted later); delivered orders count whole, LOST orders
  (cancelled, deleted, refunded — the Store's stages) count nothing (no
  revenue, no COGS; their ad spend still counts), and OPEN orders are held
  to the BRAND's delivery rate **per ORDER DAY, counted in ORDERS, never
  money** (user decision 2026-12-05, `openDays`): the rate says how many of
  the day's placed orders end undelivered ((1 − rate) × placed); the orders
  already lost count toward it; only the rest ("expected to fail", never
  under 0, never over the open orders) is taken from the day's open orders,
  evenly — each counts at 1 − expected to fail ÷ open, revenue and COGS
  alike. A day already past the rate projects nothing more; a closed day is
  fact; there is NO floor (user decision: a nearly closed day that beat the
  rate can count its last open orders at nothing). Counting orders, not
  money, keeps one huge fake order from moving anything (the user's 30k SAR
  case). An UPLOADED order (no status) is open on its day. Nothing reads
  payment methods or a trailing window any more.
  COGS = units × the Product cost in force on the order's day. Ad spend =
  every platform's spend over the range, RAW like Budget (no exclusion
  filter), × the brand's USD → SAR (Admin → Brands). **Budget's extra
  costs lower the real CML too** (2026-12-24, user decision): each counts on its
  own days once they come, whole-brand and never spread over products, as its
  own line on Results. The engine (`price-structure/actual/
  engine.ts`) is pure; the page shows only what it returns.
- **An order's money splits by Salla's own identity** (verified on a real
  order 2026-11-27): total = sub_total − discount + shipping + COD fee + VAT,
  every part before VAT but the VAT. So product = sub_total − discount and
  fees = net − product; the product part is spread over the order's lines by
  their line totals, so lines, fees and orders foot to the store total BY
  CONSTRUCTION (pinned in `tests/db/ps-actual.test.ts`).
- **Never a guess:** a delivered or open unit with no cost on its day, or an
  order with no products (an upload), WITHHOLDS the CML, the COGS and the
  plan → actual bridge ("Incomplete", with the way to fix it). A lost unit
  needs no cost.
- **CML needs NOTHING mapped** (user decision 2026-12-02: "CML is simply
  revenue − VAT − COGS − marketing; mapping is only to see how we sell"):
  the store, Product costs and the Ads uploads are the whole input; no
  version, plan or link can move the number. There is no mapping page and no
  mapping table (dropped 2026-12-02).
- **A product is the user's, from Store → Product costs** (2026-12-02): every
  SKU attached to it folds in (all its colours); a SKU no product holds yet
  is a row of its own, marked unassigned. The engine never guesses a group —
  the Store's list is the one definition (store.md). `normalizeName` is left
  for matching names only: a Pricing product, a Library product.
- **What it SOLD AS is read off the line** (`price-structure/actual/
  buckets.ts`): 2+ units is one bucket; one unit is bracketed by its
  discount, to the nearest 5%, under 2.5% = full price; a bracket under 3% of
  the product's orders folds into "Other discounts". **The discount is read
  against the plan's own price** (2026-12-05): a store product that counts
  toward a Pricing product is bracketed by what one unit was paid (VAT
  included, after coupons) against that product's list price VAT included —
  the price the plan's offers are read off — so plan and actual can never
  disagree about "full price". A product outside the plan falls back to
  Salla's regular price × units (the pre-sale unit price, else the sold
  price, else the line total). **Salla's prices INCLUDE VAT**: the net gets
  its VAT back before it is compared (comparing a before-VAT net with them
  read every full-price sale as "About 15% off"). The SQL bracket and the TS
  one share `MAX_BRACKET` (test-pinned).
- **Percent first** (user decisions 2026-12-05): Results leads with the
  CML MARGIN (CML ÷ net revenue), never the SAR volume; COGS and ads are
  shares of the same net revenue, so the three add up to 100%. **Days with
  no ad spend uploaded** (the range has spend, the day has none —
  `daysWithoutAds`) are left out of EVERY margin and shown hollow on the
  daily chart, with a callout; SAR totals and orders still count every day.
  The product table is one row per product by revenue (user: "just list them
  by the most revenue"), each opening into how it sold.
- **The plan meets the actual by the product Pricing picked, then the "Plan
  product" link, else by NAME, and by BUCKET** (2026-12-04; `pickedPlanProduct`,
  2026-12-24): a store product counts toward the Pricing product
  its "Plan product" names on Store → Products; with none (or a link to a
  product the open version lacks) the Pricing product whose name or SKU field
  matches (a colour's SKU, the colours' common start, or the Salla name). A
  plan offer reads into the same buckets (its units, its discount from the
  list price). Unmatched sales still count in every total, under "Not in the
  plan". The link moves a COMPARISON, never the CML. **A product's ad spend**
  (2026-12-04) comes from the Library products linked to it on Store →
  Products ("Ads from"); one linked to several products is split by their
  net revenue in the range, or by the percentages typed on Store → Products ·
  Ad costs (`shareFractions`, 2026-12-24); no link → the store products of the Library
  product's name; with none, the ones whose Pricing product has that name
  (audit, 2026-12-05, user decision: split the same way — it had gone whole
  to the biggest seller); else "not tied", still in the total CML. A linked
  product that sold nothing still meets the plan through its "Plan product".
  This whole paragraph on ad spend applies only when the brand takes ads
  "From Advertising" — next.
- **Ads are shared between products BY REVENUE unless the brand says
  otherwise** (user decision 2026-12-25: "make it optional. So the default is
  by revenue"). `accounts.ad_share_mode` (`revenue` · `ads`,
  `adShareModeEnum`), switched on Results by anyone who may edit Pricing,
  audited, read by Results and the MCP. It moves money between PRODUCTS only:
  the brand's ad spend and CML are the same either way (pinned).
- **Results is one page, worked out on the server** (`/price-structure/results`,
  `pricingResults` → `price-structure/actual/results.ts`; user decisions
  2026-12-25). It merges CML and Plan · vs actual: CML % and net revenue
  first, the plan beside each figure (better blue, worse amber), COGS and
  marketing shares, extra costs, CML SAR and orders; CML % by day with the
  plan dashed; a table by day, week or month; the products; "From the plan to
  what happened", one sentence naming the biggest reason that pushed the same
  way, over the steps from the planned CML to the real one, beside the steps
  from the store's total to net revenue; and one closed section for open
  orders. It has no setup picker.
  - **Each day is held against the setup that was LIVE that day**
    (`ps_live_periods`; days before the first record use the first one), over
    that setup's own plan dates; "Current plan" (`?against=now`) reads the
    same past days against today's live plan instead. Only days up to today
    count, on both sides.
  - An order of two products counts once per product row, as the plan counts
    orders, and once in the Orders figure. An order's colours of ONE product
    are one order of their summed units.
  - **Sales mix (2026-12-29, user: "how much I sold, percentage, the product
    on all sales, and compared to it how much I allocated in the plan").** A
    section above By product: each product's share of what sold beside the
    share the plan gave it, in orders (the default, as the plan's shares are
    typed) or net revenue. `actual/mix.ts` (`ResultsModel.mix`), never a
    component. 100% is the PRODUCT LINES added up, so shares always add to
    100%: an order of two products counts once in each, and shipping fees and
    orders without products stay out. It follows the page's "Plan at the
    time" / "Current plan". What sold outside the plan is ONE line, "Not in
    the plan", that opens to its products; in net revenue it is held against
    the plan's "Other products" (`Planned.otherNetRevenue`), which has no
    orders, so in orders nothing is beside it. A planned product that sold
    nothing keeps its line. Above the plan is blue, below amber. Units are not
    offered: Results does not count a product's units against a plan.
  - **CML is withheld while ANY sold unit in the RANGE has no cost**: the
    figures, the rows, the reasons and every MCP margin go together. Margins
    on no net revenue are null ("—"), never 0%.
- **A setup has ONE plan, with real dates** (user decisions 2026-12-25;
  `engine/plan.ts`, `engine/shares.ts`). It starts from orders (a day, week or
  month) or from a revenue goal, and its ad spend comes from the offers or
  from the CML it must keep — then the plan says what is left for ads. Shares
  go to products, then to each product's offers; a row can take a typed
  number of orders instead. Shares that don't add up are shown and fixed by one
  button, never silently. "Other products" is one line of expected revenue and
  CML %. No dates = 30 days, and no extra costs. **CML carries Budget's extra
  costs for the plan's dates** (user: "CML must consider ALL costs"),
  `planExtraPerDay`. Setups that still hold more than one plan keep them: each
  offers "Save as scenario" or "Remove", and nothing drops one by itself.
- **"Commit to Budget" is the only way a plan reaches Budget** (user
  decisions 2026-12-25): pressed, previewed month by month, confirmed; needs
  `budget.manage`; refused for a private trial, a plan with no dates, one that
  sells nothing, or one over 6 months. It sends the plan's revenue incl. VAT
  and its AD spend (extra costs already live in Budget). The rules of the
  write are Budget's (budget.md, "A commit from Pricing"). **After it, Budget
  wins**: Plan shows "In Budget", or "Budget no longer matches" with both
  numbers, and changes nothing. `ps_versions.committed_at` says only that a
  setup was ever committed; the match itself is computed (`sameTotals`),
  never stored.
- **The days add up to the range** (`dailyCml`): each day is the same engine
  over that day's orders and that day's spend; shared ad spend splits by the
  RANGE's net revenue, and the RANGE's rows stand in on a day a product sold
  nothing — so a product's days add up to its row too, name-tied spend
  included (pinned; until 2026-12-05 such a day's spend fell to "not tied").
- **A save is compared and stored with the BRAND's settings**
  (`withBrandSettings`): a tab opened before the rate changed still sends the
  old one, which is no edit — it refused a rename to a `versions`-only member
  and logged a "settings" line (audit, 2026-12-05).
- **The MCP reads the CML and the setup** (CML: user decision 2026-11-27,
  reopening 2026-11-11; the setup: 2026-12-25). `get_actual_cml` runs the
  Results page's own `pricingResults` (plan at the time, or the current plan),
  gated on `price_structure.view`, and withholds CML
  exactly when the page says "Incomplete".
  `get_pricing_setup` reads one setup (live by default): targets, products,
  offers and the plan, from the pages' own `evaluateAll` and `blend`. Both
  files in `lib/mcp/` are projections, never new math; a trial is never read.
- **Three grants, and the SERVER decides per action** (2026-11-06):
  `price_structure.view` opens every page read-only; `price_structure.edit`
  works in scenarios (create, change, rename, delete) and private trials;
  `price_structure.versions`, shown as "Make live" since 2026-12-25 (it was
  "Manage versions"; the key stayed so no grant was lost), changes the live
  setup: apply, make live, its name and note. Edit and Make live each imply
  view (`lib/price-structure-access.ts`); none is in the editor preset. The
  layout and every page need any grant (a member with none sees
  `AccessRefused`, R-011 — tenancy-auth.md; the layout reads the setups
  INSIDE its Suspense so entering the module shows its own skeleton, not the
  Dashboard's, R-076); bootstrap, open and poll need any grant. The client
  only mirrors this — a viewer sees every field disabled (one `fieldset` per
  editing surface), can still try prices and read "What would it take", and the
  save status reads "Read-only".
- **Count metrics stay counts**: orders per month, orders in a period, units,
  days are integers at the field (`integer` NumberField) and in the schema.
- **A card's subtitle is ONE fact; a sentence is its ⓘ** (R-058, 2026-11):
  `SectionCard`'s `subtitle` says a unit or a scope ("SAR per delivered
  order", "{period}, whole period"); how to read the card is its `info` —
  an InfoTip beside the title — like every other page (ux-standards, Show,
  don't label). The module records no exception.
- **A version has NO settings of its own** (user rules 2026-12-05). The USD
  → SAR rate and the DELIVERY RATE are the BRAND's, set on Admin →
  Brands (`accounts.usd_to_sar_rate`, `accounts.delivery_rate`; read through
  `db/queries/fx.ts` and `db/queries/delivery-rate.ts`); VAT is always Saudi
  15% with prices including it (`FIXED_VAT`). Every read of a version
  (`db/queries/price-structure.ts`: get, list, poll, save) replaces all four
  `settings` keys, joined on the same read, so the plan model, Results
  and the MCP read one rate per brand and no version can move the CML. There
  is no Settings drawer and no Settings button. The document keeps the keys
  only so old documents and exports still parse — nothing reads what it
  stores. An offer's own "delivery rate for this offer" override stays (it
  is the offer's, not a setting).

- **How the pages are arranged** (Studio, 2026-12-26; drawings 17–19 in
  `redesign/approach-c/`). Every page: `PsPageHeader` (title, one action), the
  setup row (`SetupBar`: the setup pill, the page's own controls, the save
  status), then the trial strip. **Lab**: products and the price-to-CML
  waterfall on the left; targets, tried prices and offers on the right, the
  open offer editing in place; then all offers, the riyal bars beside Compare
  offers, How it's calculated beside What would it take. On a phone the
  waterfall follows the offers. **Plan**: what the plan asks for (two lead
  figures, six quiet ones) beside the riyal bars and the ROAS ladder; who
  sells what beside the per-offer table; Commit to Budget is the header's
  action. **Results**: What was really kept, with "CML is held back" beside it
  while a cost is missing; then the chart, the two tables and the two walks.
  A tab still settling on its setup shows the page's body skeleton
  (`LabBodySkeleton`, `PlanBodySkeleton`), the same one its `loading.tsx` uses.
  The layout's own wait shows the shape of the page being OPENED
  (`ModuleSkeleton`), never the Lab's for all three.
- **A product row opens on a CLICK, never on focus** (2026-12-26): tabbing
  through the prices must not change the page or fill the browser's history.

## History and rationale

- **2026-12-26 (finishing pass) — what the new arrangement had dropped.** Back:
  ROAS and CML per row in Who sells what (they needed a card wider than the page
  ever gave; the two lower cards are now halves), COGS % and the extra costs' %
  on Plan, the target's value under each tried price, the mechanic on a closed
  offer, "What it takes" from the open offer (now a jump to its card), the
  "Add it" link for a viewer. "This plan" on the ROAS ladder is ink: the accent
  is green here, and so is target B. Compare setups scrolls its TABLE on a
  phone, never the window (a dialog's grid child needs `min-w-0`); a product's
  name takes two lines, and below 21rem of card the list is a picker.

- **2026-12-26 — the Studio arrangement.** Layout only: no figure, action,
  grant or URL changed. "What it takes" was a window and is now the drawn
  card; the tried prices are cards, not a table; opening an offer moves the
  keyboard into its editor, since the row that was pressed is replaced by it.

- **2026-12-25 (step 2) — Results, a dated plan, Commit to Budget.** CML and
  Plan · vs actual answered one question from two pages, and the plan was a
  number of orders a day with no dates, so "1 million at 40% CML: what can I
  spend?" had no answer. The plan now starts from what the user knows and ends
  in a revenue target and a spend target, and one press carries both to Budget.
  The user first wanted ads shared by revenue only, then asked for the switch.
  Refused: a CML goal per product, sorting products by who is furthest behind.
  Dropped with the user's yes: the offer-ROAS chart and several plans in one
  setup. The cost shares card folded into the tiles and the riyal bars.
  Migration `pricing_plan_and_unplanned_days`, additive.

- **2026-12-25 — the Lab, and one live setup with scenarios** (cleanup round,
  the user's answers to the Pricing list). Overview, Products & offers and
  Targets answered one question ("what should I sell this at, and what does
  it leave?") on three pages, and equal versions made it unclear which one
  was real. Now one page, the **Lab**: products and their offers, targets on
  top, several prices tried side by side, every offer in one table with a
  column per target and a CSV. Dropped with the user's yes: orders per month
  on an offer, the distance chart, the top tiles, "What it takes" over all
  offers, sample data, and the JSON export and import (old history lines keep
  their label). On day one the live setup is "12 Dec to 12 Jan" for Urjwan and
  "Main" for the other brands (migration `ps_live_setup_backfill`, inserts
  only), live since the day it was made; nothing was deleted.

- **2026-11-27 — Pricing · Actual, from the store.** Once every Salla order
  carried its lines and the Store had dated Product costs, the user asked for
  Pricing to "see the data from the store" so CML is known "with no
  misunderstanding, no miscalculation". Decided with the user before building
  (two rounds of questions and a mockup): real money, not the model fed with
  order counts; open orders as expected, by payment method (November 1–26:
  COD lost 44% of its orders, the installment and card methods about 1%);
  SKU → product + offer, the quantity deciding the offer; shipping and COD
  fees counted as revenue with the shipping cost left outside; ad spend by
  the creative's own product; its own page; the mapping per brand; the old
  CSV actual periods kept for months before the feed; the bridge against the
  open version's active plan. Found on the way: the amounts identity was
  checked on a real order through the Salla connector, because the Store's
  line totals may carry coupons and offers or may not — splitting at the
  ORDER (sub_total − discount) makes the answer irrelevant to Actual. Whether
  Store · Insights' gross profit (line totals ÷ 1.15 − COGS) is reduced by
  order-level coupons and offers is still to verify (store.md).

- **2026-12-02 (later) — products are the user's list.** Grouping by
  Salla name lasted a morning: the user wanted to OWN the grouping ("a table,
  our unique key is the SKU"). Actual now reads the Store's products list;
  see store.md for the list itself.
- **2026-12-02 — mapping removed; the mix is a summary.** A day after the
  easier mapping page, the user stepped back: CML is revenue − VAT − COGS −
  marketing, all of it already known, so mapping never touched it — it only
  served "are we selling the way the plan needs?", and that is a summary,
  not a setup. And colours: "so hard to give a price or a map for each
  product while all of them are the same". Now: colours fold by Salla name,
  each product's orders read into discount brackets (user: "brackets, so 2%
  and 3% fall together — don't show too much"), the plan is matched by name
  and bucket, plan vs actual shows side by side with the bridge under it,
  ad spend per product follows the Library product of the same name. The
  three mapping tables were dropped (user decision, "drop them now");
  migration `ps_drop_mappings`, applied AFTER the deploy so no serving code
  reads a missing table. Store → Product costs groups the colours too
  (store.md).

- **2026-12-01 — the mapping page made easy, and offers matched by price.**
  The user found mapping slow ("sorting by name, select multiple, assign in
  one go") and, shown offers by quantity, pointed out the flaw: their offers
  are mostly ONE unit at different discounts (Ultra 3: 299 full price, 284.05
  with a 5% coupon, 269.10 at 10% off), so the quantity can't tell them
  apart. Checked on real Salla orders before building. Now: search, sort
  (name A to Z by default, units, SKU), filters All · Not mapped · Needs an
  offer · Mapped, checkboxes with a bar that maps every selected SKU or
  Library product in one go; each mapped SKU lists its price points with the
  offer each one matched, and a pick per price overrides it. Migration:
  `ps_sku_offer_mappings.price_sar` (NULL = the old quantity-wide row, kept
  and still honoured, shown with "Match by price" to drop it).

- **2026-11-27 — the undelivered-order cost removed.** Planning the Store
  integration (real-money actual CML) raised whether actual CML should
  deduct it; the user had never used the setting and asked for it to be
  wiped from the system. Gone from the settings sheet, the engine
  (`OfferResult.undelivered`, `Blend.undelivered`, their `%`), every table,
  chart and waterfall, and the "how calculated" rows. The §11.2 acceptance
  case "undelivered cost 25 SAR" went with it; every other §11 number is
  unchanged because the brief's base settings had it at 0.

- **2026-11-06 — access split in three** (user request after the first day in
  production: "more than one option"). The single `price_structure.access`
  became view · edit · versions, chosen over a two-way split and a per-page
  split because the team's real roles are "looks at it", "prices offers" and
  "keeps the versions tidy". The key `price_structure.access` is gone; any
  explicit grant of it falls out of `resolvePermissions` (unknown keys are
  filtered), so nobody silently keeps the old all-in-one right.
- **2026-11-05 — built from the team's brief** (`PRICE_STRUCTURE_MODULE_PROMPT.md`).
  Decisions taken with the user before building: a sidebar SECTION of four
  pages (the house pattern of Budget and Store) rather than in-page tabs;
  explicit grant of the one permission; the first version Blank; CSV and
  Excel uploads. Convention calls, reported in the build: the first nested
  layout in the app (`app/[brand]/(dashboard)/price-structure/layout.tsx`) holds the
  client provider so edits and the autosave timer survive a page switch; the
  document is stored whole; realtime is the bell's polling pattern (10 s
  while visible + focus); view toggles live in `localStorage` in one file;
  the tab title is `Price structure · {Page} · {Version}` (R-100, 2026-11: a page with an eyebrow qualifies its tab title); two editable grids (sales mix,
  period orders) are hand-rolled editors (D22), every read-only table is a
  `DataTable`; `Switch` was added to `components/ui` and `UnitInput` /
  `useFieldFlow` were lifted out of the Budget module into `components/ui/
  unit-input.tsx` so the module could use the house money input without
  importing Budget.

- **2026-12-04 — CML and vs actual, two pages for two jobs.** The Actual page
  was answering two questions at once ("what is my CML?" and "how are we
  selling against the plan?"). The user asked for a page concentrated on the
  CML (a daily graph, a breakdown per product) and for the plan comparison
  to live with the plan, over any range (5, 10 days) compared proportionally
  to a monthly plan. Decided: Actual → **CML**; the comparison → Plan's
  **vs actual** toggle on LIVE store data (the CSV periods retired); the plan
  scaled flat per day; a **Plan product** column on Store → Products links a
  store product to its Pricing product (additive column
  `store_products.plan_product_id`).
- **2026-12-05 — percent first, and the buckets fixed.** On real data the
  plan's "full price · 5% · 10%" met actual "15% · 20% · 25%": Salla's unit
  prices include VAT and were compared with a before-VAT net (every
  full-price Ultra 3, 299 SAR, read "About 15% off"), and the packs carry a
  Salla "was" price above the plan's list. Decided: bracket a planned
  product against its Pricing list price, Salla's (VAT fixed) only outside
  the plan. The user also asked both pages to lead with the margin, not the
  SAR CML; Plan to answer "how far off the plan?" and "which product needs
  adjusting most?" (orders shortfall) with a product-only table and offers
  behind a toggle; CML to have smarter charts — margin by day (days without
  ad uploads hollow and out of every margin: Dec 3–4 had read 64%) and each
  product's revenue split into COGS, ads and CML.
- **2026-12-05 — one USD → SAR rate.** Checking November's CML, the versions
  disagreed with Budget (3.75 in some, 3.77 in Budget and SAR uploads). The
  user ruled one rate for every place, kept in configuration: it is the
  brand's, set on Admin → Brands, and every version — old ones too —
  now computes at it. A version saved at 3.75 moved its SAR ad-spend figures
  by about 0.5%.
- **2026-12-05 (later) — open orders held to the brand's rate, per order
  day; version settings gone.** Asked how CML treats a half-settled period,
  the user found the 90-day per-payment-method rate "too deep" and wrong in
  shape: it applied the full rate to open orders that had already survived
  days, on top of the losses already known. Their method, adopted: hold each
  period to the rate THEY set, cut the known cancellations and returns, and
  project only the gap onto the open orders — by ORDER COUNT, because a
  single fake 30k SAR order weighted by money would distort everything. Done
  per ORDER DAY (so a closed day's surplus never lends itself to this week's
  open orders, and the daily chart still adds up), with no floor (user: "too
  much"). In the same change the user moved the delivery rate to
  Admin → Brands and removed the version's VAT settings (always 15%,
  prices always include it), so the Settings drawer went. Migrations
  `brand_delivery_rate` (the column, default 0.85) and
  `brand_delivery_rate_backfill` (each brand takes its most recently opened
  version's valid rate, so no brand's numbers move on deploy; pinned in
  `tests/db/brand-rate.test.ts` by running the file's own SQL).
- **2026-12-09 — Net revenue joins the CML tiles.** The three money tiles were
  shares of a figure the header never showed. Net revenue now leads them
  (a full row on the phone), with what open and uploaded orders are still
  expected to bring and all sales after VAT (`netAll`) on its caption.
- **2026-12-06 — Audit round 11: colours, withholding, empty margins.**
  Two user decisions. (1) One order of a Black ×1 and a White ×1 of one
  product counted as TWO orders, each one unit, judged against half the
  bundle price — the plan counts it as one. The line query now merges an
  order's lines of one Store product (a SKU with no product merges with
  itself only) before grouping, brackets the merged money, and keeps every
  SKU for the plan match; `lines` now counts orders of the product. The CML
  table's Orders column totals its own rows (orders per product); the tile
  above still counts each order once. (2) The page hid the CML margin while
  the days WITH ADS had an uncosted unit, yet showed the RANGE's CML and
  COGS money when only a day without ads had one — now one rule, the range,
  for the page and the MCP. Also: the margin totals read 0% on no net
  revenue while each product read "—"; they are null now, like `marginOf`.
  Pinned in `tests/db/ps-actual.test.ts`, `engine.test.ts` and
  `lib/mcp/price-structure-actual.test.ts`.
- **2026-12-29 — Sales mix on Results.** The user asked where a product's
  share of all sales could be read beside what the plan gave it; Results had
  each product's orders and revenue with the gap as a number, never a share.
  Three mockups (`redesign/sales-share-vs-plan/`: columns in the table, a
  section, on the Plan page); the user chose the section with the
  recommended answers (orders or net revenue, the page's own plan switch, one
  "Not in the plan" line, 100% = the product lines). `get_actual_cml` carries
  it as `sales_mix`.
