import { Badge } from "@/components/ui/badge";
import { can, requireAuth } from "@/lib/auth";
import { LANDING_PAGES_TABS, passes } from "@/lib/page-gates";
import { PageTabs, type PageTab } from "@/components/layout/page-tabs";
import { LandingPagesTable as LandingPagesRegistry } from "@/components/landing-page/landing-pages-table";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { defaultDateRange } from "@/lib/date-presets";
import {
  resolveIncludeExcluded,
  resolvePreferredRange,
  resolveStripFilters,
} from "@/db/queries/user-prefs";
import {
  landingPageDaily,
  landingPageRollup,
  landingPageRowPeriods,
} from "@/db/queries/landing-page-performance";
import { parseLpRowKey } from "@/lib/landing-row-key";
import { listLandingPages } from "@/db/queries/landing-pages";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { LandingPagesView } from "@/components/trends/landing-pages-view";
import { dashboardFiltersSchema, rowSplitSchema } from "@/validators/filters";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { PRODUCT_PAGE_LABEL } from "@/lib/landing-code";
import { pickFirst } from "@/lib/url";

export const dynamic = "force-dynamic";

const TRAILING_DAYS_DEFAULT = 7; // every Ads page opens on the last 7 days (2026-12)

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Landing pages" };

/**
 * Landing pages (10.1, 2026-12 — was Analyzers → LPs at /trends/landing-pages,
 * which redirects here): ad performance by the landing page an ad sent
 * traffic to, and — on the All pages tab — the registry itself (add, edit,
 * delete while no ad used it), moved from the Library (2.33) so everything
 * about landing pages is in one place.
 * The ` @code` on an ad name picks a registered landing page at upload time;
 * every other ad reports under the product's own page, a row of its own.
 * Range, Excluded and the strip's filters resolve SERVER-side like every
 * Trends child; google is out of scope, like its siblings (user decision).
 */
export default async function LandingPagesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await requireAuth();

  // Results is open to every member; All pages to whoever may manage the
  // registry or upload ads (E023 sends uploaders there), read-only for the
  // latter — `LANDING_PAGES_TABS` is the one gate the palette reads too.
  const tabs: PageTab[] = LANDING_PAGES_TABS.filter((t) =>
    passes(t.perm, (p) => can(user, p)),
  ).map((t) => ({
    key: t.key,
    label: t.label,
    // Results links to the BARE route, so the remembered range applies.
    href: t.key === "results" ? "/landing-pages" : `/landing-pages?tab=${t.key}`,
  }));
  const showTabs = tabs.length > 1;

  if (showTabs && pickFirst(params.tab) === "pages") {
    // The registry needs no range and no filters: return before their queries.
    const [rows, productOptions] = await Promise.all([listLandingPages(), listProducts()]);
    return (
      <PageShell>
        <PageHeader title="Landing pages" />
        <PageTabs tabs={tabs} active="pages" />
        <LandingPagesRegistry
          rows={rows}
          // Every page sells one product: the dialog's picker.
          products={productOptions}
          canManage={can(user, "catalog.landing_pages")}
        />
      </PageShell>
    );
  }

  const [products, angles, registered] = await Promise.all([
    listProducts(),
    listAllAngles(),
    listLandingPages(),
  ]);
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
  const includeExcluded = await resolveIncludeExcluded(pickFirst(params.includeExcluded));

  // URL → the user's saved range (shared across the app) → the last 7 days.
  const range = await resolvePreferredRange(
    pickFirst(params.from),
    pickFirst(params.to),
    defaultDateRange(TRAILING_DAYS_DEFAULT),
  );
  const filters = {
    from: range.from,
    to: range.to,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
    types: parsed.types.length > 0 ? parsed.types : undefined,
    angles: parsed.angles.length > 0 ? parsed.angles : undefined,
    includeExcluded,
  };

  // "Break down by" (2026-12, list 18.17): the ONE open page row's periods.
  const split = rowSplitSchema.parse({ by: pickFirst(params.by), open: pickFirst(params.open) });
  const target = split.by ? parseLpRowKey(split.open) : null;

  const [byPage, byPlatform, daily, periods] = await Promise.all([
    landingPageRollup(filters),
    landingPageRollup(filters, { byPlatform: true }),
    landingPageDaily(filters),
    split.by && target ? landingPageRowPeriods(filters, target, split.by) : Promise.resolve([]),
  ]);

  return (
    <PageShell
      filterStrip={
        <FilterStrip
          includeExcludedDefault={includeExcluded}
          products={products}
          angles={angles}
          defaultFrom={range.from}
          defaultTo={range.to}
          applies={applies}
          resolvedFilters={resolved}
          platformScope="creative"
        />
      }
    >
      <PageHeader
        title="Landing pages"
        info={`Each product's own page (${PRODUCT_PAGE_LABEL}: its ads with no @code) beside the landing pages registered under it. A product with no landing page isn't listed. A page registered before pages had a product shows under "No product" until it gets one. Google is not included.`}
        rightSlot={
          // Phone only (R-049): the strip shows the range on desktop.
          <Badge variant="outline" className="text-ink-3 lg:hidden">
            {range.from} → {range.to}
          </Badge>
        }
      />

      {showTabs && <PageTabs tabs={tabs} active="results" />}

      <LandingPagesView
        byPage={byPage}
        byPlatform={byPlatform}
        daily={daily}
        from={range.from}
        to={range.to}
        landingPagesRegistered={registered.length > 0}
        split={
          split.by
            ? { by: split.by, open: target ? (split.open ?? null) : null, periods }
            : undefined
        }
      />
    </PageShell>
  );
}
