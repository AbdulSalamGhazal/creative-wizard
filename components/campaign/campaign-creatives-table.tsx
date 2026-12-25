"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/brand-nav";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS, type TableKey } from "@/lib/table-columns";
import { withDateRange } from "@/lib/url";
import { seriesColor, TYPE_LABEL } from "@/lib/palette";
import { int, pct, roas, usd } from "@/lib/format";
import { METRIC_LABEL } from "@/lib/metric-labels";
import type { CampaignCreativePeriod, CampaignCreativeRow } from "@/db/queries/campaign";
import { periodLabel, type PeriodBreakdown } from "@/lib/row-breakdown";
import { useNavTransition } from "@/lib/nav-progress";
import { StatusBadge } from "@/components/creative/status-badge";
import { PriorityStars } from "@/components/creative/priority-stars";
import { StageChips } from "@/components/creative/stage-chips";
import { isoDate } from "@/lib/format";
import { STATUS_ORDER } from "@/lib/creative-status";
import { isCreativeStage, stageRank } from "@/lib/funnel-stages";
import { ListHeading } from "@/components/creative/list-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { CreativeThumb } from "@/components/creative/creative-thumb";
import { ExternalCell } from "@/components/creative/external-cell";
import { RateChip } from "@/components/rating/rate-chip";
import {
  RATING_META,
  RATING_RANK,
  rateBlock,
  type RatableBlock,
  type RatingRules,
} from "@/lib/rating";

/**
 * Per-creative summary for one campaign — the chart's series, tabulated. Each
 * creative is dotted with the SAME color it has in the line chart / KPI cards
 * (ranked by spend), so the table and the chart read as one. Sorting is local.
 *
 * THE CATALOG IS WIDER THAN THE DEFAULT VIEW (2026-10): the query already
 * carries each creative's identity (status, type, product, stage, priority,
 * launch date), so the Columns control OFFERS all of it, `defaultHidden` —
 * the table looks exactly as it did until somebody opts in. Cells reuse the
 * Library's renders (`StatusBadge`, `StageChips`, `PriorityStars`), because
 * one field must look the same wherever it appears.
 */

const DASH = "—";

/**
 * A creative's stage set as ONE comparable number: its EARLIEST stage in
 * funnel order, `null` when nothing is declared. That is `compareStages`'
 * rule (lib/funnel-stages) expressed as a scalar, because this table sorts by
 * value — and `null` sinks in both directions, which is the same "an absence
 * of judgment is not a late one" rule the Library follows.
 */
function earliestStageRank(stages: readonly string[]): number | null {
  const ranks = stages.filter(isCreativeStage).map(stageRank);
  return ranks.length === 0 ? null : Math.min(...ranks);
}
const fRatio = (v: number | null) => roas(v);
const fPct = (v: number | null) => (v === null ? DASH : pct(v));

type SortDir = "asc" | "desc";

/** The columns a "Break down by" period row draws: its numbers, never the
 *  creative's dates or fields (the row above holds those). */
const PERIOD_CELLS: ReadonlySet<string> = new Set([
  "spend",
  "impressions",
  "clicks",
  "conversions",
  "conversionValue",
  "ctr",
  "cvr",
  "cpa",
  "roas",
  "landingPageViews",
  "voc",
  "cpm",
  "cpc",
  "addToCart",
  "addPayment",
  "hookRate",
  "holdRate",
]);
type SortVal = string | number | null;

