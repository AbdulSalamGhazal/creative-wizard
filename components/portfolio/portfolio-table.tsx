"use client";

import { useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS, encodeHiddenColumns } from "@/lib/table-columns";
import { useNavTransition } from "@/lib/nav-progress";
import { shallowParams } from "@/lib/shallow-url";
import { withDateRange } from "@/lib/url";
import { int, isoDate, pct, roas, usd } from "@/lib/format";
import { PLATFORM_LABEL } from "@/lib/palette";
import { PlatformLogo, PlatformName } from "@/components/platform/platform-logo";
import { CampaignStatusBadge } from "@/components/campaign/campaign-status-badge";
import { CAMPAIGN_STATUS_LABEL, CAMPAIGN_STATUS_ORDER } from "@/lib/campaign-status";
import {
  PORTFOLIO_LEVELS,
  type PortfolioLevel,
} from "@/components/portfolio/portfolio-columns";
import type { PortfolioCampaignRow } from "@/db/queries/portfolio";
import { isParentRow, portfolioBudgetTotals, portfolioTotals } from "@/components/portfolio/portfolio-totals";
import { adSetPath, campaignPath } from "@/lib/campaign";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { TotalLabel } from "@/components/ui/total-label";
import { cn } from "@/lib/utils";
import { Chip } from "@/components/ui/chip";
import {
  BUDGET_LEVEL_MEANING,
  BUDGET_LEVEL_SHORT,
  BUDGET_SETUP_NEEDED,
  BUDGET_TYPE_LABEL,
  UTILIZATION_BAND_LABEL,
  bandClass,
  utilizationBand,
  wholePct,
} from "@/lib/campaign-budget";

/**
 * The column META lives in a NON-client module (`portfolio-columns.ts`) because
 * the server page needs it too, and a server component cannot read a value out
 * of a `"use client"` module — it gets a client-reference proxy and throws at
 * request time. Re-exported here for the callers that already import it from
 * the table.
 */
export {
  CAMPAIGN_TABLE_COLUMNS,
  CAMPAIGN_COLUMN_KEYS,
} from "@/components/portfolio/portfolio-columns";

const DASH = "—";
/** The pinned name on a phone: capped so the other columns stay in reach. */
const PHONE_NAME = "max-sm:inline-block max-sm:max-w-[10rem] max-sm:truncate max-sm:align-bottom";
const fRatio = (v: number | null) => roas(v);


/** Where a row's page is: an ad set by its stored name, a campaign by network + name. */
const rowPath = (r: PortfolioCampaignRow): string =>
  isParentRow(r) ? campaignPath(r.network, r.campaign) : adSetPath(r.campaign);

/** The Budget and Used footers over a list that mixes daily and lifetime. */
function NoMixedTotal({ figure }: { figure: "Budget" | "Used" }) {
  return (
    <span className="inline-flex items-center gap-1">
      {DASH}
      <InfoTip label={`Why there is no ${figure} total`}>
        Daily and lifetime budgets don’t add up to one total.
      </InfoTip>
    </span>
  );
}

/**
 * ONE table, two levels (2026-11): `level="adset"` is one row per AD SET (a
 * `campaigns` row — the list this table has always been), `level="campaign"`
 * one row per CAMPAIGN (`PortfolioParentRow`: its ad sets rolled up). Same
 * columns, sort, totals and column control; the campaign level adds "Ad sets"
 * and lists every objective its ad sets carry.
 */
