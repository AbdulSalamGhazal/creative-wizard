"use client";

import { useMemo, useState } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { ComparedCell } from "@/components/funnel/compared-cell";
import { int, isoDate, ratePct, roas, usd, usd0 } from "@/lib/format";
import { FUNNEL_RATE_LABEL, type FunnelRateKey } from "@/lib/funnel-drop";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { funnelTotals } from "@/lib/funnel-totals";
import { PLATFORM_LABEL } from "@/lib/palette";
import { PlatformLogo } from "@/components/platform/platform-logo";
import type { CampaignFunnelRow } from "@/db/queries/funnel";
import { EmptyState } from "@/components/ui/empty-state";
import { withDateRange } from "@/lib/url";
import { adSetPath, campaignPath } from "@/lib/campaign";
import type { BreakdownLevel } from "@/lib/breakdown-level";
import { TotalLabel } from "@/components/ui/total-label";

/** A row beside itself on the compared dates. */
export type ComparedRow = CampaignFunnelRow & {
  before: CampaignFunnelRow | null;
  /** Its spend there; NULL when it had none or nothing is compared. */
  priorSpend: number | null;
};

const keyOf = (r: CampaignFunnelRow) => r.parentId ?? `${r.platform}::${r.campaign}`;

export type SortKey =
  | "campaign"
  | "platform"
  | "spend"
  | "cpm"
  | "ctr"
  | "voc"
  | "atcRate"
  | "apRate"
  | "purchaseRate"
  | "cvr"
  | "conversions"
  | "addToCart"
  | "addPayment"
  | "roas"
  | "impressions"
  // Offered, hidden by default — the counts the rates are built from.
  | "clicks"
  | "landingPageViews"
  | "conversionValue"
  // Offered, hidden by default (2026-11) — free at this grain: the campaign's
  // objective (PK join), CPA/CPC (same scan), the prior window's spend (the
  // delta's own baseline) and the last day with a record.
  | "objective"
  | "cpa"
  | "cpc"
  | "priorSpend"
  | "lastDate";
type Dir = "asc" | "desc";

/** The two text columns ascend on first click; every number descends. */
export const TEXT_KEYS = new Set<SortKey>(["campaign", "platform", "objective"]);

/** The one place that decides a column's first-click direction. */
export const firstDir = (key: SortKey): Dir => (TEXT_KEYS.has(key) ? "asc" : "desc");

/** The table's default: biggest spender first. The third click returns here. */
export const DEFAULT_SORT: { key: SortKey; dir: Dir } = { key: "spend", dir: "desc" };

/**
 * EXPORTED for the unit test, which pins the order this table has always had —
 * the migration to `DataTable` must not move a single row.
 *
 * Campaign sorts by name; platform sorts by LABEL with the campaign name as
 * the tiebreak (so a platform's rows read alphabetically inside it); every
 * other column is numeric, and **a null rate sorts as 0** — not last. That is
 * this table's long-standing behaviour and it is deliberately NOT the
 * primitive's "nulls sink" rule, so no column carries a `sortValue` and the
 * wrapper owns the sort (the Library / launch-fatigue precedent).
 */
export function compareRows(
  a: Omit<ComparedRow, "before">,
  b: Omit<ComparedRow, "before">,
  key: SortKey,
): number {
  if (key === "campaign") return a.campaign.localeCompare(b.campaign);
  if (key === "objective") {
    return a.objective.localeCompare(b.objective) || a.campaign.localeCompare(b.campaign);
  }
  // ISO dates compare as text; a row with no date sorts where "" would.
  if (key === "lastDate") return (a.lastDate ?? "").localeCompare(b.lastDate ?? "");
  if (key === "platform") {
    return (
      PLATFORM_LABEL[a.platform].localeCompare(PLATFORM_LABEL[b.platform]) ||
      a.campaign.localeCompare(b.campaign)
    );
  }
  return (a[key] ?? 0) - (b[key] ?? 0);
}

/**
 * The THREE-STATE header cycle, as a pure function of what the header click
 * proposes: desc → asc → back to the table's default (spend desc). DataTable
 * proposes a direction; this consumer decides what the table actually does —
 * the same deal the Library's server-sorted header makes.
 */
export function nextSort(
  current: { key: SortKey; dir: Dir },
  clicked: SortKey,
): { key: SortKey; dir: Dir } {
  if (current.key !== clicked) return { key: clicked, dir: firstDir(clicked) };
  if (current.dir === "desc") return { key: clicked, dir: "asc" };
  return { ...DEFAULT_SORT };
}

