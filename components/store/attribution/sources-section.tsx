"use client";

import { useMemo, useState } from "react";
import { Download, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TotalLabel } from "@/components/ui/total-label";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import type { DateRangeValue } from "@/lib/date-presets";
import { int, pct1, plural, sar, signedPct, sarBare } from "@/lib/format";
import { downloadCsv, matrixToCsv, todayStamp } from "@/lib/csv-export";
import { aov } from "@/lib/store-insights";
import {
  OTHER_VALUE,
  TOP_SOURCE_SERIES,
  foldSources,
  halfSplitTrend,
  isPlatformBucket,
  nonAdSources,
  share,
  sourceKey,
  sourceLabel,
  utmBucketColor,
  utmBucketLabel,
  channelSplit,
  type ChannelSplit,
  type FoldedSourceRow,
  type UtmBucket,
  type UtmBucketDay,
  type UtmCoverage,
  type UtmSourceRow,
} from "@/lib/store-utms";
import type { UtmSourceDay } from "@/db/queries/store-utms";
import { EmptyState } from "@/components/ui/empty-state";
import { STORE_CARD_TITLE, StoreHeading } from "@/components/store/store-card";
import { panelClass } from "@/components/ui/panel";
import { CHANNEL_SPLIT_KEYS, channelSplitColumns } from "./channel-columns";
import { SourceFixes } from "./source-fixes";

/** The channel split is context — on by request. */
const SOURCES_DEFAULT_HIDDEN = ["websiteShare", ...CHANNEL_SPLIT_KEYS];

interface SourceTableRow extends FoldedSourceRow, ChannelSplit {
  label: string;
  ordersShare: number | null;
  aov: number | null;
  websiteShare: number | null;
  trend: number | null;
}

/** How a bucket reads in the Platform column: a dot and a name, or a dash. */
function BucketCell({ bucket }: { bucket: UtmBucket | null }) {
  if (bucket === null) return <span className="text-ink-3">—</span>;
  if (isPlatformBucket(bucket)) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <PlatformLogo platform={bucket} />
        {utmBucketLabel(bucket)}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-ink-2">
      <span
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ background: utmBucketColor(bucket) }}
        aria-hidden
      />
      {utmBucketLabel(bucket)}
    </span>
  );
}

/**
 * The sources behind the numbers (list 3.21–3.26): every UTM source with its
 * platform, what comes in without ads, the values to fix, and — for whoever
 * holds the grant — the two settings that decide where each one lands.
 */
