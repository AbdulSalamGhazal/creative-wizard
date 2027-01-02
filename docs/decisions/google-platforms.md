# Google and the platform metric set

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- Google is an ordinary platform; **its only special behaviour is its data
  SHAPE**. Identity, uploads and creatives take the standard path.
- The unavailable set is DECLARED ONCE in `FIELD_META.unavailableOn`; never
  hand-list the fields or the platform at a consumer.
- **NULL ≠ 0.** "Never measured" is not "measured zero", and only NULL keeps a
  row out of BOTH sides of a blended rate.
- Any ratio touching an unreported field **excludes those platforms from BOTH
  sides** (`lib/metrics.ts`), or a real 25% reads as 250%.
- `PLATFORMS_WITH_CREATIVES` scopes the surfaces that compare platforms on
  metrics google doesn't report; the FUNNEL surfaces exclude google WHOLESALE,
  rows and all, so the page tells one story.
- **Landing pages leave google out on BOTH sides (2026-12, user rule)** — the
  list and a landing page's own page (KPIs, chart, ad sets, creatives, and
  `get_landing_pages` with a code), so the two always agree.
- `lib/funnel-totals.ts` is the JS mirror of that guard, and mid-funnel sums
  stay NULLABLE all the way to the UI.

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Google — standard pipeline, reduced metrics

<!-- was CLAUDE.md L1966–2054 -->

