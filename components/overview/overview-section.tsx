import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  creativeDimensionSpend,
  creativeLeaderboard,
  dailyFunnelRates,
  filteredPlatformFirstDays,
  metricOverTime,
  productMix,
  angleMix,
  typeDimensionSpend,
  type BreakdownDimension,
  type ChangeDim,
  type CreativeDimensionSpend,
  type KpiFilters,
  type Kpis,
  type KpisWithDelta,
} from "@/db/queries/performance";
import {
  earliestOf,
  latestOf,
  platformHorizons,
  resolveEntityBounds,
  resolvePlatformBounds,
} from "@/db/queries/series-bounds";
import {
  statusFlowBreakdown,
  type StatusFlowScope,
} from "@/db/queries/creative-status";
import { getRatingConfig } from "@/db/queries/rating";
import { getFairTests } from "@/db/queries/fair-test";
import {
  rateBlock,
  rulesForScope,
  type Rating,
} from "@/lib/rating";
import {
  MetricOverTimeChart,
  type OverTimeKey,
} from "@/components/charts/metric-over-time";
import { TopCreativesTable } from "@/components/charts/top-creatives";
import { ProductMixDonut } from "@/components/charts/product-mix";
import { TypeMixBars } from "@/components/charts/type-mix-bars";
import { AngleLeaderboard } from "@/components/charts/angle-leaderboard";
import { StatusFlowGrid } from "@/components/overview/status-flow-grid";
import { Explain } from "@/components/explain/explain";
import { FunnelRates } from "@/components/overview/funnel-rates";
import { WhatChanged } from "@/components/overview/what-changed";
import { WhatChangedSkeleton } from "@/components/overview/dashboard-skeletons";
import {
  RatingMixBars,
  type RatingRow,
} from "@/components/charts/rating-mix-bars";
import { PLATFORM_COLOR, PLATFORM_LABEL, swatchColor } from "@/lib/palette";
import { AdDataGate } from "@/components/ui/no-ad-data-state";
import { dimensionNoun } from "@/lib/breakdown-level";
import { adNetwork, adSetPath, campaignPath } from "@/lib/campaign";
import { withDateRange } from "@/lib/url";


const CAMPAIGN_LINE_LIMIT = 6;

interface Props {
  /** Base filters from the URL (date / product / type / angle / excluded). */
  filters: KpiFilters;
  /** Over-time breakdown dimension: platform, or campaign when one platform
   *  is pinned. */
  dimension: BreakdownDimension;
  /** Pinned-platform name, shown beside "by campaign". */
  dimensionPlatform?: keyof typeof PLATFORM_LABEL;
  /** Explicit URL date range (raw, not resolved) — carried into creative
   *  links so the detail page opens on the same window. */
  rangeFrom?: string;
  rangeTo?: string;
  /** The page's ONE KPI fetch (`dashboardKpis`), shared with the tiles. */
  kpis: Promise<{ k: Kpis; kd: KpisWithDelta | null }>;
  /** What changed: its list level (`?dim=`) and order (`?changeSort=`). */
  changeDim: ChangeDim;
  changeSort: "worst" | "moved";
  /** Funnel's address on these dates; null for someone it is closed to. */
  funnelHref: string | null;
}


/**
 * The lower Overview block: a metric-over-time line chart (metric picker in
 * its header, broken down by platform — or campaign when pinned to one) with
 * the funnel rates beside it, a row of three mix graphs (Product donut · Type
 * composition · Angle leaderboard), What changed (2026-12: it replaced Top
 * movers and the Changes page), the status flow beside spend by rating, and
 * the top-creatives table.
 * Metric correlations left in 2026-12 (list 1.36).
 */
