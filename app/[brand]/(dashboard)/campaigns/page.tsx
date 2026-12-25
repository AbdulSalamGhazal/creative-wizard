import { Suspense } from "react";
import { int } from "@/lib/format";
import {
  portfolioAdSetsUnder,
  portfolioParentCampaignList,
  portfolioRowBreakdown,
  type PortfolioCampaignRow,
  type PortfolioFilters,
} from "@/db/queries/portfolio";
import { periodRows } from "@/components/portfolio/portfolio-breakdown";
import { CampaignViewSwitch } from "@/components/campaign/campaign-view-switch";
import { AddAdSetDialog } from "@/components/campaign/add-ad-set-dialog";
import { listParentCampaignOptions } from "@/db/queries/parent-campaign";
import { ParamSwitch } from "@/components/filters/param-switch";
import { PERIOD_BREAKDOWNS, breakdownOptions } from "@/lib/row-breakdown";
import { portfolioFiltersSchema } from "@/validators/portfolio";
import {
  resolvePreferredRange,
  resolveFilterPrefs,
  resolveIncludeExcluded,
  resolveTablePrefs,
} from "@/db/queries/user-prefs";
import { TABLE_KEYS, parseColumnList, resolveColumnPrefs } from "@/lib/table-columns";
import { VIEW_MARKER_PARAM, isSavedViewApplied } from "@/validators/user-prefs";
import { getDefaultSummaryView, listSummaryViews } from "@/db/queries/summary-views";
import { PARENT_CAMPAIGNS_VIEW_PAGE } from "@/lib/saved-view-href";
import { brandRedirect } from "@/lib/brand-redirect";
import { can, requireAuth } from "@/lib/auth";
import Link from "@/components/nav/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PortfolioFilterBar } from "@/components/portfolio/portfolio-filter-bar";
import { PortfolioTable } from "@/components/portfolio/portfolio-table";
// Column META comes from the NON-client module: a server component may import
// a client COMPONENT, never a VALUE out of a `"use client"` file (it would be
// a client-reference proxy here, and reading it throws at request time —
// invisible to typecheck and to `next build`).
import { PORTFOLIO_LEVELS } from "@/components/portfolio/portfolio-columns";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { FilterBarSkeleton } from "@/components/layout/page-skeletons";
import { pickFirst } from "@/lib/url";
import { defaultDateRange, todayIso } from "@/lib/date-presets";
import { ListHeading } from "@/components/creative/list-heading";
import { brandHasAdData } from "@/db/queries/creative-status";
import { AdDataGate } from "@/components/ui/no-ad-data-state";
import { Callout } from "@/components/ui/callout";
import { BudgetSetupDialog } from "@/components/campaign/budget-setup-dialog";
import { attachBudgets, campaignsNeedingBudgetSetup } from "@/db/queries/campaign-budget";
import { BUDGET_COLUMN_KEYS } from "@/components/portfolio/portfolio-columns";
import { AD_NETWORKS, AD_NETWORK_LABEL } from "@/lib/campaign";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
export const metadata = { title: "Campaigns" };

/**
 * Campaigns — one row per CAMPAIGN (a `parent_campaigns` row; 2026-11), its ad
 * sets rolled up: the level above the Ad sets list, drawn by the SAME table
 * and filter bar (`level="campaign"`). A campaign's numbers are the component
 * sums of its ad sets' records; it is active when any ad set is. A campaign
 * that has never run is listed too, so a just-registered one can be found.
 * Its saved views are its OWN (page key `parent_campaigns`) — the Ad sets
 * list keeps the stored key `campaigns`, and the two never mix.
 */
