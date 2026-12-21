import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { ParamSwitch } from "@/components/filters/param-switch";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import { angleRollup, angleByPlatform, typeRollup } from "@/db/queries/trends";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { AngleRollupTable } from "@/components/trends/angle-rollup-table";
import { AngleScatter } from "@/components/trends/angle-scatter";
import { AngleLeaderboard } from "@/components/charts/angle-leaderboard";
import { BreakdownTypes } from "@/components/trends/breakdown-types";
import {
  BREAKDOWN_VIEW_DEFAULT,
  breakdownViewSchema,
  dashboardFiltersSchema,
} from "@/validators/filters";
import { periodCaption } from "@/lib/period";
import { pickFirst } from "@/lib/url";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { AdDataGate } from "@/components/ui/no-ad-data-state";

export const dynamic = "force-dynamic";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Analyzers · Breakdown" };

const VIEW_OPTIONS = [
  { value: "angles", label: "Angles" },
  { value: "types", label: "Types" },
  { value: "products", label: "Products" },
] as const;

/**
 * Breakdown (2026-12, list 12; the old Angles and Types pages): where the
 * money goes and what it returns, cut by angle, creative type or product.
 * Filters: date, platform, product — Google left out, as on every
 * creative-level page.
 */
export default async function BreakdownPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const view = breakdownViewSchema.parse(pickFirst(params.view));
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
        title="Breakdown"
        info={
          view === "angles" ? (
            <>
              A creative counts toward every angle it carries. Too little = ROAS
              above the average angle&apos;s and a share of spend below it; too
              much = the reverse. Vs prev is {periodCaption(from, to)}.
            </>
          ) : view === "products" ? (
            <>
              Too little = ROAS above the average product&apos;s and a share of
              spend below it; too much = the reverse. Vs prev is{" "}
              {periodCaption(from, to)}.
            </>
          ) : undefined
        }
        rightSlot={
          // Phone only (R-049): the strip shows the range on desktop.
          <Badge variant="outline" className="text-ink-3 lg:hidden">
            {from} → {to}
          </Badge>
        }
      />

      <ParamSwitch
        param="view"
        label="By"
        options={VIEW_OPTIONS}
        value={view}
        defaultValue={BREAKDOWN_VIEW_DEFAULT}
        ariaLabel="Break the spend down by angle, creative type or product"
      />

      {view === "types" ? (
        <TypesView filters={filters} />
      ) : (
        <MixView
          filters={filters}
          dim={view === "angles" ? "angle" : "product"}
          productIds={Object.fromEntries(products.map((p) => [p.name, p.id]))}
        />
      )}
    </PageShell>
  );
}

type Filters = Parameters<typeof angleRollup>[0];

async function TypesView({ filters }: { filters: Filters }) {
  const [byType, byTypePlatform] = await Promise.all([
    typeRollup(filters, { byPlatform: false }),
    typeRollup(filters, { byPlatform: true }),
  ]);
  return <BreakdownTypes byType={byType} byTypePlatform={byTypePlatform} />;
}

/**
 * Angles and Products (list 12.5–12.17): the bubble chart (ROAS line at 1),
 * ONE ranked list with a platform switch that also says what we have too
 * much and too little of, and the table with its four readings. An angle or
 * product opens the Library filtered to it.
 */
async function MixView({
  filters,
  dim,
  productIds,
}: {
  filters: Filters;
  dim: "angle" | "product";
  productIds: Record<string, string>;
}) {
  const [rows, platformRows] = await Promise.all([
    angleRollup(filters, dim),
    angleByPlatform(filters, dim),
  ]);
  const noun = dim;
  const links =
    dim === "product"
      ? Object.fromEntries(
          rows.map((r) => {
            const id = productIds[r.angle];
            return [r.angle, id ? `/library?productIds=${encodeURIComponent(id)}` : "/library"];
          }),
        )
      : undefined;
  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <AngleScatter rows={rows} noun={noun} links={links} />
        <AngleLeaderboard
          rows={rows}
          platformRows={platformRows}
          limit={10}
          picker
          linked
          balance
          noun={noun}
          links={links}
        />
      </div>

      {/* Full rollup — sortable, with a column selector and four readings */}
      <AdDataGate>
        <AngleRollupTable rows={rows} noun={noun} links={links} />
      </AdDataGate>
    </>
  );
}
