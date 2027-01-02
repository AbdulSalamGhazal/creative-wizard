"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { Fragment, useCallback, useMemo, useRef, useState } from "react";
import Link from "@/components/nav/link";
import { useSearchParams } from "next/navigation";
import { isPlainClick, shallowHref, shallowParams } from "@/lib/shallow-url";
import { resolveSummarySort, sortSummaryRows } from "@/lib/summary-sort";
import { useRefreshWhenBehind } from "@/lib/pref-sync";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { RowSplitToggle } from "@/components/ui/row-split-toggle";
import { periodLabel, type RowBreakdown } from "@/lib/row-breakdown";
import { cn } from "@/lib/utils";
import { withDateRange } from "@/lib/url";
import { PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/palette";
import { int, isoDate, pct, roas, usd } from "@/lib/format";
import { METRIC_LABEL } from "@/lib/metric-labels";
import {
  RATING_META,
  rateBlock,
  rulesForScope,
  type RatableBlock,
  type RatingConfig,
} from "@/lib/rating";
import type {
  CreativeBreakdownRow,
  PlatformMetricBlock,
  SummaryRow,
} from "@/db/queries/summary";
import {
  type AdsOptInKey,
  type IdentityColumnKey,
  type MetricColumnKey,
} from "@/lib/ads-params";
import type { SortDir } from "@/lib/csv-params";
import { AngleChips } from "@/components/creative/angle-chips";
import { ExternalCell } from "@/components/creative/external-cell";
import { StatusSquare } from "@/components/creative/status-badge";
import { DownloadCsvButton } from "@/components/ui/download-csv-button";
import { TABLE_FRAME, TABLE_SCROLLER, TableColumnsControl, TableCorner } from "@/components/ui/table-columns-control";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import {
  ADS_DEFAULT_HIDDEN,
  ADS_HIDEABLE_KEYS,
  ADS_RATE_KEY,
  ADS_TOTAL_KEY,
  IDENTITY_LABELS,
  IDENTITY_OPT_IN_LABELS,
  METRIC_LABELS,
  METRIC_OPT_IN_LABELS,
  adsColumnsFromParams,
  adsHiddenKeys,
  joinAdsHidden,
  splitAdsHidden,
  writeAdsColumnParams,
  type AdsHiddenColumns,
} from "@/components/summary/summary-columns";
import { rowsToCsv, todayStamp, type CsvColumn } from "@/lib/csv-export";
import { PriorityStars } from "@/components/creative/priority-stars";
import { StageChips } from "@/components/creative/stage-chips";
import type { PlatformStatus } from "@/lib/creative-status";
import { EmptyState } from "@/components/ui/empty-state";
import { TotalLabel } from "@/components/ui/total-label";
import { RateChip } from "@/components/rating/rate-chip";
import { Explain, ExplainSign } from "@/components/explain/explain";
import type { ExplainKey } from "@/lib/explain/catalog";

interface Props {
  /**
   * "Break down by" (2026-12, Ads list 3.19/3.20): on when set. `open` is
   * the creative showing its split, `rows` that split (built server-side).
   */
  breakdown?: { by: RowBreakdown; open: string | null; rows: CreativeBreakdownRow[] };
  /** The card's own controls ("Break down by"), beside its title. */
  toolbar?: React.ReactNode;
  rows: SummaryRow[];
  platforms: string[];
  /** Identity columns to suppress (Creative name is always shown). */
  hiddenIdentity?: Set<IdentityColumnKey>;
  /** The remembered GROUP order (server-resolved); the control reorders it. */
  columnOrder?: string[];
  /** Metric columns to suppress — applies to every platform + total group. */
  hiddenMetrics?: Set<MetricColumnKey>;
  /** The default-hidden (offered) columns this state OPENS (2026-11). */
  shownColumns?: AdsOptInKey[];
  /** Rating config (default + per-platform overrides) driving the Rate column. */
  ratingConfig: RatingConfig;
  /** Whether to render the Rate column (first in each group). Default true. */
  showRate?: boolean;
  /** Show the Blended Total column group. Defaults to "2+ platforms" when undefined. */
  showBlended?: boolean;
}

/** Text identity columns the user can drag to resize. Numeric columns stay auto-sized. */
const RESIZABLE_IDENTITY = new Set(["name", "product", "creator"]);
const MIN_COL_WIDTH = 80;


// Metric column definitions: key suffix, label, formatter, alignment.
// These are reused for every platform block AND for the total/blended
// block at the right — so the column shape is consistent across the table.
type MetricFormatter = (v: number | null) => string;

const METRIC_COLUMNS: Array<{
  key: string;
  label: string;
  format: MetricFormatter;
  /** A default-hidden column: visible only when the state opens it. */
  optIn?: boolean;
}> = [
  { key: "spend", label: "Spend", format: (v) => usd(v) },
  { key: "impressions", label: METRIC_LABEL.impressions, format: (v) => int(v) },
  { key: "clicks", label: "Clicks", format: (v) => int(v) },
  { key: "conversions", label: METRIC_LABEL.conversions, format: (v) => int(v) },
  { key: "ctr", label: "CTR", format: (v) => pct(v) },
  { key: "cpm", label: "CPM", format: (v) => usd(v) },
  { key: "cpc", label: "CPC", format: (v) => usd(v) },
  { key: "cpa", label: "CPA", format: (v) => usd(v) },
  { key: "roas", label: "ROAS", format: (v) => roas(v) },
  { key: "hook_rate", label: "Hook", format: (v) => pct(v) },
  { key: "hold_rate", label: "Hold", format: (v) => pct(v) },
  { key: "complete_rate", label: "Complete", format: (v) => pct(v) },
  { key: "landing_page_views", label: "LP views", format: (v) => int(v) },
  { key: "voc", label: "VOC", format: (v) => pct(v) },
  { key: "cvr", label: "CvR", format: (v) => pct(v) },
  // ── Offered, hidden by default (2026-11): shown only when opted in ──
  { key: "revenue", label: METRIC_LABEL.revenue, format: (v) => usd(v), optIn: true },
  { key: "aov", label: "AOV", format: (v) => usd(v), optIn: true },
];

/** Explanation mode: the metric columns whose header carries a door. */
const METRIC_EXPLAIN: Partial<Record<string, ExplainKey>> = { voc: "ads.voc", cvr: "ads.cvr" };

/** Picks the right field from a metric block given the column key. */
function pickMetric(block: PlatformMetricBlock, key: string): number | null {
  switch (key) {
    case "spend":
      return block.spend;
    case "impressions":
      return block.impressions;
    case "clicks":
      return block.clicks;
    case "conversions":
      return block.conversions;
    case "ctr":
      return block.ctr;
    case "cpm":
      return block.cpm;
    case "cpc":
      return block.cpc;
    case "cpa":
      return block.cpa;
    case "roas":
      return block.roas;
    case "hook_rate":
      return block.hookRate;
    case "hold_rate":
      return block.holdRate;
    case "complete_rate":
      return block.completeRate;
    case "landing_page_views":
      return block.landingPageViews;
    case "voc":
      return block.voc;
    case "cvr":
      return block.cvr;
    case "revenue":
      return block.conversionValue;
    case "aov":
      return block.aov;
  }
  return null;
}

/**
 * The dense Summary table. Identity columns on the left, platform group
 * headers, every metric repeated per platform side-by-side, plus a blended
 * total block when 2+ platforms are selected.
 *
 * Metric column headers are sort Links (cycle desc → asc → reset). The text
 * identity columns (Creative / Product / Creator) are drag-resizable via a
 * handle on the right edge of each header; widths are EPHEMERAL, like every
 * DataTable's (2026-10 — `summary-col-widths` retired un-migrated, so a
 * resize lasts the visit). A column CHOICE is remembered per user per brand;
 * a dragged width is a momentary reading aid, and one place for that state
 * beats two.
 * Numeric columns stay content-sized.
 *
 * SORT AND COLUMNS ARE SHALLOW (D12, 2026-10). Both are presentation of rows
 * this table already holds, so a click rewrites the URL with the native
 * history API (no server render — it used to re-run the page's 15 queries and
 * ship ~2 KB per creative) and the table re-orders / re-hides from the URL it
 * reads live. The order is `sortSummaryRows` (lib/summary-sort.ts), the SAME
 * function the server sorted with, so a fresh load and a click agree. A sort
 * click is a history entry (Back undoes it); a column toggle replaces.
 */
// The column choice this tab last wrote — so a copy restored by Back/Forward
// from before a toggle that ended with NO hide params (nothing hidden) re-reads
// its server state once instead of showing the old choice.
let lastWrittenAdsHidden: string | null = null;

export function SummaryTable({
  rows: serverRows,
  platforms,
  hiddenIdentity: serverHiddenIdentity,
  hiddenMetrics: serverHiddenMetrics,
  shownColumns: serverShownColumns,
  columnOrder,
  ratingConfig,
  showRate: serverShowRate = true,
  showBlended: serverShowBlended,
  breakdown,
  toolbar,
}: Props) {
  const searchParams = useSearchParams();
  const by = breakdown?.by;
  const splitLabel = (d: CreativeBreakdownRow): string =>
    by === undefined || by === "adset" ? (d.name ?? "") : periodLabel(by, d.key);
  const splitNoun = by === undefined ? "" : by === "adset" ? "ad sets" : `${by}s`;
  // Carry the active date range (when explicit in the URL) into each creative
  // link so the detail page opens on the same window instead of its default.
  const rangeFrom = searchParams.get("from");
  const rangeTo = searchParams.get("to");

  // The sort the URL states (validated exactly as the server does), applied to
  // the rows held here — the server already sent them in this order on a fresh
  // load, so the first render re-sorts to the same thing.
  const sort = resolveSummarySort(searchParams.get("sort"), searchParams.get("dir"), platforms);
  const rows = useMemo(
    () => sortSummaryRows(serverRows, sort, ratingConfig),
    // `sort` is rebuilt every render; its key and direction are its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [serverRows, sort.key, sort.dir, ratingConfig],
  );

  // COLUMNS: what the URL states → a toggle made here (when it ended with no
  // params, i.e. nothing hidden) → the server's resolution (saved view →
  // preference → config). Same precedence as `resolveColumnPrefs`.
  const [toggled, setToggled] = useState<AdsHiddenColumns | null>(null);
  const serverColumns: AdsHiddenColumns = {
    identity: [...(serverHiddenIdentity ?? [])],
    metrics: [...(serverHiddenMetrics ?? [])],
    rate: !serverShowRate,
    blended: serverShowBlended === false,
    shown: [...(serverShownColumns ?? [])],
  };
  const urlColumns = adsColumnsFromParams(searchParams);
  const columnState = urlColumns ?? toggled ?? serverColumns;
  const hiddenIdentity = new Set(columnState.identity);
  const hiddenMetrics = new Set(columnState.metrics);
  const shownColumns = new Set<string>(columnState.shown ?? []);
  const showRate = !columnState.rate;
  const showBlended = serverShowBlended === undefined && !columnState.blended
    ? undefined
    : !columnState.blended;
  useRefreshWhenBehind(
    "ads-columns",
    urlColumns === null &&
      lastWrittenAdsHidden !== null &&
      lastWrittenAdsHidden !== joinAdsHidden(serverColumns).join(","),
    lastWrittenAdsHidden,
  );

  const showTotal =
    showBlended === undefined ? platforms.length >= 2 : showBlended;
  const visibleMetrics = METRIC_COLUMNS.filter((m) =>
    m.optIn ? shownColumns.has(m.key) : !hiddenMetrics?.has(m.key as MetricColumnKey),
  );
  const visibleMetricCount = visibleMetrics.length;
  // Each platform/total group leads with a thin Status column then the Rate
  // column (both shown together under `showRate`), then its visible metrics.
  const rateCols = showRate ? 1 : 0;
  const statusCols = showRate ? 1 : 0;
  const groupColSpan = visibleMetricCount + rateCols + statusCols;

  // ---- Resizable text columns -------------------------------------------
  const [widths, setWidths] = useState<Record<string, number>>({});
  // The GROUP order. Seeded from the server-resolved preference (per user, per
  // brand since 2026-10 — it was this browser's localStorage) and moved by the
  // corner control.
  const [platformOrder, setPlatformOrder] = useState<string[]>(columnOrder ?? []);

  /**
   * THE COLUMNS CONTROL on a GROUPED table (2026-10, phase 2).
   *
   * Two different things are managed here and the control says which is which:
   * the platform GROUPS (reorder — a group EXISTS because the platforms filter
   * selected it, so there is no second checkbox for that) and the columns
   * inside every group (hide). The URL params are UNTOUCHED — four of them,
   * three shapes — and `splitAdsHidden`/`joinAdsHidden` are the only
   * translation, because every saved view is a stored query string.
   */
  const groupKeys: string[] = [
    ...(platforms as string[]),
    ...(showTotal ? [ADS_TOTAL_KEY] : []),
  ];
  // DECODED: every closed default-hidden column is listed by name, which is
  // what the hook (given `defaultHidden`) holds; the URL gets `!key` opt-ins.
  const currentHidden = adsHiddenKeys({
    identity: [...(hiddenIdentity ?? [])],
    metrics: [...(hiddenMetrics ?? [])],
    rate: !showRate,
    blended: showBlended === false,
    shown: [...(columnState.shown ?? [])],
  });
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.ADS_SUMMARY,
    hideable: ADS_HIDEABLE_KEYS,
    defaultHidden: ADS_DEFAULT_HIDDEN,
    // The ORDER universe is the GROUPS; the hidden universe is the columns.
    defaults: groupKeys,
    value: { hidden: currentHidden, order: platformOrder },
    onChange: (next) => {
      setPlatformOrder(next.order);
      const parts = splitAdsHidden(next.hidden);
      setToggled(parts);
      lastWrittenAdsHidden = joinAdsHidden(parts).join(",");
      // Shallow (D12): the URL still states the choice (saved views snapshot
      // it); the table re-hides from it at once, with no server render. The
      // hook writes the preference, as before.
      shallowParams((params) => writeAdsColumnParams(params, parts), "replace");
    },
  });

  /** What the popover lists: the groups, then the columns inside them. */
  const controlItems = [
    ...groupKeys.map((g) => ({
      key: g,
      label:
        g === ADS_TOTAL_KEY
          ? "Blended total"
          : ((PLATFORM_LABEL as Record<string, string>)[g] ?? g),
      icon: g === ADS_TOTAL_KEY ? undefined : <PlatformLogo platform={g} />,
      section: "Column groups",
      // A platform group is REORDERED here; whether it exists at all is the
      // platforms filter's question. The Blended total is this table's own,
      // so it can be hidden.
      hideable: g === ADS_TOTAL_KEY,
    })),
    { key: "name", label: "Creative", section: "Identity columns", pinned: true },
    ...Object.entries(IDENTITY_LABELS).map(([key, label]) => ({
      key,
      label,
      section: "Identity columns",
      reorderable: false,
    })),
    ...Object.entries(IDENTITY_OPT_IN_LABELS).map(([key, label]) => ({
      key,
      label,
      section: "Identity columns",
      reorderable: false,
    })),
    {
      key: ADS_RATE_KEY,
      label: "Rate",
      section: "In every group",
      reorderable: false,
    },
    ...Object.entries(METRIC_LABELS).map(([key, label]) => ({
      key,
      label,
      section: "In every group",
      reorderable: false,
    })),
    ...Object.entries(METRIC_OPT_IN_LABELS).map(([key, label]) => ({
      key,
      label,
      section: "In every group",
      reorderable: false,
    })),
  ];
  const thRefs = useRef<Record<string, HTMLTableCellElement | null>>({});

  const startResize = useCallback(
    (key: string, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const measured = thRefs.current[key]?.getBoundingClientRect().width ?? 160;
      const startW = widths[key] ?? measured;

      const onMove = (ev: MouseEvent) => {
        const w = Math.max(MIN_COL_WIDTH, Math.round(startW + (ev.clientX - startX)));
        setWidths((prev) => ({ ...prev, [key]: w }));
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        document.body.style.userSelect = "";
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      document.body.style.userSelect = "none";
    },
    [widths],
  );

  const widthStyle = (key: string): React.CSSProperties | undefined => {
    const w = widths[key];
    return w ? { width: w, minWidth: w, maxWidth: w } : undefined;
  };

  // First-click direction per column. Status ranks active→pause→new→terminated
  // ascending (STATUS_ORDER), so asc-first surfaces the most-relevant (active)
  // creatives; every other column is biggest-first (desc). Covers both the
  // general "status" key and the per-platform "<platform>.status" keys.
  const firstDir = (key: string): SortDir =>
    key === "status" || key.endsWith(".status") ? "asc" : "desc";

  const sortHref = (key: string): string => {
    const next = new URLSearchParams(searchParams.toString());
    const dflt = firstDir(key);
    if (sort.key === key) {
      // Cycle: <first> → <other> → reset
      if (sort.dir === dflt) {
        next.set("sort", key);
        next.set("dir", dflt === "desc" ? "asc" : "desc");
      } else {
        next.delete("sort");
        next.delete("dir");
      }
    } else {
      next.set("sort", key);
      next.set("dir", dflt);
    }
    const qs = next.toString();
    return qs ? `/summary?${qs}` : "/summary";
  };

  const SortIcon = ({ active, dir }: { active: boolean; dir: SortDir }) => {
    if (!active)
      return <ArrowUpDown className="w-3 h-3 text-ink-3 opacity-60" aria-hidden />;
    return dir === "asc" ? (
      <ArrowUp className="w-3 h-3 text-brand" aria-hidden />
    ) : (
      <ArrowDown className="w-3 h-3 text-brand" aria-hidden />
    );
  };

  if (rows.length === 0) {
    return (
      <EmptyState size="lg" title="No creatives match these filters." kind="filtered" />
    );
  }

  // The Creative name column is mandatory — it's the row identity. Every
  // other identity column can be hidden via the URL.
  const ALL_IDENTITY_COLS: Array<{
    key: string;
    label: string;
    hideKey?: IdentityColumnKey;
    /** A default-hidden (offered) column — shown only when opened. */
    optIn?: AdsOptInKey;
    /** Header is plain text (no sort link). */
    unsortable?: boolean;
  }> = [
    { key: "name", label: "Creative" },
    { key: "product", label: "Product", hideKey: "product" },
    { key: "type", label: "Type", hideKey: "type" },
    // Priority is a per-CREATIVE field, so it belongs with the pinned identity
    // columns — never inside a per-platform metric group.
    { key: "priority", label: "Priority", hideKey: "priority" },
    // Stage is per-CREATIVE too — beside Priority, never in a platform group.
    { key: "stage", label: "Stage", hideKey: "stage" },
    { key: "launch", label: "Launch date", hideKey: "launch" },
    { key: "creator", label: "Creator", hideKey: "creator" },
    // ── Offered, hidden by default (2026-11) ──
    { key: "email", label: IDENTITY_OPT_IN_LABELS.email, optIn: "email" },
    { key: "angles", label: IDENTITY_OPT_IN_LABELS.angles, optIn: "angles" },
    { key: "notes", label: IDENTITY_OPT_IN_LABELS.notes, optIn: "notes" },
    { key: "thumbnail", label: IDENTITY_OPT_IN_LABELS.thumbnail, optIn: "thumbnail", unsortable: true },
    { key: "created", label: IDENTITY_OPT_IN_LABELS.created, optIn: "created" },
  ];
  const identityCols = ALL_IDENTITY_COLS.filter((c) =>
    c.optIn ? shownColumns.has(c.optIn) : !c.hideKey || !hiddenIdentity?.has(c.hideKey),
  );

  // Reorderable column groups: each selected platform PLUS (when shown) the
  // blended "total" group. The ◀▶ controls move any of them — total included.
  // The group order comes from the columns hook now (URL-less, remembered per
  // user per brand); the ◀▶ header controls and the popover's arrows move the
  // same list.
  const orderedGroups: string[] = [
    ...cols.order.filter((g) => groupKeys.includes(g)),
    ...groupKeys.filter((g) => !cols.order.includes(g)),
  ];
  const moveGroup = (g: string, dir: -1 | 1) => {
    cols.tableProps.onMoveColumn(g, dir);
  };

  // Totals / weighted-average footer over the currently visible (filtered)
  // rows. Additive metrics sum; ratio metrics recombine via component sums —
  // the guarded ones (VOC, CvR, hook, hold, complete) through each block's
  // ratio parts.
  const footerByPlatform: Partial<Record<string, PlatformMetricBlock>> = {};
  for (const pf of platforms) {
    footerByPlatform[pf] = aggregateBlocks(
      rows.map((r) => r.perPlatform[pf as keyof typeof r.perPlatform]),
    );
  }
  const footerTotal = aggregateBlocks(rows.map((r) => r.total));

  // CSV export: flatten the grouped per-platform columns into `<Group> <Metric>`
  // headers (raw numeric values). Respects the current filters/sort (rows are
  // already sorted), the visible identity + metric columns, and the visible
  // platform groups + Blended total in their display order.
  const csvColumns: CsvColumn<SummaryRow>[] = [
    { key: "name", label: "Creative", value: (r) => r.name },
    ...identityCols
      // Angles already has its own CSV column (below), shown or not.
      .filter((c) => c.key !== "name" && c.key !== "angles")
      .map((c) => ({
        key: c.key,
        label: c.label,
        value: (r: SummaryRow) =>
          c.key === "product"
            ? r.productName
            : c.key === "type"
              ? r.type
              : c.key === "priority"
                ? // Unrated stays an EMPTY cell — never 0.
                  (r.priority ?? "")
                : c.key === "stage"
                  ? // Full names; unassigned is an empty cell.
                    r.stages.join(", ")
                  : c.key === "launch"
                    ? r.launchDate
                    : c.key === "creator"
                      ? r.creatorName
                      : c.key === "email"
                        ? r.creatorEmail
                        : c.key === "notes"
                          ? r.notes
                          : c.key === "thumbnail"
                            ? r.thumbnailUrl
                            : c.key === "created"
                              ? isoDate(r.createdAt)
                              : null,
      })),
    { key: "status", label: "Status", value: (r: SummaryRow) => r.generalStatus },
    { key: "angles", label: "Angles", value: (r: SummaryRow) => r.angles.join(" | ") },
    ...orderedGroups.flatMap((g) => {
      const groupLabel =
        g === "total"
          ? "Blended"
          : (PLATFORM_LABEL[g as keyof typeof PLATFORM_LABEL] ?? g);
      // The Rate leads each group, as on screen (user decision, 2026-12).
      const rateCol: CsvColumn<SummaryRow>[] = showRate
        ? [
            {
              key: `${g}:rate`,
              label: `${groupLabel} Rate`,
              value: (r: SummaryRow) =>
                RATING_META[
                  rateBlock(r.fairTest[g as keyof SummaryRow["fairTest"]], rulesForScope(ratingConfig, g))
                ].label,
            },
          ]
        : [];
      return [...rateCol, ...visibleMetrics.map((m) => ({
        key: `${g}:${m.key}`,
        label: `${groupLabel} ${m.label}`,
        value: (r: SummaryRow) => {
          const block =
            g === "total"
              ? r.total
              : r.perPlatform[g as keyof typeof r.perPlatform];
          return block ? pickMetric(block, m.key) : null;
        },
      }))];
    }),
  ];
  const csvContent = rowsToCsv(rows, csvColumns);

  return (
    <div className={TABLE_FRAME}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 pb-2 pt-3">
        <h2 className="text-base font-bold tracking-tight text-ink">All creatives</h2>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          <DownloadCsvButton
            csvContent={csvContent}
            filename={`summary-${todayStamp()}.csv`}
          />
        </div>
      </div>
      {/* The corner control anchors to the scroller, so it sits in the
          table's header row and not in the card's title. */}
      <div className="relative isolate">
      <div className={TABLE_SCROLLER}>
      <table className="soft-table w-full min-w-max text-[13px] tabular-nums">
        {/* Two-row header: top row = group banners; bottom = column labels.
            The whole <thead> is sticky so it stays frozen while the body
            scrolls; an opaque background keeps rows from showing through. */}
        <thead className="sticky top-0 z-20 bg-surface">
          <tr>
            {/* The Creative (name) banner pins left; the remaining identity
                columns share a blank banner so the per-column labels in the
                next row still align under it. */}
            <th
              style={widthStyle("name")}
              // `h-8` matches a DataTable header row: the corner control floats
              // in THIS row, and a 24px banner would make it straddle both.
              className="sticky left-0 z-30 bg-surface px-3 py-1.5 text-eyebrow text-ink-3 text-left"
            >
              <span className="sr-only">Creative</span>
            </th>
            {identityCols.length > 1 && (
              <th
                colSpan={identityCols.length - 1}
                className="px-3 py-1.5 text-eyebrow text-ink-3 text-left"
              />
            )}
            {groupColSpan > 0 &&
              orderedGroups.map((g, idx) => {
                const isTotal = g === "total";
                const groupLabel = isTotal
                  ? "Blended total"
                  : PLATFORM_LABEL[g as keyof typeof PLATFORM_LABEL];
                return (
                  <th
                    key={g}
                    colSpan={groupColSpan}
                    className={
                      "px-1 py-1 text-eyebrow border-l border-line text-left text-ink"
                    }
                  >
                    {/* A band in the platform's own colour spans its columns. */}
                    <span
                      className="flex h-8 items-center gap-1 rounded-full bg-surface-3 px-2.5"
                      style={
                        isTotal
                          ? undefined
                          : {
                              background: `color-mix(in srgb, ${PLATFORM_COLOR[g as keyof typeof PLATFORM_COLOR]} 16%, transparent)`,
                            }
                      }
                    >
                      <button
                        type="button"
                        onClick={() => moveGroup(g, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${groupLabel} left`}
                        className="text-ink-3 hover:text-ink disabled:opacity-20 disabled:cursor-default leading-none"
                      >
                        ◀
                      </button>
                      {!isTotal && <PlatformLogo platform={g} />}
                      {isTotal ? <Explain k="ads.blendedTotal">{groupLabel}</Explain> : groupLabel}
                      <button
                        type="button"
                        onClick={() => moveGroup(g, 1)}
                        disabled={idx === orderedGroups.length - 1}
                        aria-label={`Move ${groupLabel} right`}
                        className="text-ink-3 hover:text-ink disabled:opacity-20 disabled:cursor-default leading-none"
                      >
                        ▶
                      </button>
                    </span>
                  </th>
                );
              })}
          </tr>
          <tr className="text-left text-label text-ink-2">
            {identityCols.map((c) => {
              const resizable = RESIZABLE_IDENTITY.has(c.key);
              return (
                <IdentityTh
                  key={c.key}
                  label={c.label}
                  active={sort.key === c.key}
                  dir={sort.dir}
                  href={sortHref(c.key)}
                  icon={SortIcon}
                  width={widths[c.key]}
                  style={widthStyle(c.key)}
                  resizable={resizable}
                  sortable={!c.unsortable}
                  pinned={c.key === "name"}
                  explain={c.key === "priority" ? "ads.priority" : undefined}
                  onResizeStart={(e) => startResize(c.key, e)}
                  thRef={(el) => {
                    thRefs.current[c.key] = el;
                  }}
                />
              );
            })}
            {orderedGroups.map((g) => (
              <RateAndMetricsHead
                key={`head-${g}`}
                scope={g}
                showRate={showRate}
                visibleMetrics={visibleMetrics}
                sort={sort}
                sortHref={sortHref}
                SortIcon={SortIcon}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.creativeId}>
            <tr className="group">
              {/* Identity — render only the visible columns */}
              {identityCols.map((c) => {
                const w = RESIZABLE_IDENTITY.has(c.key) ? widths[c.key] : undefined;
                const style = w ? { width: w, minWidth: w, maxWidth: w } : undefined;
                const nowrap = w ? "" : "whitespace-nowrap";
                switch (c.key) {
                  case "name":
                    return (
                      <td
                        key="name"
                        style={style}
                        className={cn(
                          "px-3 py-2 sticky left-0 z-10 bg-surface group-hover:bg-surface-2",
                          nowrap,
                        )}
                      >
                        <span className="inline-flex items-center gap-2 max-w-full">
                          {breakdown && <RowSplitToggle id={r.creativeId} noun={splitNoun} />}
                          {/* Dynamic general status — a square letter chip
                              (label in its title); sits before the name and
                              pins with it so the live state stays visible while
                              scrolling the metrics horizontally. */}
                          <StatusSquare
                            status={r.generalStatus}
                            className="shrink-0"
                          />
                          <Link
                            prefetch="intent"
                            href={withDateRange(
                              `/library/${encodeURIComponent(r.name)}`,
                              rangeFrom,
                              rangeTo,
                            )}
                            title={r.name}
                            className={
                              "font-semibold text-ink hover:text-module-ink transition-colors " +
                              // No pinned WIDTH set? Then cap it: this cell is
                              // sticky, and one 80-character name pushed every
                              // number off the screen. Dragging widens it.
                              (w
                                ? "block truncate"
                                : "block max-w-[9rem] truncate sm:max-w-[17rem]")
                            }
                          >
                            {r.name}
                          </Link>
                        </span>
                      </td>
                    );
                  case "product":
                    return (
                      <td
                        key="product"
                        style={style}
                        title={w ? r.productName : undefined}
                        className={`px-3 py-2 text-ink-2 ${w ? "truncate" : "whitespace-nowrap"}`}
                      >
                        {r.productName}
                      </td>
                    );
                  case "type":
                    return (
                      <td
                        key="type"
                        className="px-3 py-2 text-ink-2 whitespace-nowrap capitalize"
                      >
                        {r.type}
                      </td>
                    );
                  case "priority":
                    return (
                      <td
                        key="priority"
                        className="px-3 py-2 whitespace-nowrap"
                      >
                        <PriorityStars value={r.priority} />
                      </td>
                    );
                  case "stage":
                    return (
                      <td key="stage" className="px-3 py-2 whitespace-nowrap">
                        <StageChips stages={r.stages} />
                      </td>
                    );
                  case "launch":
                    return (
                      <td
                        key="launch"
                        className="px-3 py-2 text-ink-2 whitespace-nowrap tabular-nums"
                      >
                        {r.launchDate ?? <span className="text-ink-3">—</span>}
                      </td>
                    );
                  case "creator":
                    return (
                      <td
                        key="creator"
                        style={style}
                        title={w ? (r.creatorName ?? "—") : undefined}
                        className={`px-3 py-2 text-ink-3 ${w ? "truncate" : "whitespace-nowrap"}`}
                      >
                        {r.creatorName ?? "—"}
                      </td>
                    );
                  case "email":
                    return (
                      <td
                        key="email"
                        className="px-3 py-2 text-ink-3 whitespace-nowrap"
                      >
                        {r.creatorEmail ?? "—"}
                      </td>
                    );
                  case "angles":
                    return (
                      <td key="angles" className="px-3 py-2 whitespace-nowrap">
                        <AngleChips angles={r.angles} />
                      </td>
                    );
                  case "notes":
                    return (
                      <td key="notes" className="px-3 py-2">
                        {r.notes ? (
                          <span className="block max-w-[16rem] truncate text-ink-2" title={r.notes}>
                            {r.notes}
                          </span>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </td>
                    );
                  case "thumbnail":
                    return (
                      <td key="thumbnail" className="px-3 py-2 whitespace-nowrap">
                        <ExternalCell url={r.thumbnailUrl} />
                      </td>
                    );
                  case "created":
                    return (
                      <td
                        key="created"
                        className="px-3 py-2 text-ink-2 whitespace-nowrap tabular-nums"
                      >
                        {isoDate(r.createdAt)}
                      </td>
                    );
                  default:
                    return null;
                }
              })}

              {/* Per platform */}
              {orderedGroups.map((g) => (
                <RateAndMetricsCells
                  key={`${r.creativeId}.${g}`}
                  scope={g}
                  block={
                    g === "total"
                      ? r.total
                      : r.perPlatform[g as keyof typeof r.perPlatform]
                  }
                  fairTest={r.fairTest[g as keyof SummaryRow["fairTest"]]}
                  // Per-platform status. Undefined for "total" (blended) → no dot.
                  // Undefined for a selected platform → creative never ran there → New.
                  platformStatus={
                    g === "total"
                      ? undefined
                      : (r.perPlatformStatus[g as keyof typeof r.perPlatformStatus] ?? "new")
                  }
                  showRate={showRate}
                  ratingConfig={ratingConfig}
                  visibleMetrics={visibleMetrics}
                  muted={g === "total"}
                />
              ))}
            </tr>
            {/* Its split, right under it: the same blocks per period or ad
                set, muted, with no verdict (a Rate judges the whole range). */}
            {breakdown?.open === r.creativeId &&
              breakdown.rows.map((d) => (
                <tr key={`${r.creativeId}:${d.key}`} className="[&>td]:bg-surface-2">
                  {identityCols.map((c) =>
                    c.key === "name" ? (
                      <td
                        key="name"
                        className="px-3 py-2 pl-9 sticky left-0 z-10 bg-surface-2 whitespace-nowrap text-ink-2 tabular-nums"
                      >
                        <span className="block max-w-[9rem] truncate sm:max-w-[17rem]" dir="auto" title={splitLabel(d)}>
                          {splitLabel(d)}
                        </span>
                      </td>
                    ) : (
                      <td key={c.key} className="px-3 py-2" />
                    ),
                  )}
                  {orderedGroups.map((g) => (
                    <RateAndMetricsCells
                      key={`${r.creativeId}:${d.key}.${g}`}
                      scope={g}
                      block={g === "total" ? d.total : d.perPlatform[g as keyof typeof d.perPlatform]}
                      fairTest={undefined}
                      showRate={showRate}
                      noVerdict
                      ratingConfig={ratingConfig}
                      visibleMetrics={visibleMetrics}
                      muted
                    />
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr>
              {identityCols.map((c, i) => (
                <td
                  key={`foot-${c.key}`}
                  className={cn(
                    "sticky bottom-0 z-10 px-3 py-2 text-ink whitespace-nowrap",
                    // The name (Totals) cell pins left too, so it stays in the
                    // bottom-left corner during horizontal scroll.
                    i === 0 && "left-0 z-20",
                  )}
                >
                  {i === 0 ? <TotalLabel /> : ""}
                </td>
              ))}
              {orderedGroups.map((g) => (
                <FooterCells
                  key={`foot-${g}`}
                  scope={g}
                  block={g === "total" ? footerTotal : footerByPlatform[g]}
                  showRate={showRate}
                  visibleMetrics={visibleMetrics}
                  muted={g === "total"}
                />
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      </div>
      {/* The table's own corner control, in its header row — the toolbar's
          Columns pill is gone and so is the slim row it used to own. */}
      <TableCorner>
        <TableColumnsControl
          columnsKey={TABLE_KEYS.ADS_SUMMARY}
          items={controlItems}
          hidden={cols.hidden}
          dirty={cols.tableProps.columnsDirty}
          onToggle={cols.tableProps.onToggleColumn}
          onMove={cols.tableProps.onMoveColumn}
          onReset={cols.tableProps.onResetColumns}
        />
      </TableCorner>
      </div>
    </div>
  );
}

/**
 * A sortable identity-column header with an optional drag-to-resize handle.
 * When a width is pinned, the label truncates within it.
 */
function IdentityTh({
  label,
  active,
  dir,
  href,
  icon: SortIcon,
  width,
  style,
  resizable,
  sortable = true,
  pinned = false,
  explain,
  onResizeStart,
  thRef,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  href: string;
  icon: (props: { active: boolean; dir: SortDir }) => React.ReactElement;
  width?: number;
  style?: React.CSSProperties;
  resizable: boolean;
  /** False → a plain label, no sort link (the thumbnail column). */
  sortable?: boolean;
  /** Freeze this header to the left edge during horizontal scroll. */
  pinned?: boolean;
  /** Explanation mode: a sign after the label, outside the sort link. */
  explain?: ExplainKey;
  onResizeStart: (e: React.MouseEvent) => void;
  thRef: (el: HTMLTableCellElement | null) => void;
}) {
  return (
    <th
      ref={thRef}
      style={style}
      aria-sort={sortable ? ariaSort(active, dir) : undefined}
      className={cn(
        "relative font-medium px-3 py-2 text-left",
        !width && "whitespace-nowrap",
        pinned && "sticky left-0 z-30 bg-surface",
      )}
    >
      {sortable ? (
        <SortLink
          href={href}
          className={
            "inline-flex items-center gap-1 max-w-full hover:text-ink transition-colors " +
            (active ? "text-brand" : "")
          }
        >
          <span className={width ? "truncate" : ""}>{label}</span>
          <SortIcon active={active} dir={dir} />
        </SortLink>
      ) : (
        <span className={width ? "truncate" : ""}>{label}</span>
      )}
      {explain && <ExplainSign k={explain} className="ml-1 align-middle" />}
      {resizable && (
        <span
          role="separator"
          aria-orientation="vertical"
          aria-label={`Resize ${label} column`}
          onMouseDown={onResizeStart}
          className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize select-none hover:bg-brand/40 active:bg-brand/60"
        />
      )}
    </th>
  );
}

type MetricColumn = (typeof METRIC_COLUMNS)[number];

/**
 * One group's header cells: a non-sortable "Rate" column (when shown) leading
 * the group, then its sortable metric headers. The leading column owns the
 * group's left border so the divider lands between platform groups.
 */
function RateAndMetricsHead({
  scope,
  showRate,
  visibleMetrics,
  sort,
  sortHref,
  SortIcon,
}: {
  scope: string;
  showRate: boolean;
  visibleMetrics: MetricColumn[];
  sort: { key: string; dir: SortDir };
  sortHref: (key: string) => string;
  SortIcon: (props: { active: boolean; dir: SortDir }) => React.ReactElement;
}) {
  return (
    <>
      {showRate && (
        <>
          {/* Thin Status column leads the group (owns the divider). Sortable
              per platform (by that platform's status); the blended total has no
              per-platform status, so its header is plain text. */}
          {scope === "total" ? (
            <th className="font-medium px-2 py-2 text-center border-l border-line text-ink-3">
              St.
            </th>
          ) : (
            <th
              className="font-medium px-2 py-2 text-center border-l border-line"
              title="Status on this platform — N: new · A: active · P: pause · T: terminated"
              aria-sort={ariaSort(sort.key === `${scope}.status`, sort.dir)}
            >
              <SortLink
                href={sortHref(`${scope}.status`)}
                className={
                  "inline-flex items-center gap-1 hover:text-ink transition-colors " +
                  (sort.key === `${scope}.status` ? "text-brand" : "")
                }
              >
                St.
                <SortIcon active={sort.key === `${scope}.status`} dir={sort.dir} />
              </SortLink>
            </th>
          )}
          <th
            className="font-medium px-3 py-2 whitespace-nowrap text-center"
            aria-sort={ariaSort(sort.key === `${scope}.rate`, sort.dir)}
          >
            <SortLink
              href={sortHref(`${scope}.rate`)}
              className={
                "inline-flex items-center gap-1 hover:text-ink transition-colors " +
                (sort.key === `${scope}.rate` ? "text-brand" : "")
              }
            >
              Rate
              <SortIcon active={sort.key === `${scope}.rate`} dir={sort.dir} />
            </SortLink>
            <ExplainSign k="ads.rate" className="ml-1 align-middle" />
          </th>
        </>
      )}
      {visibleMetrics.map((m, i) => (
        <SortableTh
          key={`${scope}.${m.key}`}
          label={m.label}
          active={sort.key === `${scope}.${m.key}`}
          dir={sort.dir}
          href={sortHref(`${scope}.${m.key}`)}
          icon={SortIcon}
          groupBorder={i === 0 && !showRate}
          explain={METRIC_EXPLAIN[m.key]}
        />
      ))}
    </>
  );
}

/** A right-aligned, sortable numeric metric header. */
function SortableTh({
  label,
  active,
  dir,
  href,
  icon: SortIcon,
  groupBorder = false,
  explain,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  href: string;
  icon: (props: { active: boolean; dir: SortDir }) => React.ReactElement;
  groupBorder?: boolean;
  explain?: ExplainKey;
}) {
  return (
    <th
      aria-sort={ariaSort(active, dir)}
      className={
        "font-medium px-3 py-2 whitespace-nowrap text-right " +
        (groupBorder ? "border-l border-line " : "")
      }
    >
      <SortLink
        href={href}
        className={
          "inline-flex items-center gap-1 hover:text-ink transition-colors " +
          (active ? "text-brand" : "")
        }
      >
        {label}
        <SortIcon active={active} dir={dir} />
      </SortLink>
      {explain && <ExplainSign k={explain} className="ml-1 align-middle" />}
    </th>
  );
}

/**
 * One group's body cells for a single creative: the Rate badge (when shown)
 * then the metric values. `muted` dims the blended-total group.
 */
function RateAndMetricsCells({
  scope,
  block,
  fairTest,
  platformStatus,
  showRate,
  ratingConfig,
  visibleMetrics,
  muted = false,
  noVerdict = false,
}: {
  scope: string;
  block: PlatformMetricBlock | undefined;
  /** The fair-test block the Rate is judged on (never the range block). */
  fairTest: RatableBlock | undefined;
  /** This creative's status on this platform.
   *  undefined → "total" group (no dot); "new" → never ran on this platform. */
  platformStatus?: PlatformStatus | "new";
  showRate: boolean;
  ratingConfig: RatingConfig;
  visibleMetrics: MetricColumn[];
  muted?: boolean;
  /** A split row (Break down by): its Status and Rate cells stay empty. */
  noVerdict?: boolean;
}) {
  // The per-platform status square: a letter chip (state in its title),
  // including "new" (grey "N"). Undefined for the blended "total" group.
  const statusSquare = platformStatus ? (
    <StatusSquare status={platformStatus} />
  ) : null;
  return (
    <>
      {showRate && (
        <>
          {/* Thin Status column leads the group (owns the divider). */}
          <td className="px-2 py-2 text-center whitespace-nowrap border-l border-line">
            {statusSquare}
          </td>
          <td className="px-3 py-2 text-center whitespace-nowrap">
            {noVerdict ? null : (
              <RateChip block={fairTest} rules={rulesForScope(ratingConfig, scope)} />
            )}
          </td>
        </>
      )}
      {visibleMetrics.map((m, mi) => {
        const v = block ? pickMetric(block, m.key) : null;
        // When the Rate (and Status) columns are hidden, the status chip rides
        // along in the first metric cell so it never fully disappears.
        const leadsGroup = mi === 0 && !showRate;
        return (
          <td
            key={`${scope}.${m.key}`}
            className={
              "px-3 py-2 text-right whitespace-nowrap tabular-nums " +
              (muted ? "text-ink-2 " : "text-ink ") +
              (leadsGroup ? "border-l border-line" : "")
            }
          >
            {leadsGroup && statusSquare ? (
              <span className="inline-flex items-center justify-end gap-1.5">
                {statusSquare}
                {m.format(v)}
              </span>
            ) : (
              m.format(v)
            )}
          </td>
        );
      })}
    </>
  );
}

/**
 * Sum component metrics across a set of blocks and recompute the weighted
 * ratios (per the aggregation rules — never an average of per-row ratios).
 * The guarded ratios (VOC, CvR, hook, hold, complete) recombine their scoped
 * component pairs (`parts`), so the footer equals what the database computes
 * over the same rows; with no parts on any block they read "—".
 */
function aggregateBlocks(
  blocks: Array<PlatformMetricBlock | undefined>,
): PlatformMetricBlock {
  let spend = 0;
  let impressions = 0;
  let clicks = 0;
  let conversions = 0;
  let hasConv = false;
  let conversionValue = 0;
  let hasConvVal = false;
  let landingPageViews = 0;
  let parts: Record<string, number> | null = null;
  for (const b of blocks) {
    if (!b) continue;
    if (b.parts) {
      parts ??= {};
      for (const [k, v] of Object.entries(b.parts)) parts[k] = (parts[k] ?? 0) + v;
    }
    spend += b.spend ?? 0;
    impressions += b.impressions ?? 0;
    clicks += b.clicks ?? 0;
    landingPageViews += b.landingPageViews ?? 0;
    if (b.conversions !== null && b.conversions !== undefined) {
      conversions += b.conversions;
      hasConv = true;
    }
    if (b.conversionValue !== null && b.conversionValue !== undefined) {
      conversionValue += b.conversionValue;
      hasConvVal = true;
    }
  }
  return {
    spend,
    impressions,
    clicks,
    conversions: hasConv ? conversions : null,
    conversionValue: hasConvVal ? conversionValue : null,
    ctr: impressions > 0 ? clicks / impressions : null,
    cpm: impressions > 0 ? (spend / impressions) * 1000 : null,
    cpc: clicks > 0 ? spend / clicks : null,
    cpa: hasConv && conversions > 0 ? spend / conversions : null,
    roas: hasConvVal && spend > 0 ? conversionValue / spend : null,
    aov: hasConvVal && hasConv && conversions > 0 ? conversionValue / conversions : null,
    hookRate: partRatio(parts, "hookNum", "hookDen"),
    holdRate: partRatio(parts, "holdNum", "holdDen"),
    completeRate: partRatio(parts, "completeNum", "completeDen"),
    landingPageViews,
    voc: partRatio(parts, "vocNum", "vocDen"),
    cvr: partRatio(parts, "cvrNum", "cvrDen"),
  };
}

/** Σnum / Σden over summed ratio parts; null (→ "—") when there are none or
 *  the denominator is 0 — the `NULLIF(den, 0)` rule. */
function partRatio(
  parts: Record<string, number> | null,
  num: string,
  den: string,
): number | null {
  if (!parts) return null;
  const d = parts[den] ?? 0;
  return d > 0 ? (parts[num] ?? 0) / d : null;
}

/** Footer (totals) cells for one group — mirrors RateAndMetricsCells column-for-column. */
function FooterCells({
  scope,
  block,
  showRate,
  visibleMetrics,
  muted = false,
}: {
  scope: string;
  block: PlatformMetricBlock | undefined;
  showRate: boolean;
  visibleMetrics: MetricColumn[];
  muted?: boolean;
}) {
  return (
    <>
      {showRate && (
        <>
          <td className="sticky bottom-0 z-10 px-2 py-2 text-center border-l border-line text-ink-3">
            —
          </td>
          <td className="sticky bottom-0 z-10 px-3 py-2 text-center whitespace-nowrap text-ink-3">
            —
          </td>
        </>
      )}
      {visibleMetrics.map((m, mi) => {
        const v = block ? pickMetric(block, m.key) : null;
        return (
          <td
            key={`foot.${scope}.${m.key}`}
            className={
              "sticky bottom-0 z-10 px-3 py-2 text-right whitespace-nowrap tabular-nums font-semibold " +
              (muted ? "text-ink-2 " : "text-ink ") +
              (mi === 0 && !showRate ? "border-l border-line" : "")
            }
          >
            {m.format(v)}
          </td>
        );
      })}
    </>
  );
}

/** A sortable header's state in words for assistive tech (R-026). */
function ariaSort(active: boolean, dir: SortDir): "ascending" | "descending" | "none" {
  if (!active) return "none";
  return dir === "asc" ? "ascending" : "descending";
}

/**
 * A sort header's link (D12): a real `href` — a new tab, a copied link and a
 * fresh load all get the sorted page from the server — but a plain click
 * re-sorts in place with a SHALLOW push, no server render.
 */
function SortLink({
  href,
  children,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      {...rest}
      onClick={(e) => {
        if (!isPlainClick(e)) return;
        e.preventDefault();
        shallowHref(href, "push");
      }}
    >
      {children}
    </a>
  );
}