export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/campaigns", "Campaigns");
  if (refused) return refused;

  const params = await searchParams;
  const user = await requireAuth();
  const level = PORTFOLIO_LEVELS.campaign;

  // Bare /campaigns (no params) lands on the caller's own default view, if
  // set — the Ad sets list's rule, with this list's own page key.
  if (Object.keys(params).length === 0) {
    const def = await getDefaultSummaryView(user.id, PARENT_CAMPAIGNS_VIEW_PAGE);
    if (def && def.query.trim().length > 0) {
      // The marker says "a saved view owns this state" — the remembered
      // filters below then no-op (transient, so it never lands in a view).
      return brandRedirect(`/campaigns?${def.query}&${VIEW_MARKER_PARAM}=${def.id}`);
    }
  }

  const rawFrom = pickFirst(params.from);
  const rawTo = pickFirst(params.to);
  // REMEMBERED FILTERS: URL wins, else this user's saved value for this brand,
  // else the page default — the same three keys as the Ad sets list, so a
  // platform picked on one is the other's too.
  const pref = await resolveFilterPrefs(
    [{ key: "platforms" }, { key: "objectives" }, { key: "statuses" }],
    (key: string) => pickFirst(params[key]),
  );

  // COLUMNS: URL → applied saved view → this user's preference → the config's
  // own order. The view suppression reuses the filters' `sv` marker, so a view
  // owns everything its URL states.
  const tablePrefs = await resolveTablePrefs([TABLE_KEYS.PARENT_CAMPAIGNS]);
  const columns = resolveColumnPrefs({
    url: {
      hidden: parseColumnList(pickFirst(params.hide)),
      order: parseColumnList(pickFirst(params.order)),
    },
    viewApplied: isSavedViewApplied((key: string) => pickFirst(params[key])),
    pref: tablePrefs[TABLE_KEYS.PARENT_CAMPAIGNS],
    hideable: [...level.columnKeys],
    defaults: [...level.columnKeys],
    defaultHidden: level.defaultHidden,
  });

  const parsed = portfolioFiltersSchema.parse({
    from: rawFrom,
    to: rawTo,
    platforms: pref.platforms,
    objectives: pref.objectives,
    statuses: pref.statuses,
    q: pickFirst(params.q),
    budget: pickFirst(params.budget),
    includeExcluded: pickFirst(params.includeExcluded),
    sort: pickFirst(params.sort),
    dir: pickFirst(params.dir),
    hide: pickFirst(params.hide),
    order: pickFirst(params.order),
    show: pickFirst(params.show),
    by: pickFirst(params.by),
    open: pickFirst(params.open),
  });

  // Effective Excluded state: URL param wins, else the user's saved default.
  const includeExcluded = await resolveIncludeExcluded(pickFirst(params.includeExcluded));

  // Explicit URL range wins; otherwise the saved default; otherwise last-7 —
  // the house resolver every range page uses (W3-7).
  const { from, to } = await resolvePreferredRange(rawFrom, rawTo, defaultDateRange());

  const filters: PortfolioFilters = {
    from,
    to,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    objectives: parsed.objectives.length > 0 ? parsed.objectives : undefined,
    statuses: parsed.statuses.length > 0 ? parsed.statuses : undefined,
    q: parsed.q,
    includeExcluded,
    budget: parsed.budget,
  };

  const canCreate = can(user, "campaign.create");
  const [{ rows: listed, creativesTotal }, views, needingBudget, campaignChoices] = await Promise.all([
    portfolioParentCampaignList(filters),
    listSummaryViews(user.id, PARENT_CAMPAIGNS_VIEW_PAGE),
    campaignsNeedingBudgetSetup(),
    // The registry, for "New ad set" — only read for someone who can register.
    canCreate ? listParentCampaignOptions() : Promise.resolve([]),
  ]);
  // The Budget / Used columns (2026-12) are read only while one is shown.
  const campaigns = BUDGET_COLUMN_KEYS.some((k) => !columns.hidden.includes(k))
    ? await attachBudgets(listed, "campaign", { from, to }, todayIso())
    : listed;

  // "With ad sets" (2026-12, list 5.4–5.6, 5.13): every ad set of every listed
  // campaign, under it — read only in that view.
  const grouped = parsed.show === "grouped";
  const showBudget = BUDGET_COLUMN_KEYS.some((k) => !columns.hidden.includes(k));
  let childrenOf: Record<string, PortfolioCampaignRow[]> | undefined;
  if (grouped) {
    const listedAdSets = await portfolioAdSetsUnder(
      filters,
      campaigns.map((c) => c.campaignId),
    );
    const adSets = showBudget
      ? await attachBudgets(listedAdSets, "adset", { from, to }, todayIso())
      : listedAdSets;
    childrenOf = {};
    for (const a of adSets) (childrenOf[a.parentId] ??= []).push(a);
  }
  // "Break down by" (2026-12, list 18.16): the ONE open row's periods — a
  // campaign's, or (with ad sets shown) an ad set's.
  let breakdownRows: PortfolioCampaignRow[] = [];
  if (parsed.by && parsed.open) {
    const openCampaign = campaigns.find((c) => c.campaignId === parsed.open);
    const openAdSet = openCampaign
      ? undefined
      : Object.values(childrenOf ?? {}).flat().find((a) => a.campaignId === parsed.open);
    const openRow = openCampaign ?? openAdSet;
    if (openRow) {
      const periods = await portfolioRowBreakdown(
        filters,
        { level: openCampaign ? "campaign" : "adset", id: openRow.campaignId },
        parsed.by,
      );
      breakdownRows = periodRows(openRow, periods, parsed.by);
    }
  }

  // "Budget setup needed" (2026-12): the bulk setup, one dialog per network —
  // Google allows campaign budgets only, so it never shares a choice with Meta.
  const showingNeeded = parsed.budget === "needed";
  const canEditBudget = can(user, "campaign.edit");
  const neededByNetwork = AD_NETWORKS.map((n) => ({
    network: n,
    ids: campaigns.filter((c) => c.network === n && !c.budgetSetUp).map((c) => c.campaignId),
  })).filter((g) => g.ids.length > 0);
  const hasData = await brandHasAdData();
  const table = (
    <PortfolioTable
      heading={
        <ListHeading
          title="Campaigns"
          count={int(campaigns.length)}
          beside={<CampaignViewSwitch value={grouped ? "grouped" : "campaigns"} />}
        >
          <ParamSwitch
            param="by"
            label="Break down by"
            options={breakdownOptions(PERIOD_BREAKDOWNS)}
            value={parsed.by ?? "off"}
            defaultValue="off"
            ariaLabel="Break a row down by day, week or month"
          />
        </ListHeading>
      }
      // First use sits in the table's own card, so the view switch stays.
      empty={hasData ? undefined : <AdDataGate>{null}</AdDataGate>}
      level="campaign"
      rows={campaigns}
      creativesTotal={creativesTotal}
      sort={parsed.sort}
      dir={parsed.dir}
      hidden={columns.hidden}
      order={columns.order}
      childrenOf={childrenOf}
      breakdown={
        parsed.by
          ? { open: parsed.open ?? null, rows: breakdownRows, noun: `${parsed.by}s` }
          : undefined
      }
    />
  );

  return (
    <PageShell>
      <PageHeader
        title="Campaigns"
        rightSlot={
          canCreate ? (
            // The same two actions in every view of the page (2026-12).
            <div className="flex flex-wrap items-center gap-2">
              <AddAdSetDialog campaigns={campaignChoices} />
              <Button asChild>
                <Link href="/campaigns/new">
                  <Plus className="w-4 h-4" /> New campaign
                </Link>
              </Button>
            </div>
          ) : undefined
        }
      />

      <Suspense fallback={<FilterBarSkeleton />}>
        <PortfolioFilterBar
          level="campaign"
          resolvedFilters={pref}
          includeExcludedDefault={includeExcluded}
          defaultFrom={from}
          defaultTo={to}
          views={views}
          currentUserId={user.id}
          isAdmin={user.role === "admin"}
        />
      </Suspense>

      {needingBudget > 0 && !showingNeeded && (
        <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <span className="tabular-nums">{int(needingBudget)}</span> campaign
            {needingBudget === 1 ? " has" : "s have"} no budget setup — uploads refuse{" "}
            {needingBudget === 1 ? "it" : "them"}.
          </span>
          <Button asChild size="sm" variant="outline">
            <Link href="/campaigns?budget=needed">Show {needingBudget === 1 ? "it" : "them"}</Link>
          </Button>
        </Callout>
      )}
      {showingNeeded && canEditBudget && neededByNetwork.length > 0 && (
        <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
          <span>Set where each budget lives and its type, then upload again.</span>
          <span className="flex flex-wrap gap-2">
            {neededByNetwork.map((g) => (
              <BudgetSetupDialog
                key={g.network}
                ids={g.ids}
                networks={[g.network]}
                trigger={
                  <Button size="sm">
                    Set {neededByNetwork.length > 1 ? `${AD_NETWORK_LABEL[g.network]} ` : ""}
                    budget{g.ids.length === 1 ? "" : "s"} ({int(g.ids.length)})
                  </Button>
                }
              />
            ))}
          </span>
        </Callout>
      )}

      {/* A brand with no ad data yet still LISTS its registered campaigns —
          they are registered before the first upload, and must be findable.
          Only an empty list falls back to the first-use / filtered state. */}
      {table}
    </PageShell>
  );
}
