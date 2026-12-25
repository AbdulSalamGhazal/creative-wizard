"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import type { TooltipProps } from "recharts";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { SeriesLegend } from "@/components/charts/series-legend";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { STORE_LIST_TITLE, StoreCard } from "@/components/store/store-card";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { int, pct1, sar0, sarCompact } from "@/lib/format";
import {
  dayBucketsInRange,
  monthBucketsInRange,
  weekBucketsInRange,
} from "@/lib/budget";
import { PLATFORM_LABEL, seriesColor, type PlatformKey } from "@/lib/palette";
import { UNATTRIBUTED } from "@/store/sources";
import {
  PAY_KINDS,
  PAY_KIND_LABEL,
  payMetric,
  rate,
  sumPay,
  type CodSource,
  type PayKind,
  type PayMetric,
} from "@/lib/store-insights";
import type { StoreInsightsPayment } from "@/db/queries/store-insights";

/**
 * Store → Insights, "COD vs prepaid" (2026-12-24, Store list 2.10 and 2.11):
 * a card with the four readings side by side and the platforms that bring the
 * COD orders that get lost, then the chosen reading over time beside the cities. One chart, one axis: the
 * four have different units, so the picker swaps them, never stacks them.
 */

const COLOR: Record<PayKind, string> = { cod: seriesColor(3), prepaid: seriesColor(6) };
const METRICS: ReadonlyArray<{ value: PayMetric; label: string; title: string }> = [
  { value: "share", label: "Share of orders", title: "Of the orders paid either way" },
  { value: "aov", label: "Average order", title: "Revenue ÷ orders" },
  {
    value: "delivery",
    label: "Delivery rate",
    title: "Delivered ÷ (delivered + cancelled + returned + on the way)",
  },
  { value: "lost", label: "SAR lost", title: "The value of cancelled and returned orders" },
];
const isRate = (m: PayMetric) => m === "share" || m === "delivery";
const show = (m: PayMetric, v: number | null) => (isRate(m) ? pct1(v) : sar0(v));

type GroupBy = "day" | "week" | "month";

interface Point {
  key: string;
  label: string;
  cod: number | null;
  prepaid: number | null;
}

const totalsOf = (payment: StoreInsightsPayment) => ({
  cod: sumPay(payment.days.filter((d) => d.kind === "cod")),
  prepaid: sumPay(payment.days.filter((d) => d.kind === "prepaid")),
});