export function SourcesSection({
  daily,
  breakdown,
  totalValues,
  sourceDaily,
  range,
  coverage,
  sourceFieldLabel,
  canConfig,
  onMappings,
}: {
  /** The range's days (no history) — the totals row's trend. */
  daily: readonly UtmBucketDay[];
  breakdown: UtmSourceRow[];
  totalValues: number;
  sourceDaily: UtmSourceDay[];
  range: DateRangeValue;
  coverage: UtmCoverage;
  sourceFieldLabel: string;
  canConfig: boolean;
  /** Opens the page's Mappings panel. */
  onMappings: () => void;
}) {
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "orders", dir: "desc" });

  // ── Table ──────────────────────────────────────────────────────────────────
  const website = useMemo(() => breakdown.reduce((a, r) => a + r.website, 0), [breakdown]);
  const application = useMemo(
    () => breakdown.reduce((a, r) => a + r.application, 0),
    [breakdown],
  );
  const folded = useMemo(
    () =>
      foldSources(breakdown, TOP_SOURCE_SERIES, {
        orders: coverage.orders,
        revenue: coverage.revenue,
        website,
        application,
        values: totalValues,
      }),
    [breakdown, coverage.orders, coverage.revenue, website, application, totalValues],
  );

  /** Per-source half-vs-half trend, from the per-day series of the top sources. */
  const trendByKey = useMemo(() => {
    const byKey = new Map<string, Array<{ day: string; orders: number }>>();
    for (const d of sourceDaily) {
      const k = sourceKey(d.value);
      const list = byKey.get(k);
      if (list) list.push({ day: d.day, orders: d.orders });
      else byKey.set(k, [{ day: d.day, orders: d.orders }]);
    }
    const out = new Map<string, number | null>();
    for (const [k, list] of byKey) out.set(k, halfSplitTrend(list, range).pct);
    return out;
  }, [sourceDaily, range]);
  const totalTrend = useMemo(
    () =>
      halfSplitTrend(
        daily.map((d) => ({ day: d.day, orders: d.orders })),
        range,
      ).pct,
    [daily, range],
  );

  const rows = useMemo(
    (): SourceTableRow[] =>
      folded.map((r) => ({
        ...r,
        label:
          r.value === OTHER_VALUE
            ? `Other (${r.foldedCount} value${r.foldedCount === 1 ? "" : "s"})`
            : sourceLabel(r.value, sourceFieldLabel),
        ordersShare: share(r.orders, coverage.orders),
        aov: aov(r.revenue, r.orders),
        websiteShare: share(r.website, r.orders),
        ...channelSplit(r, coverage.revenue),
        trend: r.value === OTHER_VALUE ? null : (trendByKey.get(sourceKey(r.value)) ?? null),
      })),
    [folded, sourceFieldLabel, coverage.orders, coverage.revenue, trendByKey],
  );
  const foldedRow = folded.find((r) => r.value === OTHER_VALUE);

  const columns = useMemo((): DataColumn<SourceTableRow>[] => {
    // "Other" is a summary, not a value: it sinks in every sort (null sort value).
    const sortOf = <V,>(r: SourceTableRow, v: V) => (r.value === OTHER_VALUE ? null : v);
    return [
      {
        key: "source",
        label: sourceFieldLabel,
        pinned: true,
        sortable: true,
        sortValue: (r) => sortOf(r, r.label),
        defaultSortDir: "asc",
        total: () => <TotalLabel />,
        csv: (r) => r.label,
        render: (r) => (
          <span
            className={cn(
              "block max-w-[11rem] truncate sm:max-w-none",
              r.value === null || r.value === OTHER_VALUE ? "text-ink-2" : "text-ink",
            )}
            title={r.label}
          >
            {r.label}
          </span>
        ),
      },
      {
        key: "platform",
        label: "Platform",
        sortable: true,
        sortValue: (r) => sortOf(r, r.bucket === null ? null : utmBucketLabel(r.bucket)),
        defaultSortDir: "asc",
        csv: (r) => (r.bucket === null ? "" : utmBucketLabel(r.bucket)),
        render: (r) => <BucketCell bucket={r.bucket} />,
      },
      {
        key: "orders",
        label: "Orders",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.orders),
        render: (r) => <span className="tabular-nums">{int(r.orders)}</span>,
        total: () => <span className="tabular-nums">{int(coverage.orders)}</span>,
      },
      {
        key: "ordersShare",
        label: "% of orders",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.ordersShare),
        csv: (r) => r.ordersShare,
        render: (r) => (
          <div className="flex items-center justify-end gap-2">
            <span className="relative h-1.5 w-16 shrink-0 rounded-full bg-surface-2" aria-hidden>
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-brand"
                style={{ width: `${Math.min(100, (r.ordersShare ?? 0) * 100)}%` }}
              />
            </span>
            <span className="tabular-nums w-12">{pct1(r.ordersShare)}</span>
          </div>
        ),
        total: () => <span className="tabular-nums">{pct1(1)}</span>,
      },
      {
        key: "revenue",
        label: "Revenue (SAR)",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.revenue),
        render: (r) => <span className="tabular-nums">{sarBare(r.revenue)}</span>,
        total: () => <span className="tabular-nums">{sarBare(coverage.revenue)}</span>,
      },
      {
        key: "aov",
        label: "AOV",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.aov),
        render: (r) => <span className="tabular-nums">{r.aov === null ? "—" : sar(r.aov)}</span>,
        total: () => {
          const a = aov(coverage.revenue, coverage.orders);
          return <span className="tabular-nums">{a === null ? "—" : sar(a)}</span>;
        },
      },
      {
        key: "websiteShare",
        label: "Website %",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.websiteShare),
        csv: (r) => r.websiteShare,
        render: (r) => <span className="tabular-nums">{pct1(r.websiteShare)}</span>,
        total: () => (
          <span className="tabular-nums">{pct1(share(website, coverage.orders))}</span>
        ),
      },
      {
        key: "trend",
        label: "Trend",
        align: "right",
        sortable: true,
        sortValue: (r) => sortOf(r, r.trend),
        csv: (r) => r.trend,
        render: (r) => (
          <span
            className="tabular-nums"
            title="Orders per day, second half of the range vs the first"
          >
            {signedPct(r.trend)}
          </span>
        ),
        total: () => <span className="tabular-nums">{signedPct(totalTrend)}</span>,
      },
      ...channelSplitColumns<SourceTableRow>({
        sortOf,
        totals: { orders: coverage.orders, revenue: coverage.revenue, website, application },
        totalRevenue: coverage.revenue,
      }),
    ];
  }, [sourceFieldLabel, coverage.orders, coverage.revenue, website, application, totalTrend]);

  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.STORE_UTM_SOURCES,
    hideable: columnKeys,
    defaults: columnKeys,
    // The channel split is context — on by request.
    defaultHidden: SOURCES_DEFAULT_HIDDEN,
  });

  /** CSV exports the FULL breakdown — every value, not the folded top-N. */
  const exportCsv = () => {
    const sorted = [...breakdown].sort((a, b) => b.orders - a.orders);
    const head = [
      sourceFieldLabel,
      "Platform",
      "Orders",
      "% of orders",
      "Revenue (SAR)",
      "AOV",
      "Website %",
      "Trend",
      "Website",
      "App",
      "App %",
      "Channel unmapped",
      "% of revenue",
    ];
    const lines = sorted.map((r): Array<string | number> => {
      const os = share(r.orders, coverage.orders);
      const a = aov(r.revenue, r.orders);
      const ws = share(r.website, r.orders);
      const t = trendByKey.get(sourceKey(r.value));
      const ch = channelSplit(r, coverage.revenue);
      return [
        sourceLabel(r.value, sourceFieldLabel),
        utmBucketLabel(r.bucket),
        r.orders,
        os ?? "",
        r.revenue,
        a ?? "",
        ws ?? "",
        t === null || t === undefined ? "" : t,
        ch.website,
        ch.application,
        ch.appShare ?? "",
        ch.unmappedChannel,
        ch.revenueShare ?? "",
      ];
    });
    downloadCsv(`attribution-sources-${todayStamp()}.csv`, matrixToCsv(head, lines));
  };

  return (
    <section id="sources" className="scroll-mt-28 space-y-4">
      <div className="space-y-2">
        <DataTable
          heading={
            <StoreHeading title="Sources">
              {canConfig && (
                <Button variant="outline" size="sm" onClick={onMappings}>
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Mappings
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={exportCsv}>
                <Download className="h-3.5 w-3.5" />
                CSV
              </Button>
            </StoreHeading>
          }
          columns={columns}
          {...cols.tableProps}
          rows={rows}
          rowKey={(r) => sourceKey(r.value)}
          sort={sort.key}
          dir={sort.dir}
          onSort={(key, dir) => setSort({ key, dir })}
          showTotals
          minWidthClass="min-w-[760px]"
          // The ONE EmptyState (R-059); the page root carries the buttons.
          empty={<EmptyState title="No orders in this range." kind="range" buttons={false} />}
        />
        {foldedRow && (
          <p className="px-1 text-xs text-ink-2">
            Showing the top {TOP_SOURCE_SERIES} values by orders; {int(foldedRow.foldedCount)}{" "}
            more are folded into “Other”. The CSV exports every value.
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-2 @5xl/main:grid-cols-3 @3xl/main:max-@5xl/main:[&>*:last-child]:col-span-2">
        <NonAdSources breakdown={breakdown} coverage={coverage} />
        <SourceFixes
          breakdown={breakdown}
          totalOrders={coverage.orders}
          canConfig={canConfig}
          onAllMappings={onMappings}
        />
      </div>
    </section>
  );
}

/** How many of the sources that aren't ads the block lists before "more". */
const NON_AD_SHOWN = 8;

/** What the brand earns without ads (list 3.26) — affiliates, Linktree, email. */
function NonAdSources({
  breakdown,
  coverage,
}: {
  breakdown: UtmSourceRow[];
  coverage: UtmCoverage;
}) {
  const rows = useMemo(() => nonAdSources(breakdown), [breakdown]);
  const revenue = rows.reduce((a, r) => a + r.revenue, 0);
  const max = Math.max(1, rows[0]?.orders ?? 0);
  const rest = rows.slice(NON_AD_SHOWN);
  return (
    <div className={cn(panelClass(), "min-w-0")}>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 className={STORE_CARD_TITLE}>Not from ads</h3>
        {rows.length > 0 && (
          <span className="text-xs tabular-nums text-ink-2">
            {plural(coverage.other, "order")} · {pct1(share(coverage.other, coverage.orders))} ·{" "}
            {sar(revenue)}
          </span>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-ink-2">No orders from sources mapped to “Not an ad platform”.</p>
      ) : (
        <ul className="space-y-2">
          {rows.slice(0, NON_AD_SHOWN).map((r) => (
            <li key={r.label} className="text-xs" title={sar(r.revenue)}>
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-ink" title={r.label}>
                  {r.label}
                </span>
                <span className="tabular-nums text-ink">{int(r.orders)}</span>
                <span className="w-24 text-right tabular-nums text-ink-2">{sar(r.revenue)}</span>
              </div>
              <span className="mt-1 block h-1 rounded-full bg-surface-2" aria-hidden>
                <span
                  className="block h-1 rounded-full bg-ink-3"
                  style={{ width: `${(r.orders / max) * 100}%` }}
                />
              </span>
            </li>
          ))}
          {rest.length > 0 && (
            <li className="text-xs text-ink-2">
              {int(rest.length)} more · {plural(rest.reduce((a, r) => a + r.orders, 0), "order")}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