/** What grows with the number of days; a rate or a cost does not. */
const COUNTS = new Set<SortKey>([
  "spend", "conversions", "conversionValue", "impressions", "clicks",
  "landingPageViews", "addToCart", "addPayment",
]);

/** Columns a first visit does not show: the counts behind each rate, revenue
 *  and the row's own facts. The query has always returned them. */
const DEFAULT_HIDDEN: SortKey[] = [
  "impressions",
  "addToCart",
  "addPayment",
  "clicks",
  "landingPageViews",
  "conversionValue",
  "objective",
  "cpc",
  "priorSpend",
  "lastDate",
];

/**
 * Per-campaign funnel table. One row per (platform, campaign_name), on the
 * shared `DataTable`: sort, resize, reorder and the columns control all come
 * from the primitive. Column widths are ephemeral now (the old
 * `funnel-col-widths` localStorage key is retired, its values not migrated —
 * the Library's and Store orders' were not either).
 *
 * THE TOTALS ROW IS UNTOUCHED MATH: `funnelTotals` is the JS mirror of the SQL
 * ratio guard — additive columns sum, rate columns recombine from component
 * sums, and a row that never reported a step joins NEITHER side of that
 * ratio, so a column nobody reported renders "—" rather than a fabricated 0%.
 */
export function CampaignFunnelTable({
  heading,
  rows,
  before = null,
  fell = null,
  perDay = 1,
  from,
  to,
  level = "adset",
}: {
  /** The title row inside the table's card. */
  heading?: React.ReactNode;
  rows: CampaignFunnelRow[];
  /** The same rows over the compared dates; NULL when nothing is compared. */
  before?: CampaignFunnelRow[] | null;
  /** The rate of the step that fell the most. */
  fell?: FunnelRateKey | null;
  /** Counts from before × this: the two sides hold a different number of days,
   *  so their counts are compared per day. */
  perDay?: number;
  /** The range the table ran — carried into each campaign's link (R-015). */
  from?: string;
  to?: string;
  /**
   * What a row IS (2026-11): an ad set on one platform, or a whole campaign —
   * every ad set under it, on every platform it ran. Same columns, same
   * totals math; only the first column's word, its link and the platform /
   * objective cells (a campaign may carry several) differ.
   */
  level?: BreakdownLevel;
}) {
  const byCampaign = level === "campaign";
  const [sort, setSort] = useState<{ key: SortKey; dir: Dir }>(DEFAULT_SORT);

  const sorted = useMemo(() => {
    const earlier = new Map(before?.map((r) => [keyOf(r), r]));
    const arr = rows.map((r): ComparedRow => {
      const b = earlier.get(keyOf(r)) ?? null;
      return { ...r, before: b, priorSpend: b?.spend ?? null };
    });
    arr.sort((a, b) => {
      const c = compareRows(a, b, sort.key);
      return sort.dir === "asc" ? c : -c;
    });
    return arr;
  }, [rows, before, sort]);

  const totals = useMemo(() => funnelTotals(rows), [rows]);
  const totalsBefore = useMemo(() => (before ? funnelTotals(before) : null), [before]);

  const columns = useMemo<DataColumn<ComparedRow>[]>(() => {
    type Figure = Extract<SortKey, keyof typeof totals>;
    /** Every figure is the same cell: the number, and its change under it. */
    const num = (
      key: Figure,
      label: string,
      fmt: (v: number | null) => string,
      tone: "rate" | "up" | "down" | "flat" = "up",
    ): DataColumn<ComparedRow> => {
      const scale = COUNTS.has(key) ? perDay : 1;
      const was = (v: number | null | undefined) => (v == null ? v : v * scale);
      const shared = { compared: before !== null, fmt, tone, marked: key === fell };
      return {
        key,
        label,
        align: "right",
        sortable: true,
        defaultSortDir: firstDir(key),
        marked: key === fell,
        render: (r) => <ComparedCell now={r[key]} before={was(r.before?.[key])} {...shared} />,
        total: () => <ComparedCell now={totals[key]} before={was(totalsBefore?.[key])} {...shared} />,
        csv: (r) => r[key],
      };
    };
    const rate = (key: FunnelRateKey) => num(key, FUNNEL_RATE_LABEL[key], ratePct, "rate");

    return [
      {
        key: "campaign",
        label: byCampaign ? "Campaign" : "Ad set",
        align: "left",
        sortable: true,
        pinned: true,
        defaultSortDir: firstDir("campaign"),
        render: (r) => (
          // The cap is RESPONSIVE because this column is PINNED: a sticky cell
          // wider than the visible frame cannot stay pinned, so on a phone the
          // name's first characters scroll off the left edge. Desktop keeps
          // the full 22rem.
          <span
            className="block max-w-[12rem] truncate text-ink sm:max-w-[22rem]"
            title={r.campaign}
          >
            {r.campaign}
          </span>
        ),
        total: () => <TotalLabel className="text-ink" />,
        csv: (r) => r.campaign,
        // Drill-down to the row's own page with this range (R-015).
        href: (r) =>
          withDateRange(
            r.network ? campaignPath(r.network, r.campaign) : adSetPath(r.campaign),
            from,
            to,
          ),
      },
      {
        key: "platform",
        label: "Platform",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("platform"),
        // A campaign can run on two platforms (Meta): each gets its dot + name.
        render: (r) => (
          <span className="inline-flex items-center gap-x-2.5 gap-y-0.5 whitespace-nowrap text-ink-2">
            {(r.platforms ?? [r.platform]).map((p) => (
              <span key={p} className="inline-flex items-center gap-1.5">
                <PlatformLogo platform={p} />
                {PLATFORM_LABEL[p]}
              </span>
            ))}
          </span>
        ),
        csv: (r) => (r.platforms ?? [r.platform]).map((p) => PLATFORM_LABEL[p]).join(" + "),
      },
      num("spend", METRIC_LABEL.spend, usd0, "flat"),
      num("cpm", METRIC_LABEL.cpm, usd, "down"),
      rate("ctr"),
      rate("voc"),
      rate("atcRate"),
      rate("apRate"),
      rate("purchaseRate"),
      rate("cvr"),
      num("conversions", METRIC_LABEL.conversions, int),
      num("cpa", METRIC_LABEL.cpa, usd, "down"),
      num("roas", METRIC_LABEL.roas, roas),
      // ── Offered, hidden by default: the counts behind the rates ──
      num("impressions", METRIC_LABEL.impressions, int),
      num("clicks", METRIC_LABEL.clicks, int),
      num("landingPageViews", METRIC_LABEL.landingPageViews, int),
      num("addToCart", METRIC_LABEL.addToCart, int),
      num("addPayment", METRIC_LABEL.addPayment, int),
      num("conversionValue", METRIC_LABEL.revenue, usd),
      {
        key: "objective",
        label: "Objective",
        align: "left",
        sortable: true,
        defaultSortDir: firstDir("objective"),
        render: (r) => (
          <span className="whitespace-nowrap text-ink-2">
            {(r.objectives ?? [r.objective]).join(" · ")}
          </span>
        ),
        csv: (r) => (r.objectives ?? [r.objective]).join(" · "),
      },
      num("cpc", METRIC_LABEL.cpc, usd, "down"),
      {
        key: "priorSpend",
        label: "Prior spend",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("priorSpend"),
        render: (r) => usd(r.priorSpend),
        total: () => usd(totalsBefore?.spend),
        csv: (r) => r.priorSpend,
      },
      {
        key: "lastDate",
        label: "Last",
        align: "right",
        sortable: true,
        defaultSortDir: firstDir("lastDate"),
        render: (r) => <span className="whitespace-nowrap text-ink-2">{isoDate(r.lastDate)}</span>,
        csv: (r) => r.lastDate,
      },
    ];
  }, [totals, totalsBefore, before, fell, perDay, from, to, byCampaign]);

  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.FUNNEL_CAMPAIGNS,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: DEFAULT_HIDDEN,
  });

  return (
    <DataTable
      heading={heading}
      columns={columns}
      rows={sorted}
      // A campaign's id (its name is unique only per network); an ad set's
      // platform + stored name.
      rowKey={keyOf}
      sort={sort.key}
      dir={sort.dir}
      onSort={(key) => setSort((prev) => nextSort(prev, key as SortKey))}
      {...cols.tableProps}
      showTotals
      minWidthClass="min-w-max"
      csvFileName={byCampaign ? "funnel-campaigns" : "funnel-ad-sets"}
      empty={
        <EmptyState
          title={`No ${byCampaign ? "campaign" : "ad set"} activity in this window.`}
          kind="filtered"
        />
      }
    />
  );
}