export async function OverviewSection({
  filters,
  dimension,
  dimensionPlatform,
  rangeFrom,
  rangeTo,
  kpis: kpisPromise,
  changeDim,
  changeSort,
  funnelHref,
}: Props) {
  const hasRange = Boolean(filters.from && filters.to);
  // A pinned platform breaks out one level deeper — by CAMPAIGN (the default)
  // or by AD SET. The charts only need "platform or a breakout" and its word.
  const breakout = dimension !== "platform";
  const chartDimension = breakout ? "campaign" : "platform";
  const breakoutNoun = dimension === "platform" ? undefined : dimensionNoun(dimension);
  // A breakout row's OWN PAGE (2026-11), on this range. The key is the ad
  // set's stored name — its address — or the campaign's name, which with the
  // pinned platform's network is the campaign's address. A platform has none.
  const pinnedNetwork = breakout ? adNetwork(filters.platforms?.[0] ?? "") : null;
  const breakoutHref = (key: string): string | undefined => {
    if (dimension === "campaign") return withDateRange(adSetPath(key), rangeFrom, rangeTo);
    if (dimension === "parent_campaign" && pinnedNetwork)
      return withDateRange(campaignPath(pinnedNetwork, key), rangeFrom, rangeTo);
    return undefined;
  };

  // Edge-fill bounds for the over-time chart, from TWO per-platform reads that
  // also give the grouped-total bounds (W2-3, 2026-10): the data horizon is the
  // latest platform horizon, and the filter set's first day the earliest
  // platform first day — same records, same conditions — so `dataHorizon()`
  // and `filteredFirstDay()` no longer run as queries of their own. The
  // ungrouped PLATFORM lines each trail to their own platform horizon
  // (campaign lines keep interior-only fill — a pinned breakout, not an entity
  // total). These resolve BEFORE metricOverTime, because they're its input.
  const [pHorizons, pFirst] = await Promise.all([
    platformHorizons(),
    filteredPlatformFirstDays(filters),
  ]);
  const platformEdges =
    dimension === "platform"
      ? resolvePlatformBounds({
          from: filters.from,
          to: filters.to,
          firstDays: pFirst,
          horizons: pHorizons,
        })
      : undefined;

  const [
    otRows,
    topRows,
    productMixRows,
    typeRows,
    angleMixRows,
    statusScopes,
    { k, kd },
    ratingConfig,
    ratingDimRows,
    fairTests,
    dailyRates,
  ] = await Promise.all([
    metricOverTime(filters, dimension, platformEdges),
    creativeLeaderboard(filters),
    productMix(filters),
    typeDimensionSpend(filters, dimension),
    angleMix(filters),
    hasRange
      ? statusFlowBreakdown(
          {
            from: filters.from!,
            to: filters.to!,
            productIds: filters.productIds,
            types: filters.types,
            angles: filters.angles,
            // It follows the platform filter and the Excluded switch like the
            // rest of the page (2026-12, list 1.31).
            platforms: filters.platforms,
            includeExcluded: filters.includeExcluded,
          },
          dimension,
          breakout && filters.platforms?.length === 1
            ? filters.platforms[0]
            : undefined,
        )
      : Promise.resolve([] as StatusFlowScope[]),
    kpisPromise,
    getRatingConfig(),
    // Spend by rating: the range's spend per (creative, platform / ad set /
    // campaign), bucketed by the creative's Rate there over the same dates
    // (its fair test: the minimum spend on 5+ days with spend, 2026-12).
    creativeDimensionSpend(filters, dimension),
    getFairTests(filters.from, filters.to, Boolean(filters.includeExcluded)),
    dailyFunnelRates(filters),
  ]);

  // Grouped-total edge bounds: trail to the account data horizon, lead from the
  // filter set's first-ever day (both clamped to the window).
  const otGroupBounds = resolveEntityBounds({
    from: filters.from,
    to: filters.to,
    firstEver: earliestOf(pFirst),
    horizon: latestOf(pHorizons),
  });

  // Order the over-time lines by total spend; cap campaign lines so the chart
  // stays legible. Platform lines are always all present platforms.
  const totals = new Map<string, number>();
  for (const r of otRows) totals.set(r.key, (totals.get(r.key) ?? 0) + r.spend);
  let orderedKeys = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (breakout) orderedKeys = orderedKeys.slice(0, CAMPAIGN_LINE_LIMIT);
  const keySet = new Set(orderedKeys);

  const keys: OverTimeKey[] = orderedKeys.map((k) => ({
    key: k,
    label:
      dimension === "platform"
        ? PLATFORM_LABEL[k as keyof typeof PLATFORM_LABEL] ?? k
        : k,
    color:
      dimension === "platform"
        ? PLATFORM_COLOR[k as keyof typeof PLATFORM_COLOR] ?? "var(--ink-3)"
        : swatchColor(k),
  }));
  const otFiltered =
    breakout ? otRows.filter((r) => keySet.has(r.key)) : otRows;

  // Type-mix rows: one per platform — or top campaigns when a platform is
  // pinned — ordered by total spend. The chart adds the emphasized "Overall"
  // row and computes the per-type percentages itself.
  const typeData = typeRows;
  const typeTotals = new Map<string, number>();
  for (const r of typeData) typeTotals.set(r.key, (typeTotals.get(r.key) ?? 0) + r.spend);
  let typeKeyOrder = [...typeTotals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (breakout) typeKeyOrder = typeKeyOrder.slice(0, CAMPAIGN_LINE_LIMIT);
  const typeSeries = typeKeyOrder.map((k) => ({
    key: k,
    label:
      dimension === "platform"
        ? PLATFORM_LABEL[k as keyof typeof PLATFORM_LABEL] ?? k
        : k,
    href: breakoutHref(k),
  }));
  const typeOverallLabel =
    breakout ? (dimensionPlatform ? PLATFORM_LABEL[dimensionPlatform] : undefined) ?? `All ${breakoutNoun}s` : "Overall";

  // Rating-mix rows: bucket each (creative, dimension) row's range spend by
  // the creative's fair-test Rate IN that platform / ad set / campaign. A
  // platform row uses that platform's rules; an ad set or campaign row the
  // pinned platform's when one is pinned (as the ad set page judges it), else
  // the brand default.
  const fairBlockFor = (row: CreativeDimensionSpend) =>
    dimension === "platform"
      ? fairTests.byPlatform.get(`${row.creativeId}|${row.entityId}`)
      : dimension === "campaign"
        ? fairTests.byAdSet.get(`${row.creativeId}|${row.entityId}`)
        : fairTests.byCampaign.get(`${row.creativeId}|${row.entityId}`);
  const pinnedPlatform =
    filters.platforms?.length === 1 ? filters.platforms[0]! : null;
  const ratingAgg = new Map<string, number>();
  for (const row of ratingDimRows) {
    const rules =
      dimension === "platform"
        ? rulesForScope(ratingConfig, row.key)
        : pinnedPlatform
          ? rulesForScope(ratingConfig, pinnedPlatform)
          : ratingConfig.default;
    const rating = rateBlock(fairBlockFor(row), rules);
    const aggKey = `${rating}|${row.key}`;
    ratingAgg.set(aggKey, (ratingAgg.get(aggKey) ?? 0) + row.spend);
  }
  const ratingRows: RatingRow[] = [...ratingAgg.entries()].map(([aggKey, spend]) => {
    const sep = aggKey.indexOf("|");
    return { rating: aggKey.slice(0, sep) as Rating, key: aggKey.slice(sep + 1), spend };
  });

  // Keys in order of range spend.
  const ratingTotals = new Map<string, number>();
  for (const r of ratingDimRows) ratingTotals.set(r.key, (ratingTotals.get(r.key) ?? 0) + r.spend);
  let ratingKeyOrder = [...ratingTotals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (breakout) ratingKeyOrder = ratingKeyOrder.slice(0, CAMPAIGN_LINE_LIMIT);
  const ratingSeries = ratingKeyOrder.map((k) => ({
    key: k,
    label:
      dimension === "platform"
        ? PLATFORM_LABEL[k as keyof typeof PLATFORM_LABEL] ?? k
        : k,
    href: breakoutHref(k),
  }));
  const statusHrefs: Record<string, string> = {};
  for (const sc of statusScopes) {
    const href = breakoutHref(sc.key);
    if (href) statusHrefs[sc.key] = href;
  }

  return (
    <section className="space-y-4">
      {/* Metric over time, the funnel's four rates beside it */}
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12">
        <div className="min-w-0 @4xl/main:col-span-8">
          <MetricOverTimeChart
            rows={otFiltered}
            keys={keys}
            dimension={chartDimension}
            breakoutNoun={breakoutNoun}
            dimensionPlatform={dimensionPlatform}
            fillFrom={otGroupBounds.fillFrom}
            fillTo={otGroupBounds.fillTo}
          />
        </div>
        <div className="min-w-0 @4xl/main:col-span-4">
          <FunnelRates k={k} kd={kd} daily={dailyRates} href={funnelHref} />
        </div>
      </div>

      {/* Three mix graphs in one row */}
      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-3">
        <Card className="h-full flex flex-col">
          <CardHeader>
            <CardTitle>Spend by product</CardTitle>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col">
            <ProductMixDonut rows={productMixRows} />
          </CardContent>
        </Card>
        <TypeMixBars
          rows={typeData}
          series={typeSeries}
          overallLabel={typeOverallLabel}
          dimension={chartDimension}
          breakoutNoun={breakoutNoun}
          dimensionPlatform={dimensionPlatform}
        />
        <AngleLeaderboard
          rows={angleMixRows}
          title={<Explain k="ads.spendByAngle">Spend by angle</Explain>}
        />
      </div>

      {/* What changed — against the window just before (list 1.16–1.26) */}
      {hasRange && (
        <Suspense fallback={<WhatChangedSkeleton />}>
          <WhatChanged
            filters={filters as KpiFilters & { from: string; to: string }}
            dim={changeDim}
            sort={changeSort}
            rangeFrom={rangeFrom}
            rangeTo={rangeTo}
          />
        </Suspense>
      )}

      {/* Status flow — one diagram per platform (Google aside), or per top
          campaign when a single platform is filtered — and spend by rating */}
      <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12">
        <div className="min-w-0 @4xl/main:col-span-7">
          <StatusFlowGrid
            scopes={statusScopes}
            dimension={chartDimension}
            breakoutNoun={breakoutNoun}
            hrefs={statusHrefs}
          />
        </div>
        <div className="min-w-0 @4xl/main:col-span-5">
          <RatingMixBars
            rows={ratingRows}
            series={ratingSeries}
            overallLabel={typeOverallLabel}
            dimension={chartDimension}
            breakoutNoun={breakoutNoun}
            dimensionPlatform={dimensionPlatform}
          />
        </div>
      </div>

      {/* Top creatives (title + ranking metric live in its own toolbar; the
          COLUMNS control is in the table's header row, like every table).
          On the page, not in a Card: the table's own frame is the card
          (R-075 — a frame in a frame cost a phone 32px of table). */}
      <AdDataGate>
        <TopCreativesTable rows={topRows} from={rangeFrom} to={rangeTo} />
      </AdDataGate>
    </section>
  );
}
