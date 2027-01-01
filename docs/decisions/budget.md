# Budget

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- **Budget is three pages (2026-12-24): Daily `/budget` · Plan `/budget/plan` ·
  Extra costs `/budget/costs`.** Today and the old Daily became one page;
  Analysis and Review were removed (user decision). Every old address
  redirects: `/budget/days`, `/daily`, `/analysis`, `/pacing` and `/tracker` →
  Daily with their month, day and platforms (`dailyParams`,
  `lib/budget-redirect.ts`); `/budget/review` and `/history` → Plan. Where the
  history below says Today, Overview, Tracker, Pacing or Analysis, read Daily.
- **ONE math path: `buildRangeModel` (`lib/budget-range.ts`).** Everything a
  Budget page derives from a range of actuals and the plans it touches — the
  per-day maps, each platform's covered day, the board (`buildRangeBoard`),
  the three cards (`RangeCardData`), the reserve, the extra costs — is built
  once there and read by Daily (a month) and the MCP (`get_budget`, and
  `get_budget_review` with one model per month). A page never carries a second
  derivation of a number another page shows; a new figure goes INTO the model
  (or a pure module that reads it), never into a component's render.
- Actual spend applies **NO exclusion filtering** anywhere in Budget — raw
  `performance_records` totals. Budget figures may therefore differ from the
  dashboards; never "fix" this.
- Revenue is store FACTS, as a monthly total only. **Revenue has no platform
  attribution anywhere in Budget** — Daily's platform filter changes the spend
  figures only; revenue and ROAS stay whole-brand and say so (2026-12-24).
  Every platform ticked is NO filter (`coversAllPlatforms`).
- The USD↔SAR toggle is display-only, but **ROAS is always computed through
  `accounts.usd_to_sar_rate`** (default 3.77). That rate is the brand's ONE
  rate (2026-12-05): set only on Admin → Brands, never on a Budget
  page, and Budget pages print no rate.
- **Every plan-to-date number goes through `buildPlanSeries`.** Never expand a
  curve or read day cells in a page again.
- A month is planned by the CURVE system **or** by day cells — one mode at a
  time — but both open in the SAME editor (2026-12-24): a sheet month is
  edited like any other, and "Switch to editor planning" is gone.
- **Keeping past days is the EDITOR'S choice, on every edit** (2026-12-24,
  user decision: "it needs to be optional"). `lib/budget-edit.ts`, pure; the
  page previews with it and `editBudgetMonth` writes with it.
  - ON (offered on a running month): the days before `openFrom` stay, the money
    typed is for the OPEN days only, and the new month total shows beside it.
    Today is open — its spend isn't uploaded yet. Kept days hold what was
    planned, or what was really spent (`KEEP_MODES`).
  - OFF: the change re-spreads over the whole month.
  - One curve can't say "30% until the 23rd, 50% after", so an edit that keeps
    days is stored as DAY CELLS, with the revenue of each day in
    `budget_targets.day_revenue_sar`. The kept days come from the STORED plan
    on the server, never from the browser.
