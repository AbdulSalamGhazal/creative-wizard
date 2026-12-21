import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import {
  dashboardKpis,
  type BreakdownDimension,
  type KpiFilters,
} from "@/db/queries/performance";
import { levelDimension, parseBreakdownLevel } from "@/lib/breakdown-level";
import { LevelSwitch } from "@/components/filters/level-switch";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { DashboardMetrics } from "@/components/overview/dashboard-metrics";
import { OverviewSection } from "@/components/overview/overview-section";
import {
  DashboardMetricsSkeleton,
  OverviewSectionSkeleton,
} from "@/components/overview/dashboard-skeletons";
import { FilterStrip } from "@/components/filters/filter-strip";
import {
  STRIP_FILTER_KEYS,
  changeDimSchema,
  changeSortSchema,
  dashboardFiltersSchema,
} from "@/validators/filters";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { pickFirst } from "@/lib/url";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;

// "Overview" since 2026-12 (user decision): the Dashboard and the Changes
// page merged — Changes' What changed list lives here now.
export const metadata = { title: "Overview" };

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [products, angles] = await Promise.all([listProducts(), listAllAngles()]);
  // Remembered filters (D20): URL → saved preference → nothing, per key.
  const resolved = await resolveStripFilters(params, {
    keys: STRIP_FILTER_KEYS,
    platforms: ALL_PLATFORMS,
    productIds: products.map((p) => p.id),
    angles,
  });
  const parsed = dashboardFiltersSchema.parse({
    from: pickFirst(params.from),
    to: pickFirst(params.to),
    productIds: resolved.productIds,
    platforms: resolved.platforms,
    types: resolved.types,
    angles: resolved.angles,
    includeExcluded: pickFirst(params.includeExcluded),
  });

  // Effective Excluded state: URL param wins, else the user's saved default.
  const includeExcluded = await resolveIncludeExcluded(
    pickFirst(params.includeExcluded),
  );

  const range = await resolvePreferredRange(
    pickFirst(params.from),
    pickFirst(params.to),
    defaultDateRange(TRAILING_DAYS_DEFAULT),
  );
  const from = range.from;
  const to = range.to;

  const filters: KpiFilters = {
    from,
    to,
    productIds: parsed.productIds,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    types: parsed.types.length > 0 ? parsed.types : undefined,
    angles: parsed.angles.length > 0 ? parsed.angles : undefined,
    includeExcluded,
  };

  // When the view is pinned to exactly ONE platform, the metric breakdowns
  // drill one level deeper within that platform — by CAMPAIGN (the default)
  // or by AD SET (`?level=adset`, the switch in the header). Otherwise they
  // break down by platform, and the level has nothing to say.
  const singlePlatform = parsed.platforms.length === 1 ? parsed.platforms[0] : null;
  const level = parseBreakdownLevel(pickFirst(params.level));
  const changeDim = changeDimSchema.parse(pickFirst(params.dim));
  const changeSort = changeSortSchema.parse(pickFirst(params.changeSort));
  const dimension: BreakdownDimension = singlePlatform ? levelDimension(level) : "platform";

  // The platforms' NAMES, never the stored keys ("instagram") — copy rule.
  const platformsBadge =
    parsed.platforms.length > 0
      ? parsed.platforms.map((p) => PLATFORM_LABEL[p]).join(", ")
      : "all platforms";

  // ONE KPI fetch for the tiles AND the funnel card (W2-3) — started here,
  // awaited by both sections.
  const kpis = dashboardKpis(filters);

  return (
    <PageShell
      filterStrip={
        <FilterStrip
          includeExcludedDefault={includeExcluded}
          products={products}
          angles={angles}
          defaultFrom={from}
          defaultTo={to}
          resolvedFilters={resolved}
        />
      }
    >
      <PageHeader
        title="Overview"
        rightSlot={
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {/* One platform picked → its breakdowns go one level deeper, and
                this says (and switches) which level. */}
            {singlePlatform && <LevelSwitch level={level} />}
            {/* Wraps on a phone: on one line it ran ~11px past a 375px frame.
                Phone only (R-049): on desktop the strip right above shows the
                range and platforms, and the Excluded toggle states itself. */}
            <Badge
              variant="outline"
              className="h-auto max-w-full whitespace-normal rounded-md text-left text-ink-3 lg:hidden"
            >
              {from} → {to} · {platformsBadge}
            </Badge>
          </div>
        }
      />

      {/* STREAMED (D11, 2026-10): the tiles need ~7 of the page's queries and
          render as soon as those are in; the overview (the rest) follows. Each
          holds its place with a skeleton of its own shape. The KPI pair was
          started above, so it is first in the connection's queue. */}
      <Suspense fallback={<DashboardMetricsSkeleton />}>
        <DashboardMetrics filters={filters} dimension={dimension} kpis={kpis} />
      </Suspense>

      <Suspense fallback={<OverviewSectionSkeleton />}>
        <OverviewSection
          filters={filters}
          dimension={dimension}
          dimensionLabel={singlePlatform ? PLATFORM_LABEL[singlePlatform] : undefined}
          rangeFrom={pickFirst(params.from)}
          rangeTo={pickFirst(params.to)}
          kpis={kpis}
          changeDim={changeDim}
          changeSort={changeSort}
        />
      </Suspense>
    </PageShell>
  );
}