/** The two ways to pay side by side, and the platforms behind the lost COD orders. */
export function StoreInsightsPaymentCard({
  payment,
  className,
}: {
  payment: StoreInsightsPayment;
  className?: string;
}) {
  const totals = useMemo(() => totalsOf(payment), [payment]);
  const all = totals.cod.orders + totals.prepaid.orders;
  return (
    <StoreCard
      id="ins-cod"
      className={className}
      title="COD vs prepaid"
      info={
        <>
          Prepaid is every order paid online: cards, wallets and instalments. Delivery rate =
          delivered ÷ (delivered + cancelled + returned + on the way), so the newest weeks read low
          until their orders arrive. SAR lost is the value of cancelled and returned orders.
        </>
      }
    >
      {all === 0 ? (
        <p className="py-2 text-sm text-ink-2">No order in this range says how it was paid.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 @2xs:grid-cols-2">
            {PAY_KINDS.map((k) => (
              <div key={k} className={panelClass({ padding: "sm", tone: "sunken" })}>
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  <span className="h-2 w-2 rounded-full" style={{ background: COLOR[k] }} aria-hidden />
                  {PAY_KIND_LABEL[k]}
                </h3>
                <p className="mb-2 text-xs tabular-nums text-ink-2">{int(totals[k].orders)} orders</p>
                <dl className="space-y-1.5">
                  {METRICS.map((m) => (
                    <div key={m.value} title={m.title}>
                      <dt className="text-xs text-ink-2">{m.label}</dt>
                      <dd className="text-sm font-bold tabular-nums text-ink">
                        {show(m.value, payMetric(m.value, totals[k], all))}
                        {m.value === "lost" && (
                          <span className="block text-xs font-normal text-ink-2">
                            {int(totals[k].lost)} orders
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          {payment.unknownOrders > 0 && (
            <p className="text-xs tabular-nums text-ink-2">
              {int(payment.unknownOrders)} orders not paid yet or with no payment method
            </p>
          )}
          <div>
            <h3 id="ins-cod-platform-title" className={cn(STORE_LIST_TITLE, "mb-1.5")}>
              Lost COD orders by platform
            </h3>
            <LostCodList
              id="ins-cod-platform"
              rows={payment.codPlatforms}
              lost={totals.cod.lost}
              platforms
              labelOf={(v) =>
                v === null || v === UNATTRIBUTED
                  ? "Unattributed"
                  : (PLATFORM_LABEL[v as PlatformKey] ?? v)
              }
            />
          </div>
        </div>
      )}
    </StoreCard>
  );
}

/** The chosen reading over time, beside the cities the lost COD orders ship to. */
export function StoreInsightsPaymentDetail({
  payment,
  from,
  to,
}: {
  payment: StoreInsightsPayment;
  from: string;
  to: string;
}) {
  const [metric, setMetric] = useState<PayMetric>("delivery");
  // A day holds few COD orders, so a day's rate jumps: weeks read first.
  const [groupBy, setGroupBy] = useState<GroupBy>("week");
  const fillId = useFillId();
  const [shown, setShown] = useState<Set<string>>(() => new Set(PAY_KINDS));

  const totals = useMemo(() => totalsOf(payment), [payment]);
  const all = totals.cod.orders + totals.prepaid.orders;

  const points = useMemo((): Point[] => {
    const buckets =
      groupBy === "day"
        ? dayBucketsInRange(from, to)
        : groupBy === "week"
          ? weekBucketsInRange(from, to)
          : monthBucketsInRange(from, to);
    return buckets.map((b) => {
      const inBucket = payment.days.filter((d) => d.day >= b.start && d.day <= b.end);
      const cod = sumPay(inBucket.filter((d) => d.kind === "cod"));
      const prepaid = sumPay(inBucket.filter((d) => d.kind === "prepaid"));
      const orders = cod.orders + prepaid.orders;
      return {
        key: b.key,
        label: b.label,
        cod: payMetric(metric, cod, orders),
        prepaid: payMetric(metric, prepaid, orders),
      };
    });
  }, [payment.days, groupBy, metric, from, to]);

  const metricLabel = METRICS.find((m) => m.value === metric)!.label;

  if (all === 0) return null;
  return (
    <>
      <div className="grid min-w-0 @5xl/main:col-span-8">
        <ChartShell
            ariaLabel={`COD vs prepaid, ${metricLabel}`}
            summary={`${metricLabel} of COD and prepaid orders over the range`}
            legend={
              <SeriesLegend
                items={PAY_KINDS.map((k) => ({ key: k, label: PAY_KIND_LABEL[k], color: COLOR[k] }))}
                shown={shown}
                onToggle={(key) =>
                  setShown((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  })
                }
                onShowAll={() => setShown(new Set(PAY_KINDS))}
              />
            }
          >
          {({ inFull, toggleExpand }) => (
            <div className={inFull ? "flex h-full flex-col" : undefined}>
              <ChartHeader
                  title="COD vs prepaid over time"
                  picker={
                    <MetricPicker<PayMetric>
                      options={METRICS}
                      value={metric}
                      onChange={setMetric}
                    />
                  }
                  controls={
                    <>
                      <SegmentedControl<GroupBy>
                        ariaLabel="Group by"
                        value={groupBy}
                        onChange={setGroupBy}
                        options={[
                          { value: "day", label: "Day" },
                          { value: "week", label: "Week" },
                          { value: "month", label: "Month" },
                        ]}
                      />
                      <ExpandButton inFull={inFull} onClick={toggleExpand} />
                    </>
                  }
                />
              <div className={plotClass(inFull, "md")}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                      accessibilityLayer
                      data={points}
                      margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
                    >
                    <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                    <XAxis
                        dataKey="label"
                        tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                        axisLine={false} tickLine={false}
                        tickMargin={6}
                        interval="preserveStartEnd"
                        minTickGap={16}
                      />
                    <YAxis
                        domain={isRate(metric) ? [0, 1] : [0, "auto"]}
                        tickFormatter={(v: number) =>
                          isRate(metric) ? `${Math.round(v * 100)}%` : sarCompact(v)
                        }
                        tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                        axisLine={false} tickLine={false}
                        width={isRate(metric) ? 48 : 64}
                      />
                    <Tooltip
                        cursor={CHART_CURSOR}
                        content={(p: TooltipProps<number, string>) => {
                          if (!p.active || !p.payload?.length) return null;
                          return (
                            <ChartTooltip>
                              <div className="mb-1 font-medium text-ink">{p.label}</div>
                              {p.payload.map((e) => (
                                <div key={String(e.dataKey)} className="flex items-center gap-2">
                                  <span
                                    className="h-2 w-2 rounded-full"
                                    style={{ background: e.color }}
                                  />
                                  <span className="text-ink-3">
                                    {PAY_KIND_LABEL[e.dataKey as PayKind]}
                                  </span>
                                  <span className="ml-auto tabular-nums text-ink">
                                    {show(metric, typeof e.value === "number" ? e.value : null)}
                                  </span>
                                </div>
                              ))}
                            </ChartTooltip>
                          );
                        }}
                      />
                    {areaFills(fillId, PAY_KINDS.filter((k) => shown.has(k)).map((k) => COLOR[k]))}
                    {PAY_KINDS.filter((k) => shown.has(k)).map((k, i) => (
                      <Area
                          fill={areaFill(fillId, i, shown.size)}
                          key={k}
                          type="monotone"
                          dataKey={k}
                          stroke={COLOR[k]}
                          strokeWidth={CHART_STROKE.primary}
                          // One bucket is a point, not a line: draw it.
                          dot={points.length <= 8 ? { r: 3, fill: COLOR[k], strokeWidth: 0 } : false}
                          activeDot={{ r: 4 }}
                          isAnimationActive={false}
                        />
                      ))}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            )}
        </ChartShell>
      </div>

      <StoreCard id="ins-cod-city" title="Lost COD orders by city" className="@5xl/main:col-span-4">
        <LostCodList
            id="ins-cod-city"
            rows={payment.codCities}
            lost={totals.cod.lost}
            labelOf={(v) => v ?? "Not reported"}
          />
      </StoreCard>
    </>
  );
}

const LOST_GRID =
  "grid grid-cols-[minmax(0,1fr)_2rem_4.25rem_5rem] items-center gap-x-2 @md:grid-cols-[minmax(0,1fr)_3.5rem_5.5rem_5.5rem] @md:gap-x-3";

/** Where the lost COD orders came from: how many, out of how many, and their value. */
function LostCodList({
  id,
  rows,
  lost,
  labelOf,
  platforms = false,
}: {
  /** Its heading is `<id>-title`. */
  id: string;
  rows: readonly CodSource[];
  /** Every lost COD order in the range: the list may show fewer. */
  lost: number;
  labelOf: (v: string | null) => string;
  /** The rows are platforms: each gets its logo. */
  platforms?: boolean;
}) {
  const rest = lost - rows.reduce((a, r) => a + r.lost, 0);
  if (rows.length === 0)
    return <p className="text-sm text-ink-2">No COD order was cancelled or returned.</p>;
  return (
    <div role="table" aria-labelledby={`${id}-title`} className="text-xs">
      <div role="row" className={cn(LOST_GRID, "pb-1.5 text-ink-2")}>
        <span role="columnheader">
          <span className="sr-only">Name</span>
        </span>
        <span role="columnheader" className="text-right">Lost</span>
        <span role="columnheader" className="text-right">Of its COD</span>
        <span role="columnheader" className="text-right">SAR lost</span>
      </div>
      {rows.map((r) => (
        <div
                key={r.value ?? "__blank__"}
                role="row"
                className={cn(LOST_GRID, "border-t border-line/60 py-1.5")}
              >
          <span
                  role="cell"
                  dir="auto"
                  className={cn("truncate text-left", r.value === null ? "text-ink-2" : "text-ink")}
                  title={labelOf(r.value)}
                >
            {platforms && r.value !== null && r.value !== UNATTRIBUTED && (
            <PlatformLogo platform={r.value} className="mr-1.5" />
                  )}
            {labelOf(r.value)}
          </span>
          <span role="cell" className="text-right tabular-nums">{int(r.lost)}</span>
          <span
                  role="cell"
                  className="text-right tabular-nums"
                  title={`${int(r.lost)} of ${int(r.orders)} COD orders`}
                >
            {pct1(rate(r.lost, r.orders))}
          </span>
          <span role="cell" className="text-right tabular-nums">{sar0(r.lostRevenue)}</span>
        </div>
            ))}
      {rest > 0 && (
      <div className="border-t border-line/60 pt-1.5 tabular-nums text-ink-2">
        {int(rest)} more elsewhere
      </div>
            )}
    </div>
  );
}
