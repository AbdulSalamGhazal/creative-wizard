"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Area,
  ComposedChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SeriesLegend } from "@/components/charts/series-legend";
import { useChartView } from "@/components/charts/use-chart-view";
import { ChartFitToggle, useChartFit } from "@/components/charts/chart-fit";
import { EmptyState } from "@/components/ui/empty-state";
import { dayBucketsInRange } from "@/lib/budget";
import { int, intCompact, monthDay, pct, roas, usd, usdCompact } from "@/lib/format";
import { NO_PRODUCT_LABEL, landingPageLabel } from "@/lib/landing-code";
import { PLATFORMS_WITH_CREATIVES, PLATFORM_LABEL, seriesColor } from "@/lib/palette";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type {
  LandingPageDailyRow,
  LandingPageRollupRow,
} from "@/db/queries/landing-page-performance";

type Platform = LandingPageDailyRow["platform"];
type Metric = "spend" | "conversions" | "roas" | "ctr" | "cvr" | "cpa" | "cpc";

interface MetricDef {
  label: string;
  cell: (v: number | null) => string;
  axis: (v: number) => string;
  /**
   * A day's value from that day's component sums. Additive metrics are the
   * sum itself (an absent day is 0); a ratio is numerator / denominator —
   * the same weighted rule as the table — and NULL when the denominator is
   * 0, which the line draws as a gap, never a zero.
   */
  value: (d: Totals) => number | null;
  additive: boolean;
}

const ratio = (n: number, d: number): number | null => (d > 0 ? n / d : null);

const METRICS: Record<Metric, MetricDef> = {
  spend: { label: "Spend", cell: usd, axis: usdCompact, additive: true, value: (d) => d.spend },
  conversions: { label: "Conversions", cell: int, axis: intCompact, additive: true, value: (d) => d.conversions },
  roas: { label: "ROAS", cell: roas, axis: roas, additive: false, value: (d) => ratio(d.conversionValue, d.spend) },
  ctr: { label: "CTR", cell: pct, axis: pct, additive: false, value: (d) => ratio(d.clicks, d.impressions) },
  cvr: { label: "CvR", cell: pct, axis: pct, additive: false, value: (d) => ratio(d.conversions, d.landingPageViews) },
  cpa: { label: "CPA", cell: usd, axis: usdCompact, additive: false, value: (d) => ratio(d.spend, d.conversions) },
  cpc: { label: "CPC", cell: usd, axis: usdCompact, additive: false, value: (d) => ratio(d.spend, d.clicks) },
};
const METRIC_ORDER: Metric[] = ["spend", "conversions", "roas", "ctr", "cvr", "cpa", "cpc"];

/** A series: one page of the chosen product — its own page included. */
interface Series {
  /** The pivot property AND the <Line dataKey> — never the page's name, which
   *  Recharts would read as a lodash path (a "." in it plots nothing). */
  id: string;
  /** The page's id, or "product" for the product's own page. */
  key: string;
  label: string;
  color: string;
  /** The product's own page draws dashed: the baseline its pages are read against. */
  baseline: boolean;
}

interface PivotRow {
  date: string;
  [id: string]: number | string | null;
}

type Totals = Omit<LandingPageDailyRow, "date" | "productId" | "landingPageId" | "platform">;
const ZERO: Totals = {
  spend: 0,
  impressions: 0,
  clicks: 0,
  conversions: 0,
  conversionValue: 0,
  landingPageViews: 0,
};

const productKey = (productId: string | null) => productId ?? "none";
const pageKey = (landingPageId: string | null) => landingPageId ?? "product";

/**
 * ONE product's pages over time (2026-12, Ads list 10.12–10.13c — it replaced
 * the chart with a line for every page in the table): the product's own page
 * dashed, each of its landing pages solid, so a page is judged against its
 * sisters. A platform pick (10.13b) keeps only that platform's records, so
 * pages are compared on the same platform; "All" adds the platforms up.
 *
 * Every day in the range is a point: for Spend and Conversions a day a page
 * had no record is a zero, because an absent day of an additive metric IS
 * zero; for a ratio (ROAS, CTR, CvR, CPA, CPC) such a day is a gap, and so is
 * a day whose denominator is 0. A ratio is always the day's sums divided —
 * across platforms too, never an average of the platforms' ratios.
 */