export function PortfolioTable({
  rows,
  creativesTotal,
  level = "adset",
  sort: serverSort = "spend",
  dir: serverDir = "desc",
  hidden = [],
  order = [],
  childrenOf,
  breakdown,
  heading,
  empty,
}: {
  rows: PortfolioCampaignRow[];
  /**
   * The creatives that ran across ALL the rows, each counted once — the
   * server's union. The column can't be added up: a creative in three ad sets
   * (or campaigns) is in three rows.
   */
  creativesTotal: number;
  level?: PortfolioLevel;
  sort?: string;
  dir?: "asc" | "desc";
  hidden?: string[];
  order?: string[];
  /**
   * "With ad sets" (2026-12, list 5.4–5.6): each campaign's ad sets, keyed by
   * the campaign's id — drawn under it, sorted like the campaigns.
   */
  childrenOf?: Record<string, PortfolioCampaignRow[]>;
  /**
   * "Break down by" (2026-12, list 18.16): on when set. `open` is the row
   * showing its split, `rows` that split (built server-side).
   */
  breakdown?: { open: string | null; rows: PortfolioCampaignRow[]; noun: string };
  /** The title row inside the table's card. */
  heading?: React.ReactNode;
  /** Replaces the filtered empty state — a brand with no ad data yet. */
  empty?: React.ReactNode;
}) {
  const meta = PORTFOLIO_LEVELS[level];
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const rangeFrom = searchParams.get("from");
  const rangeTo = searchParams.get("to");
  // The sort the URL states, read live: a sort click is SHALLOW (D12,
  // 2026-10) — DataTable re-sorts the rows it holds with the columns'
  // `sortValue`s, the same comparator the server render used, so the click
  // needs no server render (it used to re-run the page's queries).
  const sort = searchParams.get("sort") ?? serverSort;
  const urlDir = searchParams.get("dir");
  const dir: "asc" | "desc" =
    urlDir === "asc" || urlDir === "desc" ? urlDir : searchParams.has("sort") ? "desc" : serverDir;

  const [, startNav] = useNavTransition();
  const pushParams = (mut: (p: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams.toString());
    mut(next);
    startNav(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
  };

  /**
   * THE URL-BACKED SHAPE. Saved views snapshot the query string, so `hide` and
   * `order` must keep living there — a column change writes the URL (views stay
   * comparable, unchanged) AND the preference, which is what a later BARE visit
   * starts from. The hook holds no state here; the server already resolved
   * URL → view → preference → default and handed the answer in as `hidden`/
   * `order`.
   */
  const cols = useTableColumns({
    tableKey: level === "campaign" ? TABLE_KEYS.PARENT_CAMPAIGNS : TABLE_KEYS.CAMPAIGNS,
    hideable: meta.columnKeys,
    defaults: meta.columnKeys,
    // `hidden` arrives DECODED (the server resolved it with this set), so the
    // hook sees plain keys; the URL gets the encoded form below.
    defaultHidden: meta.defaultHidden,
    value: { hidden, order },
    onChange: (next) =>
      pushParams((p) => {
        // ENCODE for the URL: a hidden key as itself, an opened default-hidden
        // column as `!key` — so a view that never mentions it keeps it shut.
        // A CLOSED default-hidden column is implied, so it is not written.
        const hide = encodeHiddenColumns(
          next.hidden,
          meta.columnKeys,
          meta.defaultHidden,
        ).filter((k) => !meta.defaultHidden.includes(k));
        if (hide.length === 0) p.delete("hide");
        else p.set("hide", hide.join(","));
        if (next.order.length === 0) p.delete("order");
        else p.set("order", next.order.join(","));
      }),
  });

  // Weighted totals from the visible rows.
  const totals = useMemo(() => portfolioTotals(rows), [rows]);

  const budgetTotals = useMemo(() => portfolioBudgetTotals(rows), [rows]);

  const columns = useMemo<DataColumn<PortfolioCampaignRow>[]>(() => {
    const renderCell = (r: PortfolioCampaignRow, key: string): React.ReactNode => {
      // A campaign that has never run, or an ad set listed under its campaign
      // with nothing in the range, has no numbers to show — "—", never 0.
      const noData = r.hasData === false;
      if (noData && meta.numericKeys.has(key)) return DASH;
      // A period row (Break down by) is its row's numbers in that period: the
      // row's identity is the line above it, and a budget is never a period's.
      if (r.breakdownOf && key !== "campaign" && !meta.numericKeys.has(key)) return null;
      if (r.breakdownOf && (key === "budget" || key === "budgetUsed")) return null;
      if (r.breakdownOf && key === "campaign") {
        return <span className="text-ink-2 tabular-nums">{r.campaign}</span>;
      }
      switch (key) {
        case "campaign":
          // No width cap — the (resizable) column governs how much shows, so the
          // full name is visible by default and widening reveals the rest.
          // A phone caps it: a long pinned name covered every other column.
          // Under its campaign ("With ad sets"), an ad set drops the
          // campaign's name the row above already shows: "Broad (FB)".
          if (childrenOf && !isParentRow(r)) {
            const prefix = `${r.parentCampaign} ➤ `;
            if (r.campaign.startsWith(prefix)) {
              return (
                <span className={cn(PHONE_NAME, "text-ink")} title={r.campaign} dir="auto">
                  {r.campaign.slice(prefix.length)}
                </span>
              );
            }
          }
          return (
            <span className={cn(PHONE_NAME, "font-semibold text-ink")} title={r.campaign} dir="auto">
              {r.campaign}
            </span>
          );
        case "parentCampaign":
          return (
            <span className="text-ink-2" dir="auto">
              {r.parentCampaign}
            </span>
          );
        case "objective":
          return (
            <span className="inline-flex items-center gap-1">
              {(isParentRow(r) ? r.objectives : [r.objective]).map((o) => (
                <span
                  key={o}
                  className="inline-flex items-center rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-2 whitespace-nowrap"
                >
                  {o}
                </span>
              ))}
            </span>
          );
        case "status":
          return <CampaignStatusBadge status={r.status} />;
        case "budgetLevel":
          // Under its campaign, the row above already says it.
          if (childrenOf && !isParentRow(r)) return null;
          return r.budgetLevel === null ? (
            <Chip tone="warn">{BUDGET_SETUP_NEEDED}</Chip>
          ) : (
            <Chip
              tone={r.budgetLevel === "campaign" ? "brand" : "outline"}
              title={BUDGET_LEVEL_MEANING[r.budgetLevel]}
            >
              {BUDGET_LEVEL_SHORT[r.budgetLevel]}
            </Chip>
          );
        case "budgetType":
          if (childrenOf && !isParentRow(r)) return null;
          if (r.budgetType === null) return DASH;
          return (
            <span className="whitespace-nowrap">
              {BUDGET_TYPE_LABEL[r.budgetType]}
              {r.budgetEndDate && (
                <span className="text-ink-2"> · ends {isoDate(r.budgetEndDate)}</span>
              )}
            </span>
          );
        case "adSets":
          return isParentRow(r) ? int(r.adSets) : null;
        case "platforms":
          // A campaign with no ad set yet still says where it lives.
          if (isParentRow(r) && r.platforms.length === 0) {
            return <PlatformName platform={r.network} className="text-ink-2" />;
          }
          return (
            <span className="inline-flex items-center gap-2">
              {r.platforms.map((p) => (
                <span key={p} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <PlatformLogo platform={p} />
                  <span className="text-ink-2">{PLATFORM_LABEL[p]}</span>
                </span>
              ))}
            </span>
          );
        case "creatives":
          return int(r.creatives);
        case "spend":
          return usd(r.spend);
        case "impressions":
          return int(r.impressions);
        case "clicks":
          return int(r.clicks);
        case "orders":
          return int(r.orders);
        case "revenue":
          return usd(r.revenue);
        case "cpa":
          return usd(r.cpa);
        case "roas":
          return fRatio(r.roas);
        case "aov":
          return usd(r.aov);
        case "ctr":
          return r.ctr === null ? DASH : pct(r.ctr);
        case "cpm":
          return usd(r.cpm);
        case "cvr":
          return r.cvr === null ? DASH : pct(r.cvr);
        case "lastDate":
          return r.lastDate ? isoDate(r.lastDate) : DASH;
        case "lpv":
          return int(r.lpv);
        case "addToCart":
          return int(r.addToCart);
        case "addPayment":
          return int(r.addPayment);
        case "voc":
          return pct(r.voc);
        case "cpc":
          return usd(r.cpc);
        case "firstDate":
          return isoDate(r.firstDate);
        case "createdAt":
          return isoDate(r.createdAt);
        case "budget":
          // Under CBO an ad set spends its campaign's budget: the figure is the
          // campaign's, muted, and its title says so.
          return r.budgetShared ? (
            <span className="text-ink-3" title="The campaign's budget, shared by its ad sets">
              {usd(r.budget)}
            </span>
          ) : (
            usd(r.budget)
          );
        case "budgetUsed":
          return (
            <span
              className={cn(bandClass(r.budgetBand), r.budgetShared && !r.budgetBand && "text-ink-3")}
              title={r.budgetShared ? "The campaign's budget, shared by its ad sets" : undefined}
            >
              {wholePct(r.budgetUsed)}
              {r.budgetBand && <span className="sr-only"> — {UTILIZATION_BAND_LABEL[r.budgetBand]}</span>}
            </span>
          );
        default:
          return null;
      }
    };
    const renderTotal = (key: string): React.ReactNode => {
      switch (key) {
        case "campaign":
          return <TotalLabel className="text-ink-2 font-medium" />;
        case "adSets":
          return <span className="text-ink-3">{int(totals.adSets)}</span>;
        case "creatives":
          return <span className="text-ink-3">{int(creativesTotal)}</span>;
        case "spend":
          return usd(totals.spend);
        case "impressions":
          return int(totals.impressions);
        case "clicks":
          return int(totals.clicks);
        case "orders":
          return int(totals.orders);
        case "revenue":
          return usd(totals.revenue);
        case "cpa":
          return usd(totals.cpa);
        case "roas":
          return fRatio(totals.roas);
        case "aov":
          return usd(totals.aov);
        case "ctr":
          return totals.ctr === null ? DASH : pct(totals.ctr);
        case "cpm":
          return usd(totals.cpm);
        case "cvr":
          return totals.cvr === null ? DASH : pct(totals.cvr);
        case "lpv":
          return int(totals.lpvReported);
        case "addToCart":
          return int(totals.addToCart);
        case "addPayment":
          return int(totals.addPayment);
        case "voc":
          return pct(totals.voc);
        case "cpc":
          return usd(totals.cpc);
        case "budget":
          return budgetTotals.budgetMixed ? (
            <NoMixedTotal figure="Budget" />
          ) : (
            usd(budgetTotals.budget)
          );
        case "budgetUsed":
          return budgetTotals.usedMixed ? (
            <NoMixedTotal figure="Used" />
          ) : (
            <span className={bandClass(utilizationBand(budgetTotals.used))}>
              {wholePct(budgetTotals.used)}
            </span>
          );
        default:
          return null;
      }
    };
    const sortVal = (r: PortfolioCampaignRow, key: string): number | string | null => {
      if (key === "campaign") return r.campaign;
      if (key === "objective") return r.objective;
      if (key === "parentCampaign") return r.parentCampaign;
      if (key === "adSets") return isParentRow(r) ? r.adSets : null;
      if (key === "status") return CAMPAIGN_STATUS_ORDER[r.status];
      if (key === "budgetLevel") return r.budgetLevel && BUDGET_LEVEL_SHORT[r.budgetLevel];
      if (key === "budgetType") {
        return r.budgetType && `${BUDGET_TYPE_LABEL[r.budgetType]} ${r.budgetEndDate ?? ""}`;
      }
      if (key === "lastDate") return r.lastDate ?? "";
      if (key === "firstDate") return r.firstDate ?? "";
      if (key === "createdAt") return r.createdAt;
      return (r[key as keyof PortfolioCampaignRow] as number | null) ?? null;
    };

    return meta.cols.map((m) => ({
      key: m.key,
      label: m.label,
      align: m.align,
      sortable: m.sortable,
      pinned: m.pinned,
      defaultSortDir: m.defaultSortDir,
      info: m.info,
      explain: m.key === "status" ? "ads.activeInactive" : undefined,
      render: (r) => renderCell(r, m.key),
      total: () => renderTotal(m.key),
      sortValue: m.sortable ? (r) => sortVal(r, m.key) : undefined,
      href:
        m.key === "campaign"
          ? (r: PortfolioCampaignRow) => withDateRange(rowPath(r), rangeFrom, rangeTo)
          : m.key === "parentCampaign"
            ? // The way up: this ad set's campaign.
              (r: PortfolioCampaignRow) =>
                withDateRange(campaignPath(r.network, r.parentCampaign), rangeFrom, rangeTo)
            : undefined,
      csv:
        m.key === "platforms"
          ? (r: PortfolioCampaignRow) => r.platforms.join(" | ")
          : m.key === "status"
            ? (r: PortfolioCampaignRow) => CAMPAIGN_STATUS_LABEL[r.status]
            : m.key === "budgetLevel"
              ? (r: PortfolioCampaignRow) =>
                  r.budgetLevel ? BUDGET_LEVEL_SHORT[r.budgetLevel] : BUDGET_SETUP_NEEDED
              : undefined,
      // Two facts in one cell are two columns in the file.
      csvColumns:
        m.key === "budgetType"
          ? [
              {
                label: m.label,
                value: (r: PortfolioCampaignRow) => r.budgetType && BUDGET_TYPE_LABEL[r.budgetType],
              },
              { label: "Budget end date", value: (r: PortfolioCampaignRow) => r.budgetEndDate },
            ]
          : undefined,
    }));
  }, [totals, budgetTotals, creativesTotal, rangeFrom, rangeTo, meta, childrenOf]);

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(r) => r.campaignId}
      sort={sort}
      dir={dir}
      {...cols.tableProps}
      onSort={(key, d) =>
        // A history entry, as the old navigation was — Back undoes a sort.
        shallowParams((p) => {
          p.set("sort", key);
          p.set("dir", d);
        }, "push")
      }
      onRowClick={(r) =>
        startNav(() => router.push(
          withDateRange(rowPath(r), searchParams.get("from"), searchParams.get("to")),
        ))
      }
      subRows={childrenOf ? (r) => (isParentRow(r) ? childrenOf[r.campaignId] : undefined) : undefined}
      expansion={
        breakdown
          ? {
              canOpen: (r) => !r.breakdownOf,
              openKey: breakdown.open,
              noun: breakdown.noun,
              rows: (r) => (r.campaignId === breakdown.open ? breakdown.rows : undefined),
            }
          : undefined
      }
      showTotals
      csvFileName={meta.csvFileName}
      minWidthClass="min-w-[1540px]"
      heading={heading}
      empty={empty ?? <EmptyState title={meta.emptyTitle} kind="filtered" />}
    />
  );
}