- **GOOGLE (2026-09) — the STANDARD pipeline with a REDUCED metric set.**
  Google is a platform in `ALL_PLATFORMS` (lib/palette; `platformEnum` derives
  from it) and needed no migration for the vocabulary — `platform` is a
  varchar, not a PG enum. **Its only special behaviour is its DATA SHAPE.**
  Everything about identity, uploads and creatives is the ordinary path.
  - **SUPERSEDED (2026-09-20, a user decision): the system-creative design is
    GONE.** The original build stamped every google row with one app-owned
    "Google Ads" creative on a "Collection" product, ensured at validate and
    commit time, badged in the Library and protected from rename/delete. All of
    it is removed — `ensureGoogleCreative`, `db/queries/google.ts`,
    `lib/google.ts`, the `SystemBadge`, the action guards, the MCP `isSystem`
    field and the `synthesizeAbsent` pipeline hook (google was its only user).
    **`creatives.is_system` is now a DEAD COLUMN**, kept unread like
    `creatives.status` and `store_order_fields.show_in_table`; a later cleanup
    migration can drop the set together. Don't reintroduce reads. No prod row
    ever carried it (the count was 0), so no data path was needed.
  - **Uploads are standard.** A google export carries a **Creative** column and
    an **Ad group** column, prepared by the team before upload, and the
    ordinary errors ARE the interface: a missing column is **E010**, a blank
    identity cell **E042**/E021, an unregistered creative **E020**. Nothing is
    synthesized and there is no google-specific copy anywhere. The team creates
    and owns whatever creative(s) those rows name — one or many, their choice.
    Headers are assumed (`Day`/`Campaign`/`Ad group`/`Creative`/`Cost`/…) and
    admins re-map them per account like every other platform. Google takes NO
    `PLATFORM_TAG` (that stays IG/FB-only), and `platform_rating_rules` needs
    nothing seeded — rows are created on demand, so google uses
    `DEFAULT_RATING_RULES` until someone overrides them.
  - **The unavailable set is DECLARED ONCE**, in `FIELD_META.unavailableOn`
    (`csv/platforms/types.ts`): google reports no `landing_page_views`, no
    `add_to_cart`/`add_payment`, and no `video_views_*`. THREE behaviours
    derive from that one declaration — E010 skips those columns for google; the
    pipeline stores **NULL, not 0**; and `lib/metrics.ts` builds its ratio
    guard from it. Never hand-list the fields or the platform at a consumer.
    (The mapping admin greys those rows out and `addHeaderMapping` refuses
    them, so nobody maps a header the pipeline would ignore.)
  - **NULL ≠ 0 is the whole point.** "The platform never measured this" is not
    "the platform measured zero", and only NULL keeps a row out of BOTH sides
    of a blended rate. The v1.2 blank-CELL-reads-as-0 decision is untouched —
    that is the present-column path; this is the absent-COLUMN path.
  - **The ratio-poisoning guard (lib/metrics.ts).** SUM skips NULLs, so an
    unguarded blended ratio takes its numerator from every platform and its
    denominator from only the ones that measure it. `purchaseRate` is the sharp
    case: with google's conversions in the numerator and only instagram's
    add-payments in the denominator, a real 25% reads as 250%. So any fragment
    touching an unreported field **excludes those platforms from BOTH sides**
    (`voc`, `cvr`, `atcRate`, `apRate`, `purchaseRate`, `hookRate`, `holdRate`,
    `completeRate`), while the ratios google fully supports (CTR, CPM, CPC,
    CPA, ROAS, AOV) and every plain SUM include it normally. A google-SCOPED
    block renders those rates as "—" (both sides empty), which is correct.
    A total computed in the BROWSER from rows follows the same rule: the
    Campaigns list footer sums CvR's orders, like VOC's clicks, only over the
    rows that report LP views (`portfolio-table.tsx`; it summed every row's
    orders until 2026-12-05, so a Google row overstated the footer CvR).
    Pinned by `lib/metrics.test.ts` (shape) and `tests/db/google.test.ts` (the
    number, against the real query, with the inflated value asserted NOT to
    appear).
  - **Where google's DATA belongs — `PLATFORMS_WITH_CREATIVES`** (lib/palette =
    `ALL_PLATFORMS` minus google). The surfaces that compare platforms on
    metrics google doesn't report scope their platform set to it: **Ads**
    (`/summary` — no Google column group), **Compare**, **Breakdown (angles ·
    types · products) / Fatigue / LPs**, the Overview's **status flow**
    (2026-12) (LPs by a user decision, 2026-10-25 —
    its metrics are all google-reported, but it compares platforms like its
    siblings). This is a PLATFORM rule, not a creative one:
    a creative whose only spend is google's still appears on those surfaces,
    as an all-dash row, exactly like a creative that never ran there.
    **Ads' blended Total is scoped the same way** (user decision, 2026-12-06):
    its JOIN takes `PLATFORMS_WITH_CREATIVES`, not the user's selection, so the
    Total still sums hidden creative platforms but never google — and the Rate
    sort/filter, which read the Total, follow. The Total had counted google
    since June (612f9c89, "Total = all platforms always"); the September rule
    above never reached it, and its test checked the platform blocks only.
    **Compare's numbers are scoped the same way** (user decision,
    2026-12-13): `sideFilter` (lib/compare-side) reads "no platform picked" as
    `PLATFORMS_WITH_CREATIVES`, and the validator drops `google` from a side's
    platforms. Only the pickers had left it out, so an "All data" side, a
    creative-only side and their charts all counted google. The page says it
    (2026-12-14): an unpicked Platform reads "All except Google", an unfiltered
    side "All data except Google". An ad set's page
    hides Compare for a google ad set, as a campaign's does.
    **Brand/campaign granularity keeps google:** the Overview (its What changed included),
    Campaigns, Budget, Reconciliation. **Library shows everything**, google
    totals included.
  - **The FUNNEL surfaces exclude google WHOLESALE (a user decision).** Not
    just from the rates but from the rows: `/funnel`'s `whereFor` and the
    dashboard funnel-rates card both scope to `PLATFORMS_WITH_CREATIVES`, so
    google's purchases can't sit in the conversions column while its ATC column
    is empty — **all-or-nothing, so the page tells ONE story**. `/funnel` says
    so once, at the right of its header; the dashboard card in a title tooltip. The card's
    VOC/CvR were already google-free through the lib/metrics guard, so its
    CPM/CTR come from `Kpis.funnelCpm`/`funnelCtr` (two extra FILTER aggregates
    on the query that already runs — NOT a new round-trip) and
    `dailyFunnelRates` shares the scope, so the sparklines match the numbers
    above them.
  - **The /funnel page, step by step (2027-01, the user picked mockup A of
    `redesign/funnel/`).** It answers three questions in order: how big (the
    strip of stage counts), where people leave (the steps), which days (the
    chart and the day table). Rules:
    - **ONE scan feeds everything above the breakdown:** `funnelDays` returns
      component sums per day and platform; `lib/funnel-days.ts` adds them into
      the range, the dates compared with, each day and each platform. Never a
      second query for a figure those rows already hold.
    - **One percentage: the share that went on.** The loss is only ever a
      number of people ("Left here").
    - **A rate counts only records that carry BOTH its steps** (`funnelSteps`
      in `lib/metrics.ts`, `StepPairs` in JS). Before, a record without Add to
      cart still put its LP views under the ATC rate, and its conversions over
      a few Add payments: local data read CvR (AP) 226.7% where it is 80.1%.
      ATC rate, AP rate and CvR (AP) changed; VOC, CvR (LP), every count and
      every cost did not. The ? beside a rate says some uploads are out of it.
    - **A step a platform reports as zero on every day of a window while it has
      conversions is not reported** (`silentSteps`, judged per window): it
      leaves that step's count, rates and cost, here and in both breakdowns,
      and a note names the platform. The SQL takes the list as `silent`.
    - Cost per person sits under each stage, on the spend of the records that
      report it (`stageCost`).
    - A middle stage the uploads never report is LEFT OUT and its neighbours
      join (`drawnStages`); a note above the page names it.
    - **The dates compared with are `?against=`**: `before` (the previous
      period, always the default, never remembered), `weekday` (steps back
      whole weeks, so a Monday is read against a Monday), `none`, or any dates
      as `from..to`, before or after the range. They are picked in the
      system's own date picker (owner, 2027-01: never a second kind of
      picker). When the two sides hold a different number of days with
      results, counts are shown and compared PER DAY, and a note says so.
    - The ONE step whose rate fell most, relative (`biggestFall`), is amber and
      opens in the chart; "Mostly" names the platform with the largest
      arrivals × rate drop (`stepBlame`). None when nothing fell. Under 3% of
      the rate itself (`RATE_NOISE`) is noise: no fall, and its change is grey.
      "At the old rate" carries the people lost there through the later steps
      (`missedConversions`).
    - **The chart draws one rate on its own scale** with its day's volume
      beneath; never several rates on one axis. A range under 7 days is drawn
      inside the 14 days that end with it, or inside the list it was picked
      from (`?days=`), with A and B shaded.
    - A day nobody uploaded is a gap in the line and "No results" in the
      table, never zero. In the day table CvR (LP) is read against the same
      weekday a week before.
    - **A and B in the day table:** A makes that day the range (the saved
      range, like the date picker), B the dates compared with; Shift stretches
      to the day. A rate 10% under or over the listed days' own rate is shaded.
    - An empty range offers the last days that have results (`funnelLastDay`).
    - "Group by platform" on (default) shows platform rows, each opening to
      its campaigns/ad sets; off, the flat list. Both carry the change under
      each figure.
  - **JS-side rates obey the same rules.** `lib/funnel-totals.ts` is the JS
    mirror of the SQL guard and the ONE implementation: weighted via component
    sums, and a row that didn't report a side joins NEITHER side of that ratio,
    so a missing step renders "—" — never 0%, NaN% or ∞%. It backs `/funnel`'s
    pinned totals row and the creative-detail campaigns/platform table. For
    that to work the mid-funnel sums stay **NULLABLE all the way to the UI**
    (`CampaignFunnelRow`, `PlatformMixRow`) — coercing NULL→0 in a query mapper
    is what made a google-only page read "0.0%" instead of "—". The chart
    aggregators (`metric-over-time`, `creative-perf-line`,
    `campaign-creative-chart`) were already safe: they skip a point unless BOTH
    its value and its weight are numbers, which is the same guard by
    construction.
  **MCP inherits all of it** — `get_summary`/`get_funnel` reuse the guarded
  queries, and the shared CONVENTIONS string states the reduced-metric rule.
  See tech-spec §5g.
