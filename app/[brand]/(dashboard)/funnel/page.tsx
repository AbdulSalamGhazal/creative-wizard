import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import {
  campaignFunnel,
  funnelDailyWithPrevious,
  funnelOverview,
  platformFunnel,
  platformCampaignFunnel,
} from "@/db/queries/funnel";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { FunnelRateTiles } from "@/components/funnel/funnel-rate-tiles";
import { FunnelStages } from "@/components/funnel/funnel-stages";
import { FunnelTrendChart } from "@/components/funnel/funnel-trend-chart";
import { PlatformFunnelComparison } from "@/components/funnel/platform-funnel-comparison";
import { CampaignFunnelTable } from "@/components/funnel/campaign-funnel-table";
import { dashboardFiltersSchema } from "@/validators/filters";
import { pickFirst } from "@/lib/url";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { AdDataGate } from "@/components/ui/no-ad-data-state";
import { BREAKDOWN_LEVEL_LABEL, parseBreakdownLevel } from "@/lib/breakdown-level";
import { LevelSwitch } from "@/components/filters/level-switch";
import { ParamSwitch } from "@/components/filters/param-switch";

export const dynamic = "force-dynamic";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Funnel" };

export default async function FunnelPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const [products, angles] = await Promise.all([listProducts(), listAllAngles()]);
  // Remembered filters (D20): only the ones this page's queries apply.
  // Type and Angles apply here too (2026-12).
  const applies = ["platforms", "productIds", "types", "angles"] as const;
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
  const filters = {
    from,
    to,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
    types: parsed.types.length > 0 ? parsed.types : undefined,
    angles: parsed.angles.length > 0 ? parsed.angles : undefined,
    includeExcluded,
  };

  // The live window's daily series and the prior window's overlay come from
  // ONE scan (`funnelDailyWithPrevious`), as do the overview's two totals.
  // ONE level for the page's two campaign-side tables (2026-11): by CAMPAIGN
  // (the default, the clean URL) or by AD SET (`?level=adset`).
  const level = parseBreakdownLevel(pickFirst(params.level));
  const noun = BREAKDOWN_LEVEL_LABEL[level].toLowerCase();
  // ONE table (2026-12, Ads list 9.22): grouped by platform (the platform
  // rows, each opening to its campaigns or ad sets) or the flat list. Only
  // the shown one is read.
  const grouped = pickFirst(params.group) !== "none";

  const [
    overview,
    campaigns,
    { current: daily, previous: dailyPrev },
    byPlatform,
    byPlatformCampaign,
  ] = await Promise.all([
    funnelOverview(filters),
    grouped ? Promise.resolve([]) : campaignFunnel(filters, level),
    funnelDailyWithPrevious(filters),
    grouped ? platformFunnel(filters) : Promise.resolve([]),
    grouped ? platformCampaignFunnel(filters, level) : Promise.resolve([]),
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
          resolvedFilters={resolved}
          platformScope="creative"
        />
      }
    >
      <PageHeader
        eyebrow="Main metrics"
        title="Funnel"
        rightSlot={
          // Phone only (R-049): the strip shows the range on desktop.
          <Badge variant="outline" className="text-ink-3 lg:hidden">
            {from} → {to}
          </Badge>
        }
      />

      {/* One quiet line, stated once for the whole page: every query here
          drops google (phase 2 — it reports no funnel steps, so including it
          would put its purchases in CvR while its ATC column stayed empty). */}
      <p className="text-xs text-ink-3">
        Google is excluded — it doesn&apos;t report funnel steps.
      </p>

      {/* Headline funnel rates in one row — dashboard "Funnel rates" style */}
      <FunnelRateTiles overview={overview} daily={daily} />

      <FunnelTrendChart points={daily} prevPoints={dailyPrev} />
      <FunnelStages totals={overview.current} compareTotals={overview.previous} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <h2 className="text-label text-ink-3">
            {grouped ? (
              <>
                By platform · {byPlatform.length} platform
                {byPlatform.length === 1 ? "" : "s"}
              </>
            ) : (
              <>
                By {noun} · {campaigns.length} {noun}
                {campaigns.length === 1 ? "" : "s"}
              </>
            )}
          </h2>
          {/* The two switches for the one table: platform rows or the flat
              list, and what a row (or a platform) holds. */}
          <div className="flex flex-wrap items-center gap-2">
            <ParamSwitch
              param="group"
              label="Group by platform"
              options={[
                { value: "platform", label: "On" },
                { value: "none", label: "Off" },
              ]}
              value={grouped ? "platform" : "none"}
              defaultValue="platform"
              ariaLabel="Group the rows by platform"
            />
            <LevelSwitch level={level} />
          </div>
        </div>
        <AdDataGate>
          {grouped ? (
            <PlatformFunnelComparison
              platforms={byPlatform}
              campaigns={byPlatformCampaign}
              level={level}
              from={from}
              to={to}
            />
          ) : (
            <CampaignFunnelTable rows={campaigns} from={from} to={to} level={level} />
          )}
        </AdDataGate>
      </div>
    </PageShell>
  );
}
