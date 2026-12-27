import { brandRedirect } from "@/lib/brand-redirect";
import { brandHasCreatives, listCreatives, listAllAngles } from "@/db/queries/creatives";
import { listAngles } from "@/db/queries/angles";
import { ProductsAdmin } from "@/components/product/products-admin";
import { AnglesTable } from "@/components/angle/angles-table";
import { PageHeader } from "@/components/layout/page-header";
import { LIBRARY_TABS, passes } from "@/lib/page-gates";
import { countCreativesPerProduct, listProducts } from "@/db/queries/products";
import {
  getDefaultSummaryView,
  listSummaryViews,
} from "@/db/queries/summary-views";
import { can, requireAuth } from "@/lib/auth";
import { creativeListFiltersSchema } from "@/validators/creative";
import { LibraryHeader } from "@/components/creative/library-header";
import { LibraryFilterBar } from "@/components/creative/library-filter-bar";
import { LibraryCoverageStrip } from "@/components/creative/library-coverage-strip";
import { libraryCoverage } from "@/lib/library-coverage";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { CreativeGrid } from "@/components/creative/creative-grid";
import { CreativeTable } from "@/components/creative/creative-table";
import { CreativeStatusSummary } from "@/components/creative/creative-status-summary";
import { resolveFilterPrefs, resolveIncludeExcluded } from "@/db/queries/user-prefs";
import { VIEW_MARKER_PARAM } from "@/validators/user-prefs";
import { pickFirst } from "@/lib/url";
import { cn } from "@/lib/utils";
import { LibraryFirstUse } from "@/components/creative/library-first-use";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export const metadata = { title: "Library" };

/**
 * The Library's views. Creatives IS the page; Products and Angles — the
 * vocabulary-management surfaces relocated from Configuration in the 2026-09
 * IA pass — open from quiet buttons in the header, not tabs equal to it
 * (2.36, 2026-12), each behind the permission it always had. The landing-page
 * registry moved to the Landing pages page (2.33); `?tab=landing-pages`
 * follows it there.
 */
const TABS = LIBRARY_TABS; // lib/page-gates — the palette reads the same gates
type TabKey = (typeof TABS)[number]["key"];