export function LandingPagesChart({
  daily,
  pages,
  from,
  to,
}: {
  daily: LandingPageDailyRow[];
  /** The per-page rollup (unsplit) — lists the products, names the series
   *  and orders them by spend. */
  pages: LandingPageRollupRow[];
  from: string;
  to: string;
}) {
  // The metric survives Back and a shared link (R-102).
  const { metric, setMetric } = useChartView<Metric>("lp", METRIC_ORDER, "spend");
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  // The products, biggest spender first (the rollup arrives by spend).
  const products = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of pages) {
      const k = productKey(p.productId);
      if (!seen.has(k)) seen.set(k, p.productName ?? NO_PRODUCT_LABEL);
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [pages]);
  const [picked, setPicked] = useState<string | null>(null);
  // A pick the filters took away falls back to the biggest product.
  const product = products.some((p) => p.value === picked) ? picked! : (products[0]?.value ?? null);

  const productDaily = useMemo(
    () => daily.filter((d) => productKey(d.productId) === product),
    [daily, product],
  );
  const platforms = useMemo(
    () => PLATFORMS_WITH_CREATIVES.filter((pl) => productDaily.some((d) => d.platform === pl)),
    [productDaily],
  );
  const [platformPick, setPlatformPick] = useState<Platform | "all">("all");
  const platform = platformPick !== "all" && platforms.includes(platformPick) ? platformPick : "all";

  const series = useMemo<Series[]>(
    () =>
      pages
        .filter((p) => productKey(p.productId) === product)
        // The product's own page leads, then its pages by spend.
        .sort((a, b) => Number(a.landingPageId !== null) - Number(b.landingPageId !== null))
        .map((p, i) => ({
          id: `s${i}`,
          key: pageKey(p.landingPageId),
          label: landingPageLabel(p.name),
          color: seriesColor(i),
          baseline: p.landingPageId === null,
        })),
    [pages, product],
  );
  const shown = useMemo(
    () => new Set(series.filter((s) => !hidden.has(s.key)).map((s) => s.key)),
    [series, hidden],
  );
  const drawn = useMemo(() => series.filter((s) => shown.has(s.key)), [series, shown]);
  const m = METRICS[metric];

  const data = useMemo<PivotRow[]>(() => {
    if (productDaily.length === 0 || series.length === 0) return [];
    // Sum each (day, page) over the picked platform(s): component sums only.
    const sums = new Map<string, Totals>();
    for (const d of productDaily) {
      if (platform !== "all" && d.platform !== platform) continue;
      const k = `${d.date}|${pageKey(d.landingPageId)}`;
      const t = sums.get(k) ?? { ...ZERO };
      t.spend += d.spend;
      t.impressions += d.impressions;
      t.clicks += d.clicks;
      t.conversions += d.conversions;
      t.conversionValue += d.conversionValue;
      t.landingPageViews += d.landingPageViews;
      sums.set(k, t);
    }
    const rows: PivotRow[] = [];
    for (const b of dayBucketsInRange(from, to)) {
      const row: PivotRow = { date: b.key };
      for (const s of series) {
        const t = sums.get(`${b.key}|${s.key}`);
        row[s.id] = t ? m.value(t) : m.additive ? 0 : null;
      }
      rows.push(row);
    }
    return rows;
  }, [productDaily, series, platform, from, to, m]);

  const yValues = useMemo(() => {
    const out: number[] = [];
    for (const row of data)
      for (const s of drawn) {
        const v = row[s.id];
        if (typeof v === "number") out.push(v);
      }
    return out;
  }, [data, drawn]);
  const fillId = useFillId();
  const fit = useChartFit(yValues);

  return (
    <ChartShell
      ariaLabel="Landing pages over time — expanded"
      summary="One product's landing pages over time, one line per page"
      legend={
        series.length > 0 ? (
          <SeriesLegend
            items={series.map((s) => ({ key: s.key, label: s.label, color: s.color }))}
            shown={shown}
            onToggle={(key) =>
              setHidden((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                return next;
              })
            }
            onShowAll={() => setHidden(new Set())}
          />
        ) : undefined
      }
    >
      {({ inFull, toggleExpand }) => (
        <div className={inFull ? "flex h-full flex-col" : undefined}>
          <ChartHeader
            title="Over time"
            picker={
              <MetricPicker
                options={METRIC_ORDER.map((key) => ({ value: key, label: METRICS[key].label }))}
                value={metric}
                onChange={setMetric}
              />
            }
            controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
          />
          {products.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Select
                value={product ?? undefined}
                onValueChange={(v) => {
                  setPicked(v);
                  setHidden(new Set());
                }}
              >
                <SelectTrigger size="sm" className="h-8 max-w-[16rem] text-xs" aria-label="Product">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {products.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {platforms.length > 1 && (
                <SegmentedControl
                  ariaLabel="Platform"
                  value={platform}
                  onChange={setPlatformPick}
                  options={[
                    { value: "all" as const, label: "All" },
                    ...platforms.map((pl) => ({
                      value: pl,
                      label: PLATFORM_LABEL[pl],
                      icon: <PlatformLogo platform={pl} />,
                    })),
                  ]}
                />
              )}
            </div>
          )}
          {data.length === 0 ? (
            <EmptyState
              className={plotClass(inFull, "lg") + " flex flex-col items-center justify-center py-0"}
              title="No performance in this window."
              kind="filtered"
              buttons={false}
            />
          ) : (
            <div className={plotClass(inFull, "lg") + " relative"}>
              <ChartFitToggle fit={fit} />
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart accessibilityLayer data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(d: string) => monthDay(d)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    tickMargin={6}
                  />
                  <YAxis
                    tickFormatter={(v: number) => m.axis(v)}
                    tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                    axisLine={false} tickLine={false}
                    width={56}
                    domain={fit.clip ? [0, fit.cap] : undefined}
                    allowDataOverflow={fit.clip}
                  />
                  <Tooltip cursor={CHART_CURSOR} content={<PagesTooltip series={drawn} fmt={m.cell} />} />
                  {areaFills(fillId, drawn.map((s) => s.color))}
                  {drawn.map((s, i) => (
                    <Area
                      fill={areaFill(fillId, i, drawn.length)}
                      key={s.id}
                      type="monotone"
                      dataKey={s.id}
                      stroke={s.color}
                      strokeWidth={CHART_STROKE.primary}
                      strokeDasharray={s.baseline ? "5 4" : undefined}
                      dot={false}
                      activeDot={{ r: 4 }}
                      connectNulls={false}
                      isAnimationActive={false}
                    />
                  ))}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </ChartShell>
  );
}

interface TipEntry {
  dataKey: string;
  value: number | null;
  payload: PivotRow;
}

function PagesTooltip({
  active,
  payload,
  series,
  fmt,
}: {
  active?: boolean;
  payload?: TipEntry[];
  series: Series[];
  fmt: (v: number | null) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const date = payload[0]?.payload.date ?? "";
  // Biggest first, so the eye lands on the page that mattered that day; a
  // page with nothing that day (a ratio's gap) reads as a dash, last.
  const entries = series
    .map((s) => ({ s, value: payload.find((p) => p.dataKey === s.id)?.value ?? null }))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  return (
    <ChartTooltip>
      <div className="mb-1.5 font-medium text-ink">{monthDay(date)}</div>
      <div className="space-y-1">
        {entries.map(({ s, value }) => (
          <div key={s.id} className="flex items-center justify-between gap-4">
            <span className="inline-flex max-w-[14rem] items-center gap-1.5 text-ink-2">
              <span
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ background: s.color, opacity: s.baseline ? 0.55 : 1 }}
              />
              <span className="truncate">{s.label}</span>
            </span>
            <span className="tabular-nums text-ink">{fmt(value)}</span>
          </div>
        ))}
      </div>
    </ChartTooltip>
  );
}