- **A day can be NOT PLANNED** (user decision 2026-12-25: "some information
  might not be available at the moment, so I only need to plan 10 days").
  `budget_targets.unplanned_days` (day numbers; null = the whole month is
  planned). It is not a day off: a day off plans $0 and is judged, a day not
  planned is judged against NOTHING. Its spend and revenue stay out of every
  "to date", pace, projection and needed-per-day (`RangeSide.outside`), and
  show beside the plan ("$X more on N days not planned yet"). A day that
  carries money is never one (`keptUnplanned`, on every write). In the sheet a
  wholly blank row is not planned and a typed 0 is a day off; the upload says
  which days it read that way, and the template writes the zeros.
- **A commit from Pricing** (2026-12-25; `lib/budget-commit.ts`, pure, and
  `previewBudgetCommit` / `commitPlanToBudget`). Each month takes its days'
  share of the plan. Its other days stay as they are, or become not planned:
  asked per month, keep by default. The month's platform split, reserve share,
  day shape and days off stay; only the totals change. A month with no plan
  takes the nearest planned month's split (the latest before it first), else
  the money waits in the reserve. Every month is written in ONE transaction by
  `replaceBudgetMonth`, with a revision "From Pricing: <setup>", and refused
  whole if the plan or any month moved since the preview.
- **A save says so when someone saved the month since you opened it.** The
  editor sends the revision it opened on (`baseRevisionId`); if the plan has
  really changed (snapshots compared, so an extra cost's history line is no
  conflict), the server refuses with what they changed, and the person picks
  Keep editing · Use theirs · Save mine. Both versions stay in the revisions.
- **The planner shows each platform's LAST results while editing** (user
  decision 2026-12-27, reversing 2026-12-24's "nothing from past months"):
  share, ROAS, CPA and purchases beside a platform, the last three beside a
  stage, switched-off platforms included. "Last full month" is the last month
  that is over and before the planned one; "Last 30 days" ends yesterday
  (`lib/budget-past-results.ts`, through `buildRangeModel`). PLATFORM-REPORTED,
  never store revenue. A running month also shows its spend so far.
- **EXTRA COSTS are their own records beside the plan, never a rewrite of it**
  (2026-12-24; `budget_extra_costs`, `lib/budget-costs.ts`): marketing money no
  upload reports — an influencer deal, a partnership ad.
  - WHEN: a day, a range or picked days, across months; even or typed per day.
    WHERE: one platform, several (split by % or amount), or none. Typed in USD
    or SAR and KEPT in that currency, converted at the brand's one rate.
  - PAID FROM: `on_top` grows the total and, by `revenue_sar`, the revenue
    target (suggested to keep the plan's ROAS, `revenueToKeepRoas`; editable),
    or `from_plan` takes it out of the plan (who pays: the next point).
  - **WHO PAYS a `from_plan` cost is its WHERE, and nothing else** (user rule,
    2026-12-29). A cost that names NO platform comes off the WHOLE budget
    first; the reserve and every platform then take their shares of what is
    left ($42,000 with a $100 cost: $41,900; a 10% reserve is $4,190, TikTok at
    36.6% is $15,335.40). A cost that names platforms comes off THOSE
    platforms, by its own split, and touches neither the reserve nor anyone
    else. There is no "taken from" picker, and a cost is never pointed at the
    reserve alone: "the reserve should only be for marketing ads". The shares
    are of the STORED plan. Platforms round to the cent and the reserve keeps
    the odd one. On kept past days a holder with too little left on the open
    days gives what it has and the others cover the rest by share
    (`shareOut`); only what nobody holds is `short` (`PLAN_SOURCE`, or the
    platform). The `sources` column is NOT READ: rows written before this rule
    keep theirs and follow the rule when read; new saves store `[]`.
  - The stored plan is NEVER changed by a cost. `netPlanOf` carves the taken
    money out when the plan is READ, from `takeFrom` on, so editing or
    cancelling a cost gives the money back by itself and restoring an old plan
    can't lose or double one. An edit keeps the cost's original `takeFrom`.
    Read the net plan for anything a person is judged by.
  - It is SPENT on its days, and counts in total spend and ROAS. **It never
    enters a platform's PACE**, which is ad money only; its costs are printed
    beside the platform.
  - **Plan prints AD MONEY first** (user pick, 2026-12-29): a platform's big
    number is what is left FOR ADS (stored plan − `takenByPlatform`), the figure
    Daily judges it by. Its bar is the plan in two parts, ad money solid and the
    cost hatched (`hatch`, the one pattern, also on the split bar and the
    reserve). The line under it writes the sum out from `costLinesBySource`:
    "Plan $15,372.00 · 36.6% − $36.60 extra costs", ONE figure per row (user
    pick from three mockups, 2026-12-29, `redesign/budget-costs-off-the-top/`,
    B): a cost off the whole budget leaves a slice in every row, so which costs
    and how much each is in the hover and for a screen reader, and a cancelled
    cost is listed in the Extra costs card only. The share is ALWAYS of the
    stored plan and sits beside the plan figure. An on-top cost lowers no row; it shows in the total and the bar's
    legend. The reserve card reads the same way: what is left, big, "left of"
    the plan. Funnel stages are behind a switch, OFF by default (view mode
    only; the editor still lists them), and are shares of the stored plan.
  - What was really paid can be set (`paid_amount`), and a cost cancelled and
    brought back. Each write leaves a line in the history of every planned month
    it touches, with the plan's snapshot unchanged.
  - SAR totals are summed at full precision (`exact`), so 7,520 SAR never reads
    7,519.98. They also lower the real CML in Pricing.
- **Pricing never overrides Budget** (user decision, 2026-12-24): when Pricing
  gets its commit button, a commit is a ONE-TIME copy and Pricing says when
  Budget no longer matches. Neither exists yet — the Pricing round owns them.
- **The plan curve has ONE way to edit: select days, then type what they get
  (2026-12-05).** Storage is still day weights (absent = 1) and nothing else —
  no stored shape, pattern or fixed amount. A weight is ANY number 0–1000 at
  6 decimals (`WEIGHT_MIN` / `WEIGHT_MAX` / `WEIGHT_DECIMALS` in
  `lib/budget.ts`, the one definition); **0 is a day off**. Every edit —
  amount, × normal, % of month, ramp — goes through `lib/budget-curve.ts`,
  which WRITES weights; the special-days list READS them back (`curveRuns`),
  so a plan reopens exactly as saved, a ramp as one row.
- **A month is never all off.** Refused at three doors: the edit
  (`CurveEdit` `all_off`), the validator, and `mapWeightsToMonth` (a copy to a
  shorter month falls back to equal days).
- **A day keeps its SHARE when the total changes** — a typed amount is solved
  into a weight at that moment, never pinned in dollars (user decision).
- **`replaceBudgetMonth` is the ONE plan writer** (save, edit, upload, copy,
  move, restore, delete). In daily mode allocations are DERIVED sums, never client-supplied.
- Every write that changes a plan appends a revision snapshot **inside the same
  transaction**; a restore re-validates through `planSchema` first.
- **The Plan page lists revision SUMMARIES; the drawer loads a snapshot when
  it's picked** (D14, 2026-10): `listPlanRevisionSummaries` for the page,
  `loadPlanRevision` (read-only, account-scoped, no permission beyond being
  signed in) for the picked one, kept for the visit, with a same-shape
  skeleton while it loads and "Couldn't load this revision · Retry" if it
  fails. The page used to ship all 50 snapshots to view one. The month's
  FIRST plan is marked in the list (2026-12-24).
- **"History of plan changes" lists every kept version (up to 50) on the page,
  each with Open and Restore** (2026-12-27). Restore confirms with what it
  changes, goes through `replaceBudgetMonth`, and becomes a new version. During
  an edit the confirm says the unsaved changes are lost (`unsavedWords`).
- The revision drawer's "Vs the current plan" compares the MODE, the day
  cells and the target ROAS too — a daily → curve restore is never
  "Identical" — and a reserve-only month IS a plan (W1-13, 2026-10-23).
- A copy from a month with NOTHING to copy never reaches the writer — it
  refuses and leaves the destination untouched (W1-9, 2026-10-23: it used to
  wipe it, with no revision, while reporting "has no plan to copy").
- **Pacing compares against DATA COVERAGE, never the calendar**
  (`platformHorizons` → `makeCoverageDay`). A total is the SUM of its rows'
  expectations, not a second calculation over the whole plan.
  **Every surface, every number** (2026-10-23, W1-2…W1-4): Daily's cards,
  pace board and day panel anchor EACH platform to its OWN day — a range
  through `coveredThrough` (the month rule as a date: a month before today's
  is over and final) and `expectedPlanPerDay` (each platform's plan through
  its own day, totals re-summed from those). A pacing verdict compares
  actual with THAT; a full period's plan is a display figure only. ROAS cuts
  both sides at the EARLIEST of the store's and every reporting platform's
  day — revenue has no platform attribution, so it can't be cut per
  platform. ONE rule, `roasThroughOf`. The ROAS card prints the target so far
  AND the whole month's when they differ (2026-12-24): costs and special days
  make them two numbers, and Plan shows the second.
  The board table's "Data through" says that real day too (2027-01-01: it
  showed a finished month's last day), and "—" where nothing was uploaded.
  The aria anchor names the REAL last data day (`lastDataIn`): a month that
  is over is anchored to its end, but its words say "data through <day>",
  never "the last day of data" for a day nothing was uploaded. Never read the latest platform's day as "the" horizon for an
  expectation; it is only the "data through" a footnote prints.
- The reserve is part of the total, carved out of it, and sits OUTSIDE the
  curve. Save is blocked below 100% — uncommitted money belongs in the reserve.
  "100%" is judged at the ONE decimal the share inputs show (`SHARE_EPSILON`
  = 0.05, on the exact sum): a split every counter reads as "100.0% of 100%"
  saves, and a complete split is normalised onto the typed total so the plan
  stores exactly what was typed. The gate and the counter must never disagree.
- **Reserve USED = Σ over platforms of max(0, actual − planned)**, where
  `planned` is the platform's whole allocation across its buckets (0 for a
  platform with no plan). Spend beyond the plan at PLATFORM level draws the
  reserve; money that lands in a different objective bucket of a planned
  platform is objective DRIFT — shown as an unplanned row — never a reserve
  draw. One helper, `reserveUsed`, and every "reserve used" on every surface
  reads it (2026-10-17, user decision).
- **Pacing verdicts are coloured by DIRECTION, never green/red.** Ahead reads
  in `--ahead` (a dedicated blue), behind in `--behind` (the theme's warn
  amber), on track muted; the magnitude threshold (`PACING_WARN_THRESHOLD`)
  decides only STRONG vs FAINT tint of that colour (faint = the same token at
  reduced opacity, never a new hex). One helper, `pacingTone`, returns
  direction + strength, and every consumer — Verdict, PaceBar, PacingDevCell,
  the board's chips, the reserve rows, Daily's day cells — reads it; the tokens reach code only through `lib/palette.ts` and the
  `text-/bg-ahead|behind` utilities (2026-10-19, user decision).
- **Daily opens on today** (2026-12-24): three cards (spend, revenue, ROAS —
  `RangeCard`), the calendar (or Bars, or Table) with a side panel holding the
  picked day, Needs attention and each platform's last uploaded date, then the
  ONE pace board (`PacingBoard`), Move money and the month's extra costs. Every
  number is the month's `buildRangeModel`. The "last reported day" tiles are
  gone. It keeps the `budget_month` comment anchor.
- **Needs attention is DERIVED, never estimated** (`buildAttention`,
  `lib/budget-attention.ts`). Every figure is the board's own row — deviation,
  projection, needed per day; the only arithmetic added is a run-rate over the
  days the platform has REPORTED (never the calendar) and the projected
  reserve draw, which is the `reserveUsed` rule applied to the rows'
  projections. Four kinds, in this order: a projected reserve overshoot,
  stated as the AMOUNT at month end (user decision — no run-out date);
  platforms at least `PACING_WARN_THRESHOLD` off pace, largest dollar gap
  first; spend
  on a platform the plan gives nothing; planned platforms more than
  `STALE_AFTER_DAYS` (2) behind the freshest upload. Empty for a final month
  and for one that has not begun. It is DATA — the page and
  the MCP phrase each item, so the rule and its wording cannot drift.
- **Daily judges a day ONLY on the platforms that have UPLOADED it**
  (`buildDayGrid` / `buildDayDetail`, `lib/budget-daily.ts`, read off the
  model's per-day maps — nothing is queried or expanded there). The clock is
  the RAW last uploaded day per platform, NOT the month-level "a finished
  month is final" rule: a platform that hasn't uploaded a day contributes
  neither its plan nor a $0 to it, and a day nobody uploaded is "not
  reported" — never zero, never −100%, in a finished month too. Cells are
  tinted through `pacingTone` only (direction × strong/faint) with the
  magnitude printed — never a gradient.
- **Daily's day panel is ONE table — Planned · Spent · vs plan** (2026-12-06,
  user decisions): the day, each platform and each of its stages share the
  three columns, named once; the ONLY percentage is over/under plan (size is
  the bar, never a share-of-day figure). Platforms are by VOLUME
  (`buildDayDetail`: reported ones by spend, then the ones still to report by
  plan); a platform's stages stay in funnel order and are always listed. A day
  STILL TO BE SPENT (`DayCell.upcoming`: nothing reported, today or later)
  shows the PLAN — the day's own planned amount, never a catch-up figure —
  for the day, every platform and every stage, in the panel and in its
  calendar cell; only a PAST unreported day reads "not reported". A calendar
  cell past +999% reads ">999%" (four digits don't fit a phone's cell; the
  day's panel and the cell's spoken label carry the figure).
- **The review survives in the MCP only** (`get_budget_review`,
  `buildMonthReview`, `lib/budget-review.ts`; user decision 2026-12-24). It
  judges CLOSED months only, against TWO baselines: the FINAL plan and the FIRST
  plan on record (`planRevisionStats`). A month revised on its last day scores
  perfectly against its final plan, so neither baseline may be dropped.
- **Move money posts the MOVE, never the plan** (`moveBudgetMoney`): the
  server re-reads the stored plan, applies it (`applyPlanMove`,
  `lib/budget-move.ts`) and saves through `saveBudgetMonth` — so
  `replaceBudgetMonth` stays the one writer, the revision lands in the same
  transaction, and a stale tab cannot overwrite a colleague's edit. A
  transfer, never a re-plan: the total and every other line are untouched,
  and money leaves and arrives in proportion to the platform's objective
  buckets (`splitByWeights`, cents-exact). It has the same "Keep past days"
  switch, ON by default, and works on a day-by-day month (2026-12-24). The
  preview (`previewMove`) is the board's own `neededPerDay`, before and after
  — not a new estimate.
- **The allocation check is the board's Table view (`group=objective`)** on
  Daily — the same `buildRangeBoard` rows regrouped, never a second derivation.
- **Daily has no `FilterShell`**: `dayview`, `board`, `rank`, `group` and the
  platform filter are remembered without URL params (`useRememberedViews`).
  `?month=` and `?day=` are the shareable state. Extra costs HAS a
  `FilterShell` (status · platform · paid from · month).
- Budget's objective axis is `BUDGET_OBJECTIVES` (buckets), applied at every
  layer and never re-listed.
- **Spend vs results is PLATFORM-REPORTED (2026-11-14, user decision).** The
  board's Results figures (ROAS · CPA · purchases, every platform and
  bucket row, plus three table columns) and the day panel's
  results read `conversions` / `conversion_value` off the SAME scan and the SAME raw
  rows as the spend (`budgetPacingSeries` — still two scans, still no
  exclusion filter), summed through each row's OWN `through`, so CPA's two
  sides cover the same days. Ratios come from component sums through ONE
  helper (`resultFigures`, `combineResults` for a regroup or a total), and a
  part that doesn't report a field leaves BOTH sides of that ratio. NULL ≠ 0:
  an unreported field is a dash, never zero. Conversion value is USD (the
  dashboards' ROAS convention). **Never compared with store revenue** (the
  2026-08 Reconciliation decision stands), **no per-platform targets and no
  verdict colour** — ahead blue / behind amber mean PACING here. The store's ROAS stays the
  brand headline on the range card.

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Sparse audience snapshots

<!-- was CLAUDE.md L426–442 -->

*Retired 2026-11-14 (user decision): the Audience page, its table and `audience.manage` were deleted; this section is history only.*

- **Sparse audience snapshots: carry forward, never interpolate (2026-09).**
  `audience_snapshots` holds only the days somebody actually MEASURED an
  audience, so every reader in `lib/audience.ts` follows four rules that are
  deliberate, not gaps to be filled: (1) between measurements the last known
  size carries forward as a STEP — a ramp would invent numbers nobody took;
  (2) before a pair's first snapshot the size is UNKNOWN (`—`), never 0 — an
  unmeasured audience is not an empty one; (3) every displayed size carries its
  age, with ONE neutral threshold (`STALE_AFTER_DAYS = 7`) that says "old", not
  "bad" — v1 passes no judgment on size, and stores no target bands; (4)
  pressure (spend per 1,000 audience) counts ONLY days with a known audience and
  is computed as component sums (Σspend ÷ Σ(size/1000)), so an unknown day can
  never smuggle its spend into the ratio and a zero audience gives `null`, not
  Infinity. A range's early days are only knowable because
  `audienceSnapshotSeries` fetches the latest snapshot BEFORE the range as a
  seed — drop that query and the page silently reads "unknown" for a pair
  measured last month.


### The Budget module

<!-- was CLAUDE.md L1545–1890 -->