export default async function CreativesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/library", "Library");
  if (refused) return refused;

  const params = await searchParams;
  const user = await requireAuth();

  const tabs = TABS.filter((t) => passes(t.perm, (p) => can(user, p)));
  const requestedTab = pickFirst(params.tab);
  if (requestedTab === "landing-pages") return brandRedirect("/landing-pages?tab=pages");
  const activeTab: TabKey = tabs.some((t) => t.key === requestedTab)
    ? (requestedTab as TabKey)
    : "creatives";

  // Products / Angles are self-contained admin surfaces — return before the
  // listing's queries so opening one doesn't pay for the creative list. Each
  // offers its own create (R-074) and names the way back to the creatives.
  if (activeTab !== "creatives") {
    const label = TABS.find((t) => t.key === activeTab)!.label;
    return (
      <PageShell>
        <PageHeader backLink={{ href: "/library", label: "Back to Library" }} title={label} />
        {activeTab === "products" && <ProductsAdmin />}
        {activeTab === "angles" && <AnglesTable rows={await listAngles()} />}
      </PageShell>
    );
  }

  // Bare /creatives (no params) lands on the caller's own default view, if set.
  if (Object.keys(params).length === 0) {
    const def = await getDefaultSummaryView(user.id, "creatives");
    if (def && def.query.trim().length > 0) {
      // The marker says "a saved view owns this state" — the remembered
      // filters below then no-op. (It is NOT `view`: here that's grid/table.)
      return brandRedirect(`/library?${def.query}&${VIEW_MARKER_PARAM}=${def.id}`);
    }
  }

  // The dropdown sources double as the pref resolver's vocabulary: a
  // remembered product or angle that was since deleted is dropped, not queried.
  const [products, allAngles] = await Promise.all([listProducts(), listAllAngles()]);

  // REMEMBERED FILTERS (migration 0049): URL wins, else this user's saved value
  // for this brand, else the page default — the date range's rule, generalized.
  // Suppressed while a saved view is applied, or once the URL states its
  // filters in full (`resolveFilterPrefs` checks both).
  const pref = await resolveFilterPrefs(
    [
      { key: "platforms" },
      { key: "statuses" },
      { key: "productIds", allow: products.map((p) => p.id) },
      { key: "types" },
      { key: "angles", allow: allAngles },
      { key: "priorities" },
      { key: "stages" },
    ],
    (key: string) => pickFirst(params[key]),
  );

  const parsed = creativeListFiltersSchema.parse({
    q: pickFirst(params.q),
    productIds: pref.productIds,
    types: pref.types,
    statuses: pref.statuses,
    priorities: pref.priorities,
    stages: pref.stages,
    platforms: pref.platforms,
    angles: pref.angles,
    sort: pickFirst(params.sort),
    view: pickFirst(params.view),
  });

  // Effective Excluded state: URL param wins, else the user's saved default.
  // Governs the 7-day / lifetime spend columns only (the list itself isn't an aggregate).
  const includeExcluded = await resolveIncludeExcluded(
    pickFirst(params.includeExcluded),
  );

  const [listResult, views, perProduct] = await Promise.all([
    listCreatives({
      q: parsed.q,
      productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
      types: parsed.types.length > 0 ? parsed.types : undefined,
      statuses: parsed.statuses.length > 0 ? parsed.statuses : undefined,
      priorities: parsed.priorities.length > 0 ? parsed.priorities : undefined,
      stages: parsed.stages.length > 0 ? parsed.stages : undefined,
      platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
      angles: parsed.angles.length > 0 ? parsed.angles : undefined,
      sort: parsed.sort,
      includeExcluded,
    }),
    listSummaryViews(user.id, "creatives"),
    countCreativesPerProduct(),
  ]);

  // Carry the active filter/sort into each detail link so the detail page's
  // prev/next pager walks this exact same sequence (and "back" returns here).
  const ctxParams = new URLSearchParams();
  const ctxEntries: Array<[string, string]> = [
    ["q", parsed.q ?? ""],
    ["productIds", parsed.productIds.join(",")],
    ["types", parsed.types.join(",")],
    ["statuses", parsed.statuses.join(",")],
    ["priorities", parsed.priorities.join(",")],
    ["stages", parsed.stages.join(",")],
    ["platforms", parsed.platforms.join(",")],
    ["angles", parsed.angles.join(",")],
    ["sort", parsed.sort],
    ["view", parsed.view],
    ["includeExcluded", includeExcluded ? "1" : ""],
  ];
  for (const [key, val] of ctxEntries) {
    if (val) ctxParams.set(key, val);
  }
  const listCtx = ctxParams.toString();

  // An empty listing over a brand with NO creatives is first use (R-018), not
  // "no match" — asked only when the listing is empty, so it costs nothing on
  // a normal visit.
  const firstUse =
    listResult.totalMatching === 0 && !(await brandHasCreatives()) ? (
      <LibraryFirstUse canCreate={can(user, "creative.create")} />
    ) : undefined;

  return (
    <PageShell>
      <LibraryHeader
        canCreate={can(user, "creative.create")}
        links={tabs
          .filter((t) => t.key !== "creatives")
          .map((t) => ({ href: `/library?tab=${t.key}`, label: t.label }))}
      />
      {/* The status facet beside the coverage (2026-12, list 2.6/2.7): both
          come from the listing's own rows, so they follow every filter. */}
      {listResult.breakdown.total > 0 && (
        <div
          className={cn(
            "grid grid-cols-1 gap-4",
            listResult.rows.length > 0 && "@4xl/main:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]",
          )}
        >
          <CreativeStatusSummary
            breakdown={listResult.breakdown}
            alone={listResult.rows.length === 0}
          />
          {listResult.rows.length > 0 && (
            <LibraryCoverageStrip
              coverage={libraryCoverage(listResult.rows, allAngles)}
              productIds={parsed.productIds}
            />
          )}
        </div>
      )}

      {/* The filters are a side panel beside the list on a wide page, the
          house bar and dialog below that (Studio, 2026-12-27). */}
      <LibraryFilterBar
        resolvedFilters={pref}
        products={products.map((p) => ({ ...p, creatives: perProduct.get(p.id) ?? 0 }))}
        angles={allAngles}
        includeExcluded={includeExcluded}
        views={views}
        currentUserId={user.id}
        isAdmin={user.role === "admin"}
      >
        {parsed.view === "table" ? (
          <CreativeTable
            rows={listResult.rows}
            listCtx={listCtx}
            total={listResult.breakdown.total}
            platforms={parsed.platforms}
            firstUse={firstUse}
          />
        ) : (
          <CreativeGrid
            rows={listResult.rows}
            listCtx={listCtx}
            total={listResult.breakdown.total}
            platforms={parsed.platforms}
            firstUse={firstUse}
          />
        )}
      </LibraryFilterBar>
    </PageShell>
  );
}