export function CampaignCreativesTable({
  creatives,
  tableKey = TABLE_KEYS.CAMPAIGN_CREATIVES,
  seriesDots = true,
  emptyTitle = "No creatives ran in this window.",
  emptyButtons = true,
  rate,
  split,
  toolbar,
}: {
  creatives: CampaignCreativeRow[];
  /** Whose remembered columns — the landing page detail page reuses this
   *  table under its own key (2026-11-12). */
  tableKey?: TableKey;
  /** The chart-series dot before each name. Only where a chart draws one line
   *  per creative (the campaign page); off where the chart is by platform. */
  seriesDots?: boolean;
  /** The empty state's line, and whether it offers the range buttons — off
   *  when another table on the page already offers them (EmptyState rule). */
  emptyTitle?: string;
  emptyButtons?: boolean;
  /** The table's own controls, at the end of its title row. */
  toolbar?: React.ReactNode;
  /** The Rate for this table's one ad set: its platform's rules and each
   *  creative's range block there with its days of spend (the fair test).
   *  Given, a Rate column leads the numbers, as on Ads
   *  (the ad set page, 2026-12). */
  rate?: { rules: RatingRules; blocks: Record<string, RatableBlock> };
  /**
   * "Break down by" (2026-12, list 18.17 — the ad set page): the split, the
   * open creative (`?open=` = its id) and that creative's periods here.
   */
  split?: { by: PeriodBreakdown; open: string | null; periods: CampaignCreativePeriod[] };
}) {
  const router = useRouter();
  const [, startNav] = useNavTransition();
  const searchParams = useSearchParams();
  const [sort, setSort] = useState("spend");
  const [dir, setDir] = useState<SortDir>("desc");

  // Color by rank in the spend-sorted list — the chart/KPIs use the same map,
  // so a creative is the same color everywhere. Keyed off the original order.
  const colorById = useMemo(
    () => new Map(creatives.map((c, i) => [c.creativeId, seriesColor(i)])),
    [creatives],
  );

  const sortVal = (r: CampaignCreativeRow, key: string): SortVal => {
    if (key === "name") return r.name;
    if (key === "lastDate") return r.lastDate ?? "";
    if (key === "rate")
      return rate ? RATING_RANK[rateBlock(rate.blocks[r.creativeId], rate.rules)] : null;
    // The identity columns: text sorts as text, and an ABSENCE sorts last in
    // both directions (the house rule for unrated priority / unassigned
    // stages), which `null` already does in the comparator below.
    if (key === "status") return STATUS_ORDER[r.status];
    if (key === "type") return TYPE_LABEL[r.type];
    if (key === "productName") return r.productName;
    if (key === "stages") return earliestStageRank(r.stages);
    if (key === "priority") return r.priority;
    if (key === "launchDate") return r.launchDate;
    if (key === "firstDate") return r.firstDate;
    if (key === "notes") return r.notes;
    if (key === "createdAt") return r.createdAt.toISOString();
    return (r[key as keyof CampaignCreativeRow] as number | null) ?? null;
  };

  const sorted = useMemo(() => {
    const d = dir === "asc" ? 1 : -1;
    return [...creatives].sort((a, b) => {
      const av = sortVal(a, sort);
      const bv = sortVal(b, sort);
      if (av === null && bv === null) return 0;
      if (av === null) return 1; // nulls last
      if (bv === null) return -1;
      if (typeof av === "string" && typeof bv === "string") {
        return av < bv ? -d : av > bv ? d : 0;
      }
      return ((av as number) - (bv as number)) * d;
    });
  }, [creatives, sort, dir]);

  const columns: DataColumn<CampaignCreativeRow>[] = [
    {
      key: "name",
      label: "Creative",
      align: "left",
      sortable: true,
      pinned: true,
      defaultSortDir: "asc",
      csv: (r) => r.name,
      href: (r) =>
        withDateRange(
          `/library/${encodeURIComponent(r.name)}`,
          searchParams.get("from"),
          searchParams.get("to"),
        ),
      render: (r) => (
        <span className="flex items-center gap-2 min-w-0">
          {seriesDots && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: colorById.get(r.creativeId) }}
            />
          )}
          {/* A pinned cell wider than the frame stops pinning on a phone; on a
              desktop one long name pushed the numbers off the edge. */}
          <span
            className="max-w-[11rem] truncate font-semibold sm:max-w-[18rem]"
            dir="auto"
            title={r.name}
          >
            {r.name}
          </span>
        </span>
      ),
    },
    ...(rate
      ? [
          {
            key: "rate",
            label: "Rate",
            sortable: true,
            render: (r: CampaignCreativeRow) => (
              <RateChip block={rate.blocks[r.creativeId]} rules={rate.rules} />
            ),
            csv: (r: CampaignCreativeRow) =>
              RATING_META[rateBlock(rate.blocks[r.creativeId], rate.rules)].label,
          },
        ]
      : []),
    { key: "spend", label: "Spend", align: "right", sortable: true, csv: (r) => r.spend, render: (r) => usd(r.spend) },
    { key: "impressions", label: METRIC_LABEL.impressions, align: "right", sortable: true, csv: (r) => r.impressions, render: (r) => int(r.impressions) },
    { key: "clicks", label: "Clicks", align: "right", sortable: true, csv: (r) => r.clicks, render: (r) => int(r.clicks) },
    { key: "conversions", label: METRIC_LABEL.conversions, align: "right", sortable: true, csv: (r) => r.conversions, render: (r) => int(r.conversions) },
    { key: "conversionValue", label: METRIC_LABEL.revenue, align: "right", sortable: true, csv: (r) => r.conversionValue, render: (r) => usd(r.conversionValue) },
    { key: "ctr", label: "CTR", align: "right", sortable: true, csv: (r) => r.ctr, render: (r) => fPct(r.ctr) },
    { key: "cvr", label: "CvR", align: "right", sortable: true, csv: (r) => r.cvr, render: (r) => fPct(r.cvr) },
    { key: "cpa", label: "CPA", align: "right", sortable: true, csv: (r) => r.cpa, render: (r) => usd(r.cpa) },
    { key: "roas", label: "ROAS", align: "right", sortable: true, csv: (r) => r.roas, render: (r) => fRatio(r.roas) },
    {
      key: "lastDate",
      label: "Last",
      align: "right",
      sortable: true,
      render: (r) => (r.lastDate ? <span className="tabular-nums">{r.lastDate}</span> : DASH),
      csv: (r) => r.lastDate,
    },
    // ── Offered, hidden by default: the creative's own identity ──
    {
      key: "status",
      label: "Status",
      sortable: true,
      defaultSortDir: "asc",
      render: (r) => <StatusBadge status={r.status} />,
      csv: (r) => r.status,
    },
    {
      key: "type",
      label: "Type",
      sortable: true,
      defaultSortDir: "asc",
      render: (r) => <span className="text-ink-2">{TYPE_LABEL[r.type]}</span>,
      csv: (r) => TYPE_LABEL[r.type],
    },
    {
      key: "productName",
      label: "Product",
      sortable: true,
      defaultSortDir: "asc",
      render: (r) => (
        <span className="block truncate text-ink-2" title={r.productName}>
          {r.productName}
        </span>
      ),
      csv: (r) => r.productName,
    },
    {
      key: "stages",
      label: "Stage",
      sortable: true,
      defaultSortDir: "asc",
      render: (r) => <StageChips stages={r.stages} nowrap />,
      csv: (r) => r.stages.join(", "),
    },
    {
      key: "priority",
      label: "Priority",
      sortable: true,
      render: (r) => <PriorityStars value={r.priority} />,
      csv: (r) => r.priority,
    },
    {
      key: "launchDate",
      label: "Launch date",
      sortable: true,
      render: (r) => (
        <span className="tabular-nums text-ink-2">{r.launchDate ? isoDate(r.launchDate) : DASH}</span>
      ),
      csv: (r) => r.launchDate,
    },
    // ── Offered, hidden by default (2026-11): what the grouped scan and the
    // creative row already carry. NULL ≠ 0 — an unreported step is "—". ──
    {
      key: "thumbnail",
      label: "Thumbnail",
      render: (r) => <CreativeThumb url={r.thumbnailUrl} name={r.name} />,
      csv: (r) => r.thumbnailUrl,
    },
    { key: "landingPageViews", label: METRIC_LABEL.landingPageViews, align: "right", sortable: true, render: (r) => int(r.landingPageViews), csv: (r) => r.landingPageViews },
    { key: "voc", label: METRIC_LABEL.voc, align: "right", sortable: true, render: (r) => fPct(r.voc), csv: (r) => r.voc },
    { key: "cpm", label: METRIC_LABEL.cpm, align: "right", sortable: true, render: (r) => usd(r.cpm), csv: (r) => r.cpm },
    { key: "cpc", label: METRIC_LABEL.cpc, align: "right", sortable: true, render: (r) => usd(r.cpc), csv: (r) => r.cpc },
    { key: "addToCart", label: METRIC_LABEL.addToCart, align: "right", sortable: true, render: (r) => int(r.addToCart), csv: (r) => r.addToCart },
    { key: "addPayment", label: METRIC_LABEL.addPayment, align: "right", sortable: true, render: (r) => int(r.addPayment), csv: (r) => r.addPayment },
    { key: "hookRate", label: METRIC_LABEL.hookRate, align: "right", sortable: true, render: (r) => fPct(r.hookRate), csv: (r) => r.hookRate },
    { key: "holdRate", label: METRIC_LABEL.holdRate, align: "right", sortable: true, render: (r) => fPct(r.holdRate), csv: (r) => r.holdRate },
    {
      key: "firstDate",
      label: "First",
      align: "right",
      sortable: true,
      render: (r) => (r.firstDate ? <span className="tabular-nums">{r.firstDate}</span> : DASH),
      csv: (r) => r.firstDate,
    },
    {
      key: "notes",
      label: "Notes",
      sortable: true,
      defaultSortDir: "asc",
      render: (r) =>
        r.notes ? (
          <span className="block max-w-[16rem] truncate text-ink-2" title={r.notes}>
            {r.notes}
          </span>
        ) : (
          <span className="text-ink-3">{DASH}</span>
        ),
      csv: (r) => r.notes,
    },
    {
      key: "sourceLink",
      label: "Source link",
      render: (r) => <ExternalCell url={r.sourceLink} />,
      csv: (r) => r.sourceLink,
    },
    {
      key: "createdAt",
      label: "Created at",
      sortable: true,
      render: (r) => <span className="tabular-nums text-ink-2">{isoDate(r.createdAt)}</span>,
      csv: (r) => isoDate(r.createdAt),
    },
  ];

  /** Hidden until somebody asks for them — adding a column to the CATALOG
   *  must not change what the page looks like today. */
  const DEFAULT_HIDDEN = [
    "status",
    "type",
    "productName",
    "stages",
    "priority",
    "launchDate",
    "thumbnail",
    "landingPageViews",
    "voc",
    "cpm",
    "cpc",
    "addToCart",
    "addPayment",
    "hookRate",
    "holdRate",
    "firstDate",
    "notes",
    "sourceLink",
    "createdAt",
  ];

  // The columns control, from the live config — one key for this table.
  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: DEFAULT_HIDDEN,
  });

  return (
    <DataTable
      heading={
        <ListHeading title="Creatives" count={int(creatives.length)}>
          {toolbar}
        </ListHeading>
      }
      empty={<EmptyState size="sm" title={emptyTitle} kind="range" buttons={emptyButtons} />}
      columns={columns}
      rows={sorted}
      rowKey={(r) => r.creativeId}
      expansion={
        split
          ? {
              canOpen: () => true,
              openKey: split.open,
              noun: `${split.by}s`,
              labelOf: (r) => r.name,
              cellKeys: PERIOD_CELLS,
              rows: (r) =>
                r.creativeId === split.open
                  ? split.periods.map((p) => ({
                      ...r,
                      ...p,
                      creativeId: `${r.creativeId}:${p.key}`,
                      name: periodLabel(split.by, p.key),
                    }))
                  : undefined,
            }
          : undefined
      }
      sort={sort}
      dir={dir}
      onSort={(key, d) => {
        setSort(key);
        setDir(d);
      }}
      {...cols.tableProps}
      onRowClick={(r) =>
        startNav(() => router.push(
          withDateRange(
            `/library/${encodeURIComponent(r.name)}`,
            searchParams.get("from"),
            searchParams.get("to"),
          ),
        ))
      }
      minWidthClass="min-w-[920px]"
      csvFileName="ad-set-creatives"
    />
  );
}