- **Budget module (2026-09, v2) — raw actuals BY DECISION.** Its own sidebar
  section of 4 pages (`/budget` Overview · `/budget/plan` · `/budget/pacing` ·
  `/budget/audience` — the Audience page was removed 2026-11-14, leaving three;
  `/budget/tracker` redirects to Pacing since 2026-10-19);
  Overview and Plan share `?month=` (nav links preserve it), Pacing takes a date
  range. The old **Daily** and **History** pages MERGED into Pacing and are
  permanent redirects to it (History asks for the last 12 months grouped by
  month) — don't reintroduce them. Monthly spend
  plan (USD, platform → objective) vs actual and ONE monthly revenue target
  (SAR) vs store actuals, paced along a **plan curve** (the day-weight curve;
  user-facing text says "plan curve" — only non-1 day
  weights stored in `budget_day_weights`; no-overrides ≡ v1 linear, unit-pinned;
  ONE curve for spend AND revenue; projection = actual ÷ elapsed curve
  fraction) plus a **reserve** (`budget_targets.reserve_spend_usd`, part of the
  total and carved out of it, deliberately OUTSIDE the curve; "used" = Σ
  platforms max(0, actual − plan), the platform-level rule — see the 2026-10-17
  entry; it was the sum of unplanned combos until then).
  Standing decisions: actual spend deliberately applies **NO exclusion
  filtering** anywhere in Budget (raw `performance_records` totals, per-day
  included — budget totals may differ from dashboards; never "fix" this);
  revenue = store FACTS as a monthly total only (no breakdown; claimed-vs-real
  lives on Reconciliation); the USD↔SAR toggle is display-only (localStorage)
  but ROAS is ALWAYS computed through the per-brand `accounts.usd_to_sar_rate`
  (default 3.77). The Tracker table's unplanned rows must reconcile the actual
  total to the raw month total exactly (harness-pinned on the query). A period
  past its side's horizon renders as an em-dash (unknown ≠ 0). Pacing VERDICTS
  (Overview's hero cards and its pace board) are current-month-only; the
  **Pacing page** is a date range. Deviations everywhere are coloured by
  DIRECTION — ahead blue, behind amber, strong past the magnitude threshold
  and faint inside it (2026-10-19; warn-tinted by |magnitude| until then) —
  never green/red. Permission
  `budget.manage`; audit `budget.update`. Migrations 0035 + 0036 (additive).
  **Plan modes (curve | daily, 0048) — see PLAN MODES below; every
  plan-to-date number goes through the unified plan series.**
  - **The Plan tab is planning-only (2026-09).** `/budget/plan` carries intent
    and nothing else. The Actual, Pacing, Variance and Variance % columns and
    the "unplanned" ghost rows were REMOVED in 2026-09; plan-vs-actual lives on
    Overview and the Pacing page. `getBudgetMonth()` still returns
    `actualSpendByCombo` for its other callers — don't reshape it; the Plan
    page just ignores it.
    - **VIEW MODE IS VISUAL (2026-10-17, user decision: the table was "flimsy,
      mostly useless").** The Platform/objective · Planned · % share DataTable
      and its CSV are GONE (Download sheet covers export). Top to bottom: the
      targets strip (Total budget · Revenue target · Reserve amount + % of
      total · "Implied ROAS target <x>× at <rate>" — revenue target ÷
      (ALLOCATED spend × rate), the Overview's `roasFigures` reading, so the
      pages agree; a daily month shows its stored target ROAS in that slot,
      which is the same number by construction); a COMPOSITION BAR — one
      stacked bar of the total, planned platforms in `ALL_PLATFORMS` order in
      their `PLATFORM_COLOR` tokens, the reserve LAST as a dashed outline (the
      Overview hero bar's reserve-tail grammar), a segment under 6% keeping its
      colour but dropping its inline label, a wrapping legend (dot · name ·
      amount · % of total) and an aria-label saying the split in words;
      read-only PLATFORM CARDS in the editor's own 2×2 grid and geometry (so
      "Edit plan" turns the same cards into inputs — and while that draft
      differs from the loaded plan, or carries a revision note, the editor
      mounts `UnsavedChangesGuard`, so a sidebar click or tab close asks
      before dropping it; R-013, 2026-11) — dot + name, amount and %
      of total, a mini stacked bar of the objectives (shades of the platform's OWN
      colour, 100/60/35/20% in objective order — never series hues, which
      collided with the other platforms' identity colours; UI audit R-064),
      one row per planned objective (name · amount · % of the platform);
      unplanned platforms are not shown; a daily month's cards show the
      derived monthly totals. The plan curve panel COLLAPSES to one line —
      "Plan curve · every day equal" (`CollapsibleSection`, still opens) —
      while every weight is 1, and shows as before when weighted; in edit mode
      it is always open. The `#platform-<key>` anchor ids stay on the cards
      (nothing links to them any more since the Overview rebuild; they cost
      nothing). The toolbar, empty state, Copy, Delete, Upload, Revisions,
      the note field, Discard/Save and the `key={month}` remount are
      unchanged.
  - **The Plan editor is a TOP-DOWN CASCADE (2026-09; reshaped 2026-10-17):
    targets → shares of the TOTAL (the reserve first, then the platforms) →
    objective shares → day curve.** Percentages are the PRIMARY input; amounts
    are derived cents-exactly from them (amounts stay editable and
    back-compute their share against a held parent — the TOTAL for the reserve
    and the platforms, the platform for its objectives). Storage is
    unchanged: `budget_targets.reserve_spend_usd` holds the reserve's derived
    amount and `budget_allocations.planned_spend` (USD) the derived platform ×
    objective amounts — SAVE stores the derived amounts, EDIT reconstructs the
    shares from them (`sharesFromStoredPlan`: total = Σ allocations + reserve,
    reserve share = reserve ÷ total, platform share = Σ its allocations ÷
    total, objective share = allocation ÷ platform) at full precision, so a
    round-trip is exact (unit-pinned, reserve included). Pure helpers in
    `lib/budget.ts`: `splitTotalByShares` (ONE `amountsFromShares` over the
    total with the reserve as the first share, so reserve and platforms round
    together), `sharesFromStoredPlan`, `sendRemainderToReserve`,
    `distributePlatformsEvenly`, `allocatableFromTotal`, `amountsFromShares`,
    `shareFromAmount`, `sharesComplete`, `normalizeShares`, `moveMoney` — plus
    the cents-exact `splitByWeights`/`distributeRemainder` they build on.
    (`reserveShare`/`reserveFromShare` remain for the upload dialog's reserve
    field.) Never re-derive this math per component. Targets carries "Total
    budget", "Revenue target" and a live read-only "Implied ROAS target" =
    revenue ÷ (allocated × rate), "—" until both are set.
  - **The RESERVE is part of the TOTAL, not on top of it (2026-09 framing).**
    `allocatable = total − reserve`; the reserve is money carved out and not yet
    allocated. Storage (`budget_targets.reserve_spend_usd`) is UNCHANGED, and it
    still sits OUTSIDE the plan curve — the curve paces the ALLOCATED plan
    only. "Used" is the platform-level rule (`reserveUsed`, 2026-10-17): spend
    beyond a platform's whole plan draws the reserve down; a planned platform
    spending in a different bucket is drift, not a draw.
    - **The reserve is ENTERED as a share (2026-10-17, user decision: "the
      reserve should be within the percentages").** It used to be typed as an
      amount BEFORE the percentages (type a reserve, then split what was
      left); now it is one share of the total beside the platforms — the
      FIRST row of "Split the budget", labelled "Reserve — held back, not
      paced", with the same share-%/USD pair a platform has, no objective rows,
      allowed to be 0. Changing the total rescales the reserve with everything
      else (the focus note says so); Move money's semantics are unchanged
      (reserve → platform, platform → platform, new money → platform; dollars
      move, other platforms' dollars untouched) and its result is mapped back
      onto shares of the new total at full precision.
  - **Save is BLOCKED below 100% (user decision).** Reserve share + platform
    shares must reach 100% of the TOTAL (2026-10-17; before that the
    platforms alone reached 100% of the allocatable) and every planned
    platform's objective shares must reach 100%; the header counter
    reads "<sum> of 100%" over reserve + platforms, the banner names each gap
    (naming the reserve: "Shares of the total: 70.0% (reserve 10.0% +
    platforms 60.0%) — 30.0% unassigned"), and THREE fixers close it in one
    click: "Distribute remaining evenly" spreads the gap across the ACTIVE
    platforms only (never the reserve), "Send the rest to reserve" puts the
    whole gap in the reserve (offered only when the reserve can absorb it —
    an over-assigned split it cannot give back is not offered), "Normalize to
    100%" scales reserve and platforms together. Money not yet committed
    belongs in the RESERVE, never in a gap. Rounding must never block —
    derived amounts are cents-exact.
    - **"100%" is 100% AT THE PRECISION THE INPUTS SHOW (2026-11-07, user
      decision).** `SHARE_EPSILON` was 0.005 — float dust only — while the
      share inputs display ONE decimal: a plan saved from dollar amounts
      reopens with shares like 46.1538% shown as "46.2", and a planner who
      retyped a share as displayed landed the sum a few hundredths off. The
      counter still rounded to "100.0% of 100%", the banner contradicted
      itself ("Shares of the total: 100.0% … — 0.1% over"), and Save stayed
      disabled with no visible gap — reported on the November 2026 plan. Now
      `SHARE_EPSILON` is 0.05, `sharesComplete` judges the EXACT sum (the 2dp
      `shareRemainder` would round a 0.046 gap up to the epsilon and refuse
      it) — the same number the counter rounds to one decimal, so the two
      always agree — and `amountsFromShares` NORMALISES a complete split onto
      its parent (each row's share of the shares' own sum), so 10 / 46.2 /
      43.846 over $13,000 places exactly $13,000, never $13,006: the typed
      total is the stored total. An INCOMPLETE split is still placed
      literally, so mid-edit 80% assigned still shows 80% of the money. The
      alternative — showing two decimals so the inputs match a 2dp gate — was
      declined: busier fields, and the editor would still refuse a plan that
      looks finished.
  - **Two mid-month operations, KEEP THEM DISTINCT.** Changing the total (or
    reserve) RESCALES everything through the current shares. "Move money"
    moves money: the source (the reserve or a platform) falls by the amount —
    or, for new money, the total grows by it — one platform's dollars rise by
    it, and every other platform's dollars are untouched (only their displayed shares move). Don't
    collapse them into one control — the difference is the whole point.
  - **Plan revisions (`budget_plan_revisions`, migration 0040, additive).**
    Every write that changes a plan — `saveBudgetMonth` (editor, sheet upload
    AND delete), `copyBudgetFromMonth`, `restorePlanRevision`,
    `convertPlanToCurve` — appends a jsonb snapshot of the plan AS IT STANDS
    AFTERWARDS, **inside the same transaction as the write**. Any new plan-write
    path must do the same, or the history silently gains a hole. A restore
    re-validates its snapshot through `planSchema` FIRST (a snapshot predating a
    vocabulary change fails loudly rather than half-applying) and is itself
    recorded as a revision, so restoring never loses the state it replaced.
    `copyBudgetFromLastMonth` was renamed `copyBudgetFromMonth({month, from})` —
    copy from ANY planned month, options from `plannedMonths()`.
  - **Budget has its OWN objective axis (2026-09) — `BUDGET_OBJECTIVES` in
    lib/budget.ts: Awareness · Activation · Retargeting · Other.**
    `toBudgetObjective(campaignObjective)` keeps the three mains and sweeps
    everything else (Sales, Prospecting, Special Case, anything added later)
    into **Other**. Campaign objectives OUTSIDE Budget are untouched. The bucket
    is applied at EVERY budget layer — `planSchema`, the Plan editor's pickers,
    actual-spend grouping (folded inside `db/queries/budget.ts`, so no consumer
    can forget), and revision restore, which folds legacy snapshots through
    `mergeAllocationsToBuckets` and SUMS rows that collapse together (an old
    Sales + Prospecting snapshot restores as one Other row instead of failing
    or colliding on the unique index). Migration **0041** (hand-written, DATA
    only) did the same fold to the stored rows — it stages the totals in a temp
    table, deletes, then re-inserts, because a data-modifying CTE doesn't order
    its DELETE against the outer INSERT and the unique index would abort.
    **Never re-list the buckets** — derive from `BUDGET_OBJECTIVES`.
  - **The allocation check lives on the Tracker's table view, `group=objective`
    (2026-10; it was a table of its own on Overview from 2026-09).** Objective
    subtotal → its platforms, an "unplanned" badge on a combo with no plan
    row, the table's own columns (Plan · Actual · Expected · Δ · Δ% ·
    Projection) — all `buildTrackerRows` output regrouped by
    `groupTrackerByObjective`, no second math path, no re-derived
    expectations; totals pinned, CSV for both groupings. The
    reconcile-to-raw-month-total invariant is the QUERY's and stays pinned by
    tests/db/budget.test.ts; the regroup is pinned to move money without losing
    it in lib/budget.test.ts. `components/budget/budget-allocation-check.tsx`
    and `TABLE_KEYS.BUDGET_ALLOCATION` were deleted (no stored prefs carried
    the key).
  - **Pacing is a DATE RANGE, not a month (2026-09).** URL-backed
    `from`/`to`/`groupBy`/`platforms`; group by Day / Week / Month (weeks are
    Sunday-start calendar weeks CLIPPED to the range); a platform multi-select
    that scopes BOTH actual and plan; metric Spend / Revenue / **ROAS**
    (on-plan ROAS = target-to-date ÷ (plan-to-date × rate)); an objective
    toggle that gives one series and one table block per bucket. **Revenue has
    no platform attribution anywhere in Budget** (that's Reconciliation), so a
    platform filter LOCKS the metric to Spend and the UI says why instead of
    hiding it. Plans are per MONTH, so a range takes each month's plan SERIES
    (curve-spread or daily cells) and stitches them (`stitchPlanByDay`);
    `budgetPlansForMonths(months)` is FOUR queries (one per plan table, incl.
    `budget_plan_days` since 0048) with an `inArray`, never one
    per month, and `budgetPacingSeries(from, to)` stays two scans (`max: 1`).
    The objective on a spend row is the campaign's CURRENT objective seen
    through the bucket lens, so reclassifying a campaign restates budget
    history. `budgetHistory()` was deleted — month grouping replaced it.
    - **PACING GOT ITS POINT BACK (2026-10-17, user decision: "visually rich
      but neat — where and when did we drift").** Three additions, nothing
      removed. (1) **A RANGE CARD** above the chart — the Overview's hero card
      (`Hero` / `HeroVerdict` / `anchorWords`, now in budget-shared) for the
      RANGE, following the active metric: the big number is the range's
      actual, "of <plan> planned for <range>", one `PaceBar` (track = the
      range's plan, fill = actual, tick = expected through COVERAGE, pale
      extension = projection) and the verdict line. Its numbers are the
      table's own totals — actual at the last known row, plan at the last row
      — with the expectation cut at the coverage DAY from the same stitched
      per-day plan the rows sum (equal to the totals row's plan-to-date under
      Day grouping; the honest number for a partial last Week/Month). The
      projection is actual ÷ (expected ÷ plan), only while the range's end
      lies past coverage; a fully covered range says "final for <range>"; a
      range with no plan shows the number and "no plan for this range"; a
      range that hasn't started shows the plan with a "planned" aside. ROAS
      is the ratio bar (0..max×1.15, tick = on-plan ROAS to date, both sides
      cut at the EARLIER of the two coverages).
      **[Superseded 2026-10-23 — see "Coverage on every surface" below.]**
      The spend side is now the BOARD's rows summed (each platform through
      its own day); "cut at the coverage DAY" above meant the LATEST
      platform's day, which read on-plan spend as behind whenever one upload
      lagged, and contradicted "a total is the SUM of its rows'
      expectations". ROAS's "earlier of the two" now includes every
      reporting platform's day. (2) **SPLIT BY: none ·
      platform · objective** (`?split=`, `PACING_SPLITS`, remembered through
      `persistKeys`) replaces the Totals / By objective toggle. Objective is
      the old breakdown unchanged; **platform** draws one series per platform
      in its `PLATFORM_COLOR`, each with its own dashed plan line from the
      stitched series' slice (`spendDays((pl) => pl === platform)` — never a
      curve expanded in the page), and one table block per platform in the
      objective blocks' shape — only platforms with a plan or spend in the
      range, in `ALL_PLATFORMS` order. **A platform split LOCKS the metric to
      Spend exactly like the platform filter** (same note, same disabled
      picker options): revenue has no platform attribution anywhere in
      Budget. (3) **A THIRD CHART SHAPE, DEVIATION** (`?shape=cumulative|
      period|deviation`, `PACING_SHAPES`, remembered): per-period actual −
      plan (since 2026-10-23 the plan EXPECTED of the period's covered
      days) as bars around a zero `ReferenceLine`, one bar series per split
      series, each BAR in its DIRECTION colour (ahead blue / behind amber)
      when ITS period's |deviation| ≥ `PACING_WARN_THRESHOLD` (through
      `pacingTone`) and the series colour otherwise; the tooltip shows actual, plan and the signed difference
      with %. A period past the side's coverage draws nothing (unknown ≠ 0);
      a period with no plan draws nothing and reads "—". ROAS has no
      per-period difference, so Deviation is DISABLED with a title saying why
      and ROAS on Deviation falls back to Cumulative. The table STAYS visible
      and unchanged in shape (it gained the platform blocks). The two params
      dodge keys other pages own (`split`, not `group`/`objectives`; `shape`,
      not `view`); there was no URL alias to keep — the old objective toggle
      was component state. Saved views were NOT enabled: the house Views
      control is a per-page tier-1 component (Ads · Library · Campaigns),
      so Pacing would need new UI, which the brief excluded.
    - **THE BOARD (2026-10-19, user decision — the Tracker merged in: "it
      should be richer, more informative … merge both pages").** Below the
      chart, for the RANGE (never month-only): one row per platform in scope
      — biggest plan first, unplanned last — with its stage rows beneath, in
      the Overview's grid grammar (label · bar · sparkline · figures; every
      bar starts at one x, every figure right-aligned in one fixed column at
      both levels), every bar a `PaceBar` with the projection extension, and
      two readings the Overview's board lacks: a SPARKLINE (the range's daily
      actual, solid, over its daily plan, dashed — the house `Sparkline` with
      its `compare` series on one shared y-scale, so a day over plan reads
      above the dashed line; empty past coverage; hidden below `sm`, where a
      phone-width bar has no room beside it) and NEEDED PER DAY ("needs
      $700/day": max(0, plan − actual) ÷ the days left after coverage — "—"
      once the range is covered, with no plan, or with nothing left). ONE
      MATH PATH: `buildRangeBoard` (lib/budget.ts) sums the SAME per-day maps
      the chart and the period table use — `buildSpendPerDay` /
      `buildPlanSpendPerDay`, keyed by total · objective · platform ·
      platform × objective — plan over the whole range, actual and expected
      through the platform's OWN coverage (`platformHorizons()`, which
      REPLACED the page's `dataHorizon()` read; the overall horizon is
      `latestCoverage` of it), deviation through `pacingDeviation`, projection
      = actual × plan ÷ expected while the range runs (`rangeProjection`);
      unit-pinned: for a single-month range the platform rows equal
      `buildTrackerRows`' for that month. A row that spent in a month it has
      NO plan for keeps its amounts and loses its verdict, projection and
      needed/day (`unplannedMonths`, the reason on hover) — the range card's
      own rule, so a six-month range with one planned month cannot read
      "+456%". The summary strip (N ahead · N on
      track · N behind, bucket rows — led by the word "Objectives", since the
      subtotals below are platforms (2026-12-14); the behind chip applies the off-pace
      filter and the counts ignore it) heads the board beside its title —
      no sentence under it. The RESERVE row (the platform-level `reserveUsed`)
      is read when the range sits inside ONE planned month — the range's
      actuals, in scope, against that month's reserve — and is a dash with
      the reason on hover otherwise (a judgment call: a multi-month reserve
      has no honest single figure). Spend only: revenue has no platform
      attribution, and the range card carries Revenue and ROAS. READINGS are
      whole dollars (`formatSpend`'s `whole`); the period table keeps its
      cents. **Board | Table** (`board`, remembered, Board default; the
      stored values are the Tracker's `bars` | `table`): the table is the
      Tracker's DataTable over the board's rows — Plan · Actual · Expected ·
      Δ · Δ% · Projection · Needed/day — grouped by platform or objective
      (`group`, remembered; the allocation check's reading with the unplanned
      badge, objective mode opening grouped by identity; an objective
      subtotal's anchor is the LATEST of its platforms' coverage), totals
      pinned, CSV in the display currency, `TABLE_KEYS.BUDGET_TRACKER` kept
      so remembered column choices survive. Row order `rank` (plan | offpace)
      and the tier-2 `buckets` / `offpace` filters moved here under the same
      stored keys (Pacing is no longer a zero-def page); the platform filter
      is the shared tier-1 one. The per-period table sits under the chart in
      a `CollapsibleSection` titled "Periods", CLOSED by default, with its own
      CSV and columns key. Page order: controls → range card → chart (+
      collapsed Periods) → board. `components/budget/pacing-board.tsx` draws
      it; `budget-pacing.tsx` feeds it.
  - **PACING COMPARES AGAINST DATA COVERAGE, NEVER THE CALENDAR (2026-10,
    standing decision — a user-reported bug).** "Planned so far" means
    "planned through the days THIS PLATFORM's data covers". Actuals end at the
    last upload; the calendar does not; comparing the two made every platform
    read ~a day behind every morning, and worse the longer an upload lagged.
    - The coverage read is `platformHorizons()` — MAX(date) per platform,
      account-scoped, **not** the status system's `spend > 0` freshness (that
      answers "is it still running"; a $0 day still COVERS). It REPLACES the
      pages' `dataHorizon()` call rather than adding one — the overall "data
      through" is just the latest of them (`latestCoverage`).
    - `makeCoverageDay` is the one rule (`coverageDayInMonth`): no data, or
      data that stops before the month → **0, so the row expects nothing and
      has no verdict — never "100% behind"**; a PAST month → the full month, so
      history is bit-identical to before (regression-pinned); a future month →
      0. Every pacing surface shares it: Pacing's board (both views),
      Overview's hero cards, chart and pace board.
    - **A total is the SUM of its rows' expectations**, not a second
      calculation over the whole plan — with coverage diverging those differ,
      and the one the cards add to is the honest one. The projection divides by
      the COVERAGE fraction (Σ expectations ÷ plan), so a lagging upload stops
      forecasting a shortfall that isn't there. Revenue paces against the STORE
      horizon (`REVENUE_COVERAGE_KEY`) — separate pipeline, separate coverage.
    - **"Planned for today" on Overview stayed CALENDAR-based** while it
      existed — "what does the plan put on today" is a different question and
      has an answer before today's data exists. The 2026-10 Overview rebuild
      removed that line; `elapsedDaysInMonth` keeps its calendar display uses
      ("Day 21 of 30", the chart's Today marker) and nothing else.
    - The header says what it counted through, and names any platform trailing
      the rest by more than a day ("TikTok data ends 2026-09-13"); every bar's
      aria-label speaks its OWN anchor.
  - **Tracker (`/budget/tracker`, 2026-09 → MERGED INTO PACING 2026-10-19,
    user decision: "if the tracker offers the same bar as the overview, why
    have it then?").** The route is a permanent redirect to `/budget/pacing`:
    `?month=` becomes that month's `from`/`to` (no month → Pacing's default,
    the current month) and every other param carries across verbatim, since
    Pacing reads the same keys — `board`, `rank`, `group`, `buckets`,
    `offpace`, stored preferences included. Its board, table view, summary
    strip and controls live on as PACING'S BOARD (below), range-based now;
    `buildTrackerRows` stays for the Overview; `PaceBar`, `Verdict`,
    `Amounts`, `CoverageLine` stay in budget-shared; the Budget nav lists four
    pages. The month-only rules it carried (the bar's four things, "a row
    with no plan gets no bar", the summary strip's counts, by-plan-size
    order) are the board's rules — see the Pacing entry.
  - **PLAN MODES (2026-09, migration 0048 additive) — a month is planned
    EITHER by the curve system OR by explicit day cells, ONE MODE AT A TIME.**
    `budget_targets.plan_mode` (`'curve'` | `'daily'`, app-side enum
    `PLAN_MODES`; DEFAULT `'curve'`, no backfill — no targets row = curve).
    - **curve** = everything above, UNCHANGED: the cascade editor, Move money,
      the day-weight calendar.
    - **daily** = `budget_plan_days` (day × platform × bucket, USD, sparse),
      landed ONLY by the sheet upload (and copy / restore of a daily plan). The
      revenue link is `budget_targets.target_roas` in the brand's ROAS
      convention (`roasThroughRate`: SAR revenue ÷ (USD spend × rate)), so
      revenue on day d = spend_d × ROAS × rate. A daily month's
      `plannedRevenueSar` is DERIVED at read time (cells × ROAS × the CURRENT
      rate — retroactive like every SAR figure here); the stored column is a
      write-time echo, never the truth.
    - **THE UNIFIED PLAN SERIES is the load-bearing abstraction.**
      `buildPlanSeries` (pure, lib/budget.ts) → per-day planned spend for any
      combo slice, per-day planned revenue, the month's pacing shape
      (`fraction`), plan-to-date and the projection;
      every consumer — server page or client component — builds it from the
      `getBudgetMonth()` payload it already holds (`planSeriesSourceOf`), so
      there is no second fetch (the test-only `planSeriesForMonth` wrapper was
      removed in W3-7; the DB tests compose the same two calls). **EVERY consumer of plan-to-date reads through
      it** — Tracker (`buildTrackerRows`), Pacing (`stitchPlanByDay` now
      stitches SERIES, so a range spanning a curve month and a daily month is
      honest), Overview's verdicts/projections/"planned today", the allocation
      check — and so will the phase-3 alert evaluator. **Never expand a curve
      (or read day cells) in a page again.** Curve months delegate to the old
      functions and are pinned BIT-IDENTICAL (`toBe`, not `toBeCloseTo`);
      daily months read their cells verbatim, their `fraction` is the cells'
      cumulative share (linear when the month plans nothing), and a slice's
      plan-to-date is its OWN cells — `spendToDate(plan, …)` ignores `plan` in
      daily mode, which is why callers keep passing the curve's number.
    - **ALLOCATIONS ARE DERIVED SUMS in daily mode.** `replaceBudgetMonth` is
      the ONE plan writer (save, upload, copy, restore, convert all land there)
      and it rewrites `budget_allocations` as `allocationsFromDays(days)` —
      never trusting the client, which sends `allocations: []` — so every
      monthly-total consumer (copy, revision summaries, Overview's cards)
      keeps working without knowing modes exist. It
      returns the plan AS WRITTEN; callers snapshot that. A daily write leaves
      the day weights UNTOUCHED (dormant); a curve write CLEARS the month's
      day cells (the prior revision keeps them).
    - **One mode at a time, enforced twice.** `savePlanSchema.source` PINS the
      mode (editor ⇒ curve, upload ⇒ daily), and `saveBudgetMonth` refuses an
      editor save onto a daily month. The Plan tab on a daily month renders
      the mode badge, read-only totals (platform → bucket), the daily bars
      (`PlanDayBars`, the curve editor's bars lifted into budget-shared — the
      curve itself stopped drawing them in the 2026-12 rebuild),
      Download sheet / "Upload new sheet…", and **"Switch to editor planning"**
      (`convertPlanToCurve`): the days COLLAPSE to their monthly sums, the
      curve resets to LINEAR (the dormant weights must not resurface), the
      ROAS becomes a plain SAR target at today's rate, mode → curve; the
      dialog says so, and the daily plan stays one restore away. No cascade,
      no Move money, no calendar on a daily month — **to edit it, re-upload.**
    - **Revisions carry the mode.** The snapshot gained `{ mode, days,
      targetRoas }`; legacy snapshots default to curve (which is what they
      were), and a restore re-applies the snapshot's mode. Copy of a DAILY
      month copies its days + mode (days past the destination's end dropped,
      allocations re-derived from the survivors) and the Copy dialog says so.
    - **SUPERSEDED (2026-09, user decision): "Start from shares" is GONE** —
      redundant since the editor's total-rescale. Copy is single-purpose
      again (replace with the source month's plan); the Plan page no longer
      fetches a seed month's plan, only its name for the empty state.
  - **THE SHEET (2026-09, day grain — SUPERSEDES 2d45cb3's monthly platform ×
    bucket template; there is ONE template).** Opened from a daily month's
    primary "Upload sheet", a curve month's ⋯ "Upload plan…", or the empty
    state (`budget.manage`), scoped to `?month=`. Rows: Day 1..N, then ONE Reserve
    row (one monthly USD amount, first value cell). Columns: `Day`, then one
    per platform × bucket headed "Instagram · Awareness (USD)" — DERIVED from
    `ALL_PLATFORMS` × `BUDGET_OBJECTIVES` (20 today) and the month's real
    length; never hand-list either axis (`lib/budget-plan-csv.ts`, pure).
    - **Prefilled from the plan series' source**: a daily month downloads its
      cells verbatim (generate → parse → generate is BYTE-EQUAL, pinned); a
      curve month downloads its allocations spread by the curve CENTS-EXACT
      (`splitByWeights`, so every column sums to its allocation and an
      unedited re-upload moves no cell) — seasonality already shaped.
    - **Parsing carries 2d45cb3's conventions**: the adapters' tolerant
      numerics (`csv/numeric.ts`), blank = 0 (since 2026-12-25 a wholly blank ROW
      is a day not planned), cell-named errors ("Row 4 ·
      Day 3 · Facebook · Activation"), unknown/duplicate row or column = ERROR
      (never dropped; columns match by NAME, any order, trimmed and
      case-insensitive; only `(USD)` is stripped, so a `(SAR)` column is
      unknown on purpose), short rows padded / long rows refused, absent
      Reserve row = 0 with a notice. The Day column must be EXACTLY 1..N once
      each (missing days listed as ranges). **Validation is FORM validation,
      deliberately NOT the E/S catalog** — that catalog is the ingestion
      pipelines' contract (stable codes, per-row reports, a spec); this is one
      person typing a plan into a grid.
    - **The dialog.** Revenue is DUAL-ENTRY — "Revenue target (SAR)" ⇄
      "Target ROAS", linked live through the sheet's planned spend and the
      brand rate (the reserve's USD ⇄ % pattern: only the typed field holds
      raw text, no caret fights). The ROAS is what's STORED (8 dp — at 4 a typed SAR 100,000 read
      back as 100,000.99), so the
      preview shows the target exactly as it will read back. Preview:
      per-platform × bucket monthly totals diffed against the current plan in
      the revisions drawer's language, the daily bars, the USD + SAR tripwire
      totals, the day cells changed, and — on a curve month — "This switches
      <Month> to day-by-day planning; the editor and curve become read-only
      for it." Confirm = `saveBudgetMonth({ mode: "daily", source: "upload",
      days, targetRoas, … })`, audited `op: "upload"`; the revision note
      pre-fills "Uploaded from file". papaparse is `import()`ed inside the
      file handler (not in the page's first load) and a `.xlsx` goes to
      `readSheetRows` instead — same parse layer, server-side, so the bundle
      never gains a workbook reader; a reader notice joins the plan's own
      notices above the preview; the preview needs
      `min-w-0` on its ancestor because `DialogContent` is a grid.

  - **DELETE PLAN (2026-09) — through the one writer, recoverable.** ⋯ menu,
    `budget.manage`. It is `saveBudgetMonth` with `source: "delete"` — an
    EMPTY full-replace (allocations [], cells cleared, revenue null, reserve 0,
    weights cleared, mode → curve, ROAS null), never a parallel DELETE. The
    schema refuses a "delete" that carries any plan, and a month with nothing
    to delete. Because it is the writer, it leaves a revision like every
    write, audited `op: "delete"`, note pre-filled "Plan deleted". **The
    safety story is Revisions**, so the confirm says "Deletes <Month>'s plan
    entirely. Recoverable — the previous plan stays in Revisions." — the house
    destructive dialog, NO type-to-confirm (that is for the unrecoverable
    cleanup tools). To keep that promise TRUE for plans that predate
    revisions (or whose latest revision no longer matches), the delete writes
    a "Before deletion" snapshot first, in the same transaction.
    `insertPlanRevision` stamps `clock_timestamp()`, not the column's `now()`:
    `now()` is the TRANSACTION's start, so those two revisions tied and the
    drawer's order was arbitrary. Restore round-trips a deleted daily month
    (mode, cells, ROAS) as well as a curve one — DB-pinned.
  - **THE STUDIO LAYOUT (2026-12-26).** Same functions, new places. Daily and
    Plan draw their own page header, so the page's actions sit beside its title;
    the month pill, filters and currency are the bar under it.
    - Plan: Copy a month · Download sheet · Upload a sheet · Delete plan ·
      **Edit plan** in the header; below `@4xl/main` all but Edit plan fold into
      the ⋯ menu. Editing puts its own bar under the month (note · Move money ·
      Discard · Save plan) with what blocks the save, and its fixes, beneath it.
    - Plan: targets beside the reserve and the extra costs, then ONE "Split by
      platform" card. In edit mode the first planned platform's stages start open
      (2026-12-27), the others open on demand, and an
      unfinished stage split is held open because it is what stops the save. A
      platform just switched on stays open, also once its split reaches 100%.
    - The day card is "How the money spreads over the month" (`CURVE_TITLE`).
    - The Revisions button is now a card at the foot of Plan (the history,
      above). A plan with no saved version says
      so in the card; no plan at all, no card.
    - Daily ends in one card: the reserve left, and the month's extra costs with
      their total, spent of planned.
    - Extra costs: Add cost is the header action; Costs / By month sits in the
      table's heading.
  - **THE PLAN TOOLBAR — the pattern for action-heavy tabs (2026-09, user-
    approved; its PLACEMENT is superseded by the Studio layout above).** `[rate inline edit] · [currency toggle] · [Revisions] ·
    [PRIMARY] · [⋯ More]`: settings stay tiny and inline, ONE primary per
    mode, Revisions always visible, everything rarer in the house
    DropdownMenu (keyboard-reachable; the destructive item uses the
    primitive's `variant="destructive"` after a separator).
    - Curve month: primary **Edit plan**; ⋯ = Upload plan… · Copy from
      month… · Download sheet · — · Delete plan.
    - Daily month: primary **Upload sheet**; ⋯ = Download sheet · Copy from
      month… · Switch to editor planning · — · Delete plan. The "Day by day"
      badge sits first in the bar — it describes the month, it isn't an action.
    - "Download sheet" is the same client-side template the dialog offers (a
      curve month downloads curve-expanded — useful standalone).
    - Primary + ⋯ are ONE inline group, so a phone wraps them together. Edit
      mode swaps the whole group for note · Discard · Save, as before.
    - The menu is `modal={false}`: its items open Dialogs, and a modal menu
      closing underneath one can leave the body's pointer lock behind.
    - The upload dialog is CONTROLLED (opened from three places) and remounted
      per opening (`key`) — that is its reset.
    - The empty state follows the same hierarchy: **Edit plan** (primary) ·
      "Copy <month>'s plan" (when an earlier plan exists) · Upload.

  - **THE OVERVIEW REBUILD (2026-10-17, user decision) — fewer, stronger
    elements; one chart; the pace board.** The page had grown four metric
    tiles, a verdict line, a reserve strip, a revenue strip that repeated the
    tiles, per-platform cards with two numbers and a dot, and an allocation
    table that was the Tracker's table transposed — and no chart. It is now,
    top to bottom: the month bar with the Tracker's own coverage line ("Day N
    of M · data through D", laggards named — `CoverageLine` /
    `CoverageLaggards` in budget-shared, shared with the Tracker's header;
    since R-118, 2026-11, it adds "· store through D" when the store's day
    differs and is the page's ONLY coverage statement — the footer
    `HorizonNote` is gone from a planned month, its standing rule "later days
    aren't zero" now in the header ⓘ);
    three HERO CARDS (Spend · Revenue · ROAS) each with a big number, a
    context line, ONE bullet bar — the Tracker's `PaceBar`, lifted into
    budget-shared and extended with a projection extension, a dashed reserve
    tail and a ratio scale rather than forked — and a verdict line; ONE
    cumulative chart (ChartShell + MetricPicker Spend | Revenue | ROAS; the
    actual line stops at the side's coverage, the plan is dashed, a dotted
    projection runs from the last actual point to the SAME month-end number
    the card prints, a Today marker shows the upload gap; "Open in Pacing"
    links the month's range); and THE PACE BOARD — `buildTrackerRows`'
    platform rows sorted most-off-pace first (`sortTrackerPlatforms(...,
    "offpace")`), each with its bucket rows, a platform row opening the
    Tracker filtered to it, and the Reserve as the last row (used of reserve,
    "past the reserve" when over). **[Superseded by the 2026-10-19 style
    pass: the board is ordered by plan (`sortTrackerPlatforms(…, "plan")`)
    and a platform row opens Pacing for the month, filtered to it — the
    Tracker merged into Pacing that day.]** **ROAS has equal billing** because the user
    may miss the whole spend or the whole revenue but must follow the ROAS
    target: target = revenue target ÷ (planned spend × rate) on a curve month,
    the stored target on a daily one (`roasFigures`); its bar is a 0..max×1.15
    axis with the target as the tick; projected ROAS = projected revenue ÷
    (projected spend × rate). Current month only for verdicts and projections;
    a past month's cards say "final for <Month>"; a future month shows plan /
    target with no fill and no verdict; a card with no plan shows the actual
    and "no plan" / "no target". **Every number is `buildTrackerRows`** (the
    hero total IS `t.total`, the projection IS `t.projectedSpend`;
    `projectedRevenue` and `reserveUsed` joined `TrackerData` for it) or the
    plan series (`cumulativeSums`, `cumulativeRoas`, `monthChartPoints` — pure,
    unit-tested); per-day actuals are `budgetPacingSeries(monthStart,
    monthEnd)` fetched in the page beside `getBudgetMonth` — no new scan. The
    rebuild also fixed a latent bug: the old page passed platform coverage
    WITHOUT the store key, so its revenue verdict was always null in the
    current month; the page now builds the same coverage map the Tracker does.
    (2026-10-17, PR 3: `Hero`, `HeroVerdict` and `anchorWords` MOVED from
    budget-overview.tsx into budget-shared.tsx so the Pacing page's range
    card is the same card; `HeroVerdict` speaks a `state: live | final |
    future` + `finalLabel` instead of the month's three clocks, and the
    Overview renders identically.)
    - **The reserve rule changed with it (user decision, 2026-10-17).** "Used"
      had been the sum of actual spend on platform × objective combos with no
      plan row. September's local data showed Facebook UNDER its plan yet
      "past the reserve", because its campaigns sat in a different objective
      bucket from the one planned. The new rule is platform-level —
      `reserveUsed(allocations, actualSpendByCombo)` = Σ platforms max(0,
      actual − planned) — and bucket-level mismatch is objective DRIFT, named
      as such on the Tracker ("Unplanned $X — no allocation for Other"; the
      Overview says "Unplanned $X · Other" since the 2026-10-19 style pass) and
      visible in the Tracker table's objective grouping. Everywhere "reserve
      used" shows reads the one helper: the Overview's reserve row and its
      spend card's "within reserve / over even with reserve" note, the
      Tracker footer ("Used $X — past the reserve"). `unplannedTotal` is still
      reported (it is the drift total) but no longer drives the reserve.
  - **THE STYLE PASS (2026-10-19, user decision) — "structure good, style
    bad".** The user's review of the rebuilt Overview and the visual Plan page
    produced two rules and one pass. The rules: **Show, don't label**
    (ux-standards.md — when a sign, a colour or a position already says it,
    the word is noise) and **verdicts are coloured by DIRECTION** (ahead a
    dedicated blue `--ahead`, behind the theme's warn amber `--behind`, on
    track muted; the magnitude threshold now decides only strong vs faint —
    "warn-tinted by |magnitude|" is retired). `pacingTone` returns
    `{ direction, strength }`; `toneText` / `toneFill` in budget-shared turn
    it into classes (faint = the token at 90%, never a new hex); the bars take
    the direction colour only PAST the threshold and the brand colour inside
    it, and a projection extension is judged on its own question (projected
    vs the whole plan). The Verdict is "+$1,590 (+17%)" / "−$1,844 (−61%)",
    the word kept in `sr-only` text and the hover; `PacingDevCell` is "+12%".
    The pass: the Overview's pace board is ordered BY PLAN SIZE (unplanned
    last — the Tracker's default, so the two pages agree), loses its header
    sentence, and is ONE grid with a fixed figures column (every bar starts
    at one x; verdict and amounts right-aligned at both levels; labels muted,
    amounts ink); the chart caption is gone (the legend says it); the hero
    context lines dropped the words the number carries ("of $18,000 + $2,000
    reserve" stays, "store revenue target" and "allocated" went; ROAS keeps
    "target" because a ratio has no "of"); the reserve row's explanation is
    an ⓘ and "past the reserve" reads "−$300" in amber; "Unplanned $X — no
    allocation for Other" is "Unplanned $X · Other" with the sentence on
    hover. On Plan: the sentences under Targets and Split the budget went,
    the implied-ROAS formula, the reserve's "held back, not paced" and the
    curve panel's description are ⓘ tooltips beside their labels, "of total"
    after a share went where position says it, and the composition bar lost
    its header line (the strip above states the total). **`InfoTip`
    (`components/ui/info-tip.tsx`) is the ⓘ**: the house Popover + `title`
    pattern (there is no tooltip primitive) — hover reads the title, click /
    Enter / Space opens the popover so a phone reaches it, Escape closes it.
    Tracker and Pacing changed only through the shared pieces. Two review
    fixes rode in the same PR: every READING on the Overview — board verdicts
    and amounts, the reserve and unplanned lines, the hero verdict lines — is
    whole dollars / whole SAR through `formatSpend`'s `whole` option (`sar0`
    for revenue), while the hero big numbers and the Plan page keep their
    cents because those are exact facts; and a verdict whose shown percent
    rounds to 0% reads "on track" (`paceReadsOnTrack` / `pctReadsZero`, the
    one judgment the Verdict and `PacingDevCell` share).
  - **Funnel audience (`/budget/audience`, 2026-09, migration 0042 additive).**
    *Retired 2026-11-14 (user decision): the Audience page, its table and
    `audience.manage` were deleted; this entry is history only.*
    Hand-measured audience sizes per funnel stage × platform, versus spend.
    **Stages DERIVE from `BUDGET_OBJECTIVES` minus "Other"** (`FUNNEL_STAGES` in
    `lib/audience.ts`) — Awareness/TOF · Activation/MOF · Retargeting/BOF; never
    re-list them. Permission `audience.manage` (NOT in the editor preset — the
    measuring chore and planning authority are different jobs); audited
    `audience.record`/`update`/`delete`. Spend is the module's RAW basis and
    comes from `budgetPacingSeries` — never add a second spend scan. USD only
    (no currency toggle: pressure is a ratio). See the Learned entry for the
    sparse-snapshot semantics, and tech-spec §5e.

### Coverage on every surface (W1-2…W1-4, 2026-10-23)

The system audit found the "behind every morning" bug back, on the page that
was supposed to have fixed it. Pacing's range card, chart and period table
expected the WHOLE plan through the LATEST platform's day — `latestCoverage`
of the per-platform read — so a platform whose upload lagged a week counted
its unreported days as $0: Instagram and TikTok, both exactly on plan, read
"−$700 (−16%)" on the card while both board rows and the Overview read on
track; with `platforms=tiktok` the card said −32% beside TikTok's own on-track
row (B-03). The range-card paragraph above ("expectation cut at the coverage
DAY") had documented the bug as the design, contradicting this file's own
invariant. Audience pressure had the same root (the global `dataHorizon()`).

Three more readings disagreed with the Overview for the same reason: the
Overview's ROAS card divided revenue through the store's last day by spend
through the ads' (a month exactly at 2.0× read 1.36×, −32% — B-04); a partial
last Week or Month was judged against its whole plan (on-plan October read
"29% behind" under Month grouping — B-05); and the board treated a finished
month as live, reading a platform that stopped on Sep 10 as "on track,
needs $100/day" for days already gone (B-14). The board's Table CSV also
wrote USD into a file named `…-sar.csv` (B-17).

The fix restores the rule rather than adding one. `coveredThrough` is
`coverageDayInMonth` as a date; `expectedPlanPerDay` keeps each platform's
plan only through its own day and re-sums totals and objectives from those
slices; the range card sums the board's rows; the chart's per-series lines
stop at each series' own day; the period table's "Pacing" column and the
Deviation bars compare with the expected map while "Plan-to-date" stays the
full plan as a figure; ROAS (Pacing's card and the Overview's card and chart
line) cuts at the earliest of the store's and every reporting platform's
day; Audience knows a pair's spend through its platform's day. Pinned by
rendered tests in `components/budget/budget-pacing.test.ts` (each failed on
the old code) and unit tests in `lib/budget.test.ts`.

Not changed: the period table's and chart's ROAS ROWS (cumulative revenue
over cumulative spend per bucket) still divide each side through its own
day on a partially covered last row — flagged, not decided.

### Spend vs results (2026-11-14)

The user's review of Budget as a marketing manager's tool found it answered
"are we spending the plan?" thoroughly and "is the money paying off?" not at
all: Snapchat read +78% over pace with nothing on the page about what that
spend bought. Decided in one batch, all recommendations: the source is what
the platforms report (store UTM orders and a side-by-side were offered and
declined, as was a revenue comparison, which Reconciliation scoped out in
2026-08); the figures are ROAS · CPA · purchases; they sit on the Pacing
board and its table, plus a new share-of-spend vs share-of-purchases panel;
no per-platform targets yet. `buildResultsPerDay` (same keys as
`buildSpendPerDay`, a key that never reported a field has no entry) feeds
`buildRangeBoard`, whose rows gained `results` and `resultsByObjective` (the
latter so the objective-grouped table reads drift combos the bars never
draw); `buildResultShares` takes both shares over REPORTING platforms only.
`get_budget` gained per-platform `results` from the same math. Results are
raw, like the spend, so they can differ from the Ads dashboards' default
view, which hides excluded rows; the board's ⓘ says so.

### Audience removed (2026-11-14)

By user decision the Budget **Audience** feature was deleted outright: the
`/budget/audience` page, `components/budget/audience-*.tsx`,
`app/actions/audience.ts`, `db/queries/audience.ts`, `validators/audience.ts`,
`lib/audience.ts`, and the `audience.manage` permission. The
`audience_snapshots` table was dropped by migration **0072** WITHOUT a backup —
the user's choice; the hand-measured sizes are gone. The old audit actions
`audience.record` / `audience.update` / `audience.delete` remain as LEGACY
labels in `lib/audit.ts` so old audit rows still render. `FUNNEL_STAGES` lives
in `lib/funnel-stages.ts` (it always did; `lib/audience.ts` only re-exported
it). Budget is three pages: Overview · Plan · Pacing.

### The restructure: Today · Daily · Analysis · Review · Plan (2026-11-14)

**The decision.** The user asked for Budget to be rebuilt completely around
the two people who use it: the specialist who spends the money every day, and
the manager who evaluates how it was spent. As many pages as that needs.
Decided in one batch: Audience goes, with its table and no backup (the
section above); in scope are a needs-attention list, months compared, a
preview on Move money, and a product dimension; plan accuracy is judged
against BOTH baselines — the final plan and the first plan on record; the
reserve alert states the AMOUNT the pace lands past the reserve at month end,
not a run-out date; and the whole series is built locally and shipped once.
The sidebar now reads **Today · Daily · Analysis · Review · Plan**. Three
pages became five, and "Budget is three pages: Overview · Plan · Pacing"
above was true for one commit.

**One math path first.** Before any page moved, the month-only math and the
range math were merged: `lib/budget-range.ts` `buildRangeModel` builds the
per-day maps, each platform's covered day, the board (`buildRangeBoard`), the
three cards (`RangeCardData`) and the reserve once, and every page and the
MCP read it. DELETED with it: `buildTrackerRows`, `monthChartPoints`,
`cumulativeSums`, `cumulativeRoas`, `monthRoasActuals`, `coverageSummary`,
the Overview component (`budget-overview.tsx`) and its second `PaceBoard`.
(`lib/budget.test.ts` keeps a test-local `buildTrackerRows` shim over the
model so the old month fixtures still pin the same numbers.) The shared hero
card moved to `components/budget/range-card.tsx` (`RangeCard`).

**Today (`/budget`, `budget-today.tsx`)** replaced the Overview: the three
cards for the month, **Needs attention** (`lib/budget-attention.ts`), a
"Last reported day" tile per platform, the one pace board (`PacingBoard`) and
**Move money**. It keeps the `budget_month` comment anchor. A month that has
begun with no upload in it still gets its stale lines; a started month with
no data says so rather than reading as zero.

**Daily (`/budget/days`, `budget-daily.tsx`, `lib/budget-daily.ts`)** is day
pacing — Calendar | Bars | Table (`dayview`), `?month=` and `?day=` in the
URL. Its first cut judged a day by the month-level coverage rule, so the last
two days of a finished month nobody had uploaded read −100%; the follow-up
commit made day cells read the RAW upload day ("not reported", never zero).
Table key `budget-daily`.

**Analysis (`/budget/analysis`)** is the Pacing page with a second lens,
remembered as `lens`. **Pacing**: the range card, the chart, the new
`charts/variance-waterfall.tsx` (expected through coverage → each platform's
over/under → actual), the new `charts/platform-multiples.tsx` (one small
chart per platform), the periods table and the pace board. **Results**
(`results-lens.tsx`): `charts/results-bubble.tsx` (spend against
platform-reported ROAS, sized by purchases), the share panel
(`result-shares.tsx`, now generic over rows) and a table — cut `by` platform
| objective | product (`buildResultRows`, which replaced the platform-only
`buildResultShares`). "Where the money works" moved from under the board to
this lens. The product cut is
`budgetProductSeries`, one more raw scan, fetched only when it is on screen.
Table key `budget-results`; the periods table keeps `budget-pacing` and the
board's table keeps the Tracker's `budget-tracker` (stored keys — renaming
either would orphan remembered column choices).

**Review (`/budget/review`, `budget-review.tsx`, `lib/budget-review.ts`)**:
months compared over 6, 12 or 24 months (`?months=`), Scorecard | Table
(`reviewview`). Per month: spend against the final AND the first plan, store
revenue and ROAS against target, the reserve used, how many times the plan
was saved; plus a "Plan changes" log across months (`listPlanRevisionLog` —
summaries only, the D14 rule). Only closed months are judged. Table key
`budget-review`.

**Move money from Today** (`lib/budget-move.ts`, `move-money-sheet.tsx`,
`moveBudgetMoney`): the page posts the move, the server applies it to the
stored plan and saves through `saveBudgetMonth`; the default note is "Moved
$X from <source> to <platform>". The sheet shows each affected platform's
needed-per-day before and after, from the board's own figure.

**Redirects.** `/budget/pacing` → `/budget/analysis` and `/budget/tracker` →
`/budget/analysis` (params carried verbatim; the Tracker's `?month=` still
becomes `from`/`to`); `/budget/daily` → `/budget/days`; `/budget/history` →
`/budget/review`. All permanent. `revalidateBudget` now revalidates
`/budget`, `/budget/plan`, `/budget/days`, `/budget/analysis` and
`/budget/review`.

**MCP.** `get_budget` reads `buildRangeModel` (the same keys, plus
per-platform `data_through`, `projected_month_end`, `needed_per_day`, and
`needs_attention`); `get_budget_review` is new and read-only;
`lib/mcp/coverage.ts` lists both under `budget`.

**Judgment calls.**
- Day cells use the five `pacingTone` tones (ahead/behind × strong/faint, on
  track muted) with the magnitude printed — not a gradient. The direction
  colours are a decision; a heat scale would have been a second palette.
- The Daily path is `/budget/days`, not `/budget/daily`: that address was a
  PERMANENT redirect to Pacing for a year, and browsers cache those — a page
  served there would be unreachable for anyone who had ever followed the old
  link.
- Today, Daily and Review have no `FilterShell`, so their view controls are
  remembered without URL params (`use-remembered-view.ts`, through
  `queueFilterPrefs`) rather than growing a filter bar to host one toggle.
- The Analysis component file is still `components/budget/budget-pacing.tsx`
  (and its test `budget-pacing.test.ts`): a rename would have been churn
  across the rendered tests for no user-visible gain.
- A revenue projection with no revenue target stays null, as it does on the
  range card — Today does not invent one.

**Not done.** The Plan editor's own Move-money dialog (inside edit mode) did
NOT gain the preview — only Today's sheet has it.

### The plan curve rebuilt: patterns, a painted calendar, special days (2026-12-05)

**Why.** The curve editor asked for abstract multipliers: pick a day, press
− / + in 0.5 steps, read "×3" and work out the money from a line under the
chart. Raising one day silently shrank the rest, there was no way to mark a
run of days at once, and only two presets existed. The user found it hard to
read and slow to set.

**What.** One panel, three ways in, ONE stored thing (the day weights,
unchanged — no migration):
- **Patterns** — `Paydays ×3` and `Weekends ×½` (Fri–Sat) are toggles that
  read as ON while every day they own carries their weight, and `Push dates…`
  sets a day range to ×1.5 / ×2 / ×3. Shared days go by priority (Paydays
  before Weekends); turning the earlier one off hands a shared day back to the
  later one's weight, and a day the user edited since keeps the edit.
- **The calendar** shows every day's MONEY (bare compact numbers — the unit is
  printed once, in the header's "Normal day ≈"); a brush (High ×2 · Normal ·
  Low ×½) paints on click, on Enter/Space, and on a MOUSE drag. On touch a
  drag scrolls the page, so a tap paints one day.
- **Special days** lists the days that differ, grouped into runs of equal
  weight, each with its per-day amount. Typing an amount solves for the
  weight (`weightForAmount`: planned·w ÷ (others + n·w) = amount) and snaps
  to the grid, so the figure shown afterwards is the one the plan carries.
  A row's × sends it back to normal.

Read-only, the panel is the calendar + the list; with every day equal it
still collapses to "Plan curve · every day equal". The bars left the curve
(the calendar's numbers are the same reading twice over); the daily-mode panel
keeps `PlanDayBars`.

**Decided with the user (2026-12-05):** patterns only — no smooth shapes
(Front-loaded / Ramp up would reopen as 31 unnamed rows, or need a stored
shape and a migration); no "Off" brush (×0 is below `WEIGHT_MIN`, a validator
and pacing decision for another day); amounts are typed in dollars and snap.

**Judgment calls.**
- The editor moved to its own file, `components/budget/plan-curve-editor.tsx`,
  and its pure half to `lib/budget-curve.ts` (unit-tested) — the plan editor
  was 2,173 lines.
- An amount box remounts whenever its figure moves (another day changed, a
  snap, the currency), so it never shows a stale amount — the first walk
  caught exactly that.
- Pattern priority is the array order rather than a field: two patterns, one
  overlap.

**MCP: not relevant** — no new data; `get_budget` already reads the plan
through `buildPlanSeries`, which this change does not touch.

### The rate moved to Configuration (2026-12-05)

The USD→SAR rate was editable inline on Plan (`budget.manage`) while Pricing
kept its own per version and SAR uploads used a constant. The user ruled one
rate for the whole system, in configuration: `setUsdToSarRate` moved to
`app/actions/account.ts` (`config.brands`, audited `account.rate_update`
before → after), the Plan bar's rate editor and every "at X SAR/USD" note
were removed, and the rate is read through `db/queries/fx.ts`.

### The plan curve, second pass: select days, type what they get (2026-12-05)

**Why.** The rebuild above shipped in the morning and the user rejected it the
same day: "Only 1.5x, 2x, 3x. Why? I should be able to customize it as much as
I want, and I should be able to read it as easy as I want." Three separate
tools (pattern toggles, a brush, `Push dates…`) each offered a handful of
fixed levels, and the 0.5 grid meant a typed amount landed NEAR what was typed.
None of those limits came from the database — they were editor rules.

**What.** One gesture, any number:
- **Select** — click a day, drag across days, shift-click a range, ⌘/ctrl-click
  to add, or a chip (Weekends · Fridays · Paydays · Last 7 days). A chip only
  SELECTS; it sets nothing. On touch a tap adds a day and a sideways drag on
  the strip takes a range (a vertical drag still scrolls the page).
- **Type** — three linked boxes for the selection: per-day amount, × normal,
  % of the month. Fill any one. `Even` gives every selected day the same;
  `Ramp` takes a first and a last value and fills between. `Day off` and
  `Back to normal` are one press.
- **Read** — a bar per day (Strip, the default) or a month grid (Calendar), one
  click apart; a dashed line marks a normal day, the weekend is shaded, an off
  day is hollow. `Special days` lists every run that differs, a ramp as ONE
  row (`$637 → $2,093`), with its share of the month; a row selects its days.

The limits went with the tools: `validateWeight` is 0–1000 with no grid, and
migration `budget_day_weight_precision` widens `budget_day_weights.weight`
from numeric(6,2) to numeric(12,6) so a typed $3,000 day is $3,000.00, not
$3,001 (additive — no row is rewritten). The amount is solved exactly: with
`O` the other days' weights and `A` the asked money,
`w = a · (O + A·O ÷ (planned − A)) ÷ planned`.

Removed: `CURVE_PATTERNS`, `CURVE_BRUSHES`, `togglePattern`, `Push dates…`,
`snapWeight`, `weightForAmount`.

**Decided with the user (2026-12-05, mockup + three questions):** Strip by
default with Calendar one click away; Day off and Ramp now, SAVED NAMED
PATTERNS later (not built); a day keeps its share when the monthly total
changes (no fixed-dollar pins). Offered as "decided unless you object" and not
objected to: typed amounts land exactly (the migration), the ×10 ceiling is
gone, the panel stays at the end of the Plan page.

**Refusals, each with its sentence.** Every day off; an amount that needs the
whole month selected (nothing left to take the money from); an amount above
the plan; a level past ×1,000. A refused entry reverts the box.

**Pacing with days off.** `curveFraction` already tolerated a zero day (daily
mode has them); an off day plans $0, Daily shows spend on it as a bare amount
(there is no plan to take a percentage of), and a projection stays null while
the elapsed fraction is 0. Unit-pinned in `lib/budget.test.ts`.

**Judgment calls.**
- The bounds are defined once in `lib/budget.ts` and re-exported by the
  validator — two copies had drifted before.
- ×1,000 and 6 decimals: enough for one day to carry a whole month against 30
  near-empty days. A typed day amount comes back within about planned × 5e-7 ÷
  the month's total weight — cent-exact below roughly $1M a month, about $1.55
  off at $99,999,999 (audit, 2026-12-06; the old line said cent-exact on any
  plan). The all-off check rounds weights to these 6 decimals before judging,
  as the save does.
- A month where every day shares one level is stored as `{}` — the same plan.
- A ramp is listed as one row only when ≥3 of its days differ from normal;
  otherwise two neighbouring special days read as a ramp nobody drew.
- The Strip / Calendar choice is NOT remembered: `lib/browser-storage.test.ts`
  forbids new localStorage use, and a saved preference is a column for a
  toggle. Raise it if it annoys.
- Paydays stays the 10th and 25th — the old pattern's days.
- Pressing the only selected day deselects it.
- Phone-width cells print bare figures (`312`, `1.7`); the unit is in the
  header once.

**MCP: not relevant** — no new data. `get_budget` reads the plan through
`buildPlanSeries`, which now also carries days off; no tool describes the
weight range.

### Daily's day panel: one table, and the plan on the days ahead (2026-12-06)

The user's report, on the panel beside the calendar: the lines read
"$505 of $290 +$214 (+74%)" and it was not clear what the percentage was;
platforms sat in a fixed order; and today (before its upload) said only "Not
reported yet", while a later day gave each platform as "not uploaded yet ·
$286 planned" with no stage breakdown — so the page could not answer "what
should I spend today?".

**What changed** (`DayPanel`, now its own file `components/budget/day-panel.tsx`;
`lib/budget-daily.ts`). The panel is a table with the columns named once —
Planned · Spent · vs plan — shared by a Total row, each platform and each of
its stages (a stage row now has its own difference; a single-stage platform
still lists its stage). Under each platform the house `PaceBar` draws the same
two figures: the track is the plan, the fill what was spent, the tick the
plan's end (so a fill past it is overspend; the direction colour appears only
past the 15% threshold). The bars share one scale through the new
`trackToPlan` prop, so the longest is the biggest platform and an unspent plan
still shows its size. `buildDayDetail` orders platforms by volume. While the
panel is narrower than 24rem the percentage sits under the amount, so names
never truncate on a phone. A day still to be spent is the
same table with the Planned column alone; the Spent and vs plan columns arrive
with the upload. `DayCell` gained `planAll` (the whole day's plan) and
`upcoming`; today's calendar cell shows its planned amount like the days after
it. In SAR the unit is printed once, in the table's header.

**Decided by the user:** "should spend" is the PLAN's amount for the day (not
a catch-up amount — Today's board carries that); one percentage only; today's
calendar cell reads like an upcoming day; the stage breakdown must be plain for
every platform.

**Judgment calls.**
- The partly-reported rule is unchanged: the Total row compares only the
  platforms that reported; the rest show their plan and "not uploaded yet".
- On a day still AHEAD a platform with nothing planned is left out (it was
  listed as "not uploaded yet"); today and past days still list it.
- The bar is the pace board's `PaceBar` extended, not a second bar — the
  mockup drew an outline and a grey on-track fill; the house bar's track, tick
  and brand-coloured on-track fill say the same thing in the board's grammar.
- The panel is a hand-rolled `<table>`, named in `HAND_ROLLED_OK`: its rows
  are grouped (platform · bar · stages · results), which `DataTable` has no
  shape for, and there is nothing to sort or hide.
- A month with nothing reported opens on TODAY when today is in it (it opened
  on the 1st).
- The results line names its figures ("12 purchases · 3.1× ROAS · $55.00 CPA").
- The month-to-date footer is a row of the same table ("Oct 1–14").

**MCP: not relevant** — presentation only; `get_budget` already reads the
same model, and no new figure exists.

### The rebuild: Daily · Plan · Extra costs (2026-12-24)

The user went through every Budget function one by one and asked for "a very
flexible and comprehensive budget module where we can plan and edit
accordingly, where we can add external expense and spread them across many days
or one day across one platform or many platform". What they decided:

- **Fewer pages.** Today and Daily overlapped, so they are one page. Analysis
  ("I'm not using it… most of it also repeated") and Review are gone, with their
  charts, the product cut and `listPlanRevisionLog`. The review's reading stays
  for their AI. The third page is Extra costs: every deal across months.
- **Freezing is a choice, not a rule.** The first draft froze past days always
  ("we cannot edit budget allocation in the past"); the user changed that:
  "it needs to be optional … the overall system needs to be very flexible".
- **No past results in the planner.** Last month's figures beside each
  platform were proposed and refused: "User can actually check another window".
- **Extra costs beside the plan.** Two designs were weighed: writing the cost
  into the plan, or keeping it apart and subtracting it at read time. The second
  won because a cost is edited, cancelled and re-paid long after the plan
  moved on, and undoing a write into a plan that has changed since can't be
  exact. The price is one rule to respect: read `netPlanOf`, not the stored plan.
- **Pace stays ad money.** A $1,000 influencer deal on TikTok would otherwise
  read as TikTok being ahead of plan, and hide an ad account that is behind.

Two traps met while building: switching "kept days" between planned and spent
grew the month by the difference until the switch was made lossless
(`rebaseOpen`), and a cost crossing into a month with no plan yet raised the
revenue target for half its money only — the untargeted days now take the
planned months' ROAS. Migration `0109_budget_extra_costs`, additive.

### Days not planned, and the commit from Pricing (2026-12-25)

Pricing's plan has real dates (12 Dec to 12 Jan), Budget thinks in months. The
user asked for the plan to land on its own days only, and for the system to ask
about the rest: "do you want the rest of January to be empty, or as it is right
now?" "Empty" needed a meaning Budget did not have, because a day at $0 reads
as a day off and makes every dollar spent on it an overshoot. Hence the third
state. Before this a blank sheet row meant 0; it now means not planned, and the
upload says so. Migration `pricing_plan_and_unplanned_days`, additive.

### Plan says what is left for ads (2026-12-29)

The user read "TikTok $15,385.73, of which $100.10 for extra costs" and could
not tell what it meant: they expected the platform's number to go down. The
page printed the stored plan and never the lowered figure Daily judges by.
Three mockups (`redesign/budget-plan-extra-costs/`); the user picked A, ad
money first, and asked for the funnel stages to be hidden unless switched on.
Nothing stored changed: no migration, and `netPlanOf` is still the one carve.

### A cost comes off the whole budget (2026-12-29, the same day)

Hours after the page above landed, the user looked at Klaviyo, a cost pointed
at the reserve, and said: "The reserve should only be for marketing ads, media
buying platforms. So the reserve should not be taken by the extra cost. Extra
cost is deducted from the whole budget, and then we are taking a reserve by
percentage, just like platforms." Spreading a cost by share had been recorded
as declined that morning; this reverses it and removes the picker ("Yes,
always"). While it was being built they added the second half: a cost that is
assigned to platforms, at 100% or any split, comes off those platforms'
budgets. So WHERE decides who pays, and the reserve is only ever touched for
its share of a cost with no platform. Asked first whether a named platform
should only label a cost, they had answered yes; their later, fuller statement
is the rule. Three mockups (`redesign/budget-costs-off-the-top/`): A said the
sum once at the top, B kept each row's own sum, C was a statement; the user
picked B. Existing rows follow the rule when READ (their stored picks are
ignored), so nothing was rewritten and there is no migration.
