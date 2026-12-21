import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import { angleRollup, angleByPlatform } from "@/db/queries/trends";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { AngleRollupTable } from "@/components/trends/angle-rollup-table";
import { AngleScatter } from "@/components/trends/angle-scatter";
import { AngleLeaderboard } from "@/components/charts/angle-leaderboard";
import { AnglePlatformCompare } from "@/components/trends/angle-platform-compare";
import { dashboardFiltersSchema } from "@/validators/filters";
import { periodCaption } from "@/lib/period";
import { pickFirst } from "@/lib/url";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { AdDataGate } from "@/components/ui/no-ad-data-state";

export const dynamic = "force-dynamic";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Analyzers · Angles" };

export default async function TrendsByAnglePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [products, angles] = await Promise.all([listProducts(), listAllAngles()]);
  // Remembered filters (D20): only the ones this page's queries apply.
  const applies = ["platforms", "productIds"] as const;
  const resolved = await resolveStripFilters(params, {
    keys: applies,
    platforms: PLATFORMS_WITH_CREATIVES,
    productIds: products.map((p) => p.id),
    angles,
  });
  const parsed = dashboardFiltersSchema.parse({
    from: pickFirst(params.from),
    to: pickFirst(params.to),
    productIds: resolved.productIds,
    platforms: resolved.platforms,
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

  const filters = {
    from,
    to,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
    includeExcluded,
  };

  const [rows, platformRows] = await Promise.all([
    angleRollup(filters),
    angleByPlatform(filters),
  ]);

  return (
    <PageShell
      filterStrip={
        <FilterStrip
          includeExcludedDefault={includeExcluded}
          products={products}
          angles={angles}
          defaultFrom={from}
          defaultTo={to}
          applies={applies}
          hideType
          hideAngles
          resolvedFilters={resolved}
          platformScope="creative"
        />
      }
    >
      <PageHeader
        eyebrow="Analyzers"
        title="Angles"
        info={
          <>
            A creative counts toward every angle it carries. Spend Δ is{" "}
            {periodCaption(from, to)}.
          </>
        }
        rightSlot={
          // Phone only (R-049): the strip shows the range on desktop.
          <Badge variant="outline" className="text-ink-3 lg:hidden">
            {from} → {to}
          </Badge>
        }
      />

      {/* Graphs: efficiency scatter + ranked leaderboard */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <AngleScatter rows={rows} />
        <AngleLeaderboard rows={rows} limit={10} picker linked />
      </div>

      {/* Platform comparison — top angles per channel for a chosen metric */}
      <AnglePlatformCompare rows={platformRows} />

      {/* Full rollup — sortable, with a column selector */}
      <AdDataGate>
        <AngleRollupTable rows={rows} />
      </AdDataGate>
    </PageShell>
  );
}
