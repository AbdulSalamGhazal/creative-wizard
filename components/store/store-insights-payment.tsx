"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { Fragment, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { dayCount } from "@/lib/period";
import { Area, CartesianGrid, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { areaFill, areaFills, useFillId } from "@/components/charts/area-fill";
import type { TooltipProps } from "recharts";
import { ChartHeader, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, ChartTooltip, CHART_STROKE } from "@/components/charts/chart-tooltip";
import { SeriesLegend } from "@/components/charts/series-legend";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { STORE_LIST_TITLE, StoreCard } from "@/components/store/store-card";
import { ExplainSign } from "@/components/explain/explain";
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
 * Store → Insights, "COD vs prepaid" (one card since 2026-12-27): the two ways
 * to pay side by side, led by how much of each is lost, the lost rate over
 * time, and where the lost COD orders come from. Every other reading (share,
 * average order, delivery rate, SAR lost over time) and the full lists of
 * cities and platforms open from the card. One chart, one axis: the readings
 * have different units, so the picker swaps them, never stacks them.
 */

const COLOR: Record<PayKind, string> = { cod: "var(--warn)", prepaid: seriesColor(7) };
const METRICS: ReadonlyArray<{ value: PayMetric; label: string; title: string }> = [
  { value: "lostRate", label: "Lost rate", title: "Cancelled and returned orders ÷ orders" },
  { value: "share", label: "Share of orders", title: "Of the orders paid either way" },
  { value: "aov", label: "Average order", title: "Revenue ÷ orders" },
  {
    value: "delivery",
    label: "Delivery rate",
    title: "Delivered ÷ (delivered + cancelled + returned + on the way)",
  },
  { value: "lost", label: "SAR lost", title: "The value of cancelled and returned orders" },
];
const isRate = (m: PayMetric) => m === "lostRate" || m === "share" || m === "delivery";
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

/** How the range is cut: a day holds few COD orders, so weeks unless the range is short. */
const defaultGroup = (from: string, to: string): GroupBy => (dayCount(from, to) > 14 ? "week" : "day");

function pointsOf(payment: StoreInsightsPayment, metric: PayMetric, groupBy: GroupBy, from: string, to: string): Point[] {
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
}

const cityLabel = (v: string | null) => v ?? "Not reported";
const platformLabel = (v: string | null) =>
  v === null || v === UNATTRIBUTED ? "Unattributed" : (PLATFORM_LABEL[v as PlatformKey] ?? v);

/** COD against prepaid, in one card beside the trend. */
export function StoreInsightsPaymentCard({
  payment,
  from,
  to,
  className,
}: {
  payment: StoreInsightsPayment;
  from: string;
  to: string;
  className?: string;
}) {
  const totals = useMemo(() => totalsOf(payment), [payment]);
  const all = totals.cod.orders + totals.prepaid.orders;
  const points = useMemo(
    () => pointsOf(payment, "lostRate", defaultGroup(from, to), from, to),
    [payment, from, to],
  );
  // The most LOST orders, not the highest rate: one order lost of one reads 100%.
  const worst = [
    { row: payment.codCities.find((r) => r.value !== null), label: cityLabel },
    { row: payment.codPlatforms.find((r) => r.value !== null && r.value !== UNATTRIBUTED), label: platformLabel },
  ].flatMap(({ row, label }) => (row && row.lost > 0 ? [{ name: label(row.value), row }] : []));

  return (
    <StoreCard
      id="ins-cod"
      className={className}
      title="COD vs prepaid"
      info="Prepaid is every order paid online: cards, wallets and instalments. Lost = cancelled or returned. Delivery rate = delivered ÷ (delivered + cancelled + returned + on the way), so the newest weeks read low until their orders arrive. SAR lost is the value of the lost orders."
    >
      {all === 0 ? (
        <p className="py-2 text-sm text-ink-2">No order in this range says how it was paid.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 @2xs:grid-cols-2">
            {PAY_KINDS.map((k) => {
              const t = totals[k];
              return (
                <div key={k} className={cn("min-w-0 rounded-md p-2.5", k === "cod" ? "bg-warn/10" : "bg-surface-2")}>
                  <h3 className="text-sm font-bold text-ink">{PAY_KIND_LABEL[k]}</h3>
                  <p className={cn("mt-1 font-display text-3xl leading-none tabular-nums", k === "cod" ? "text-warn" : "text-ink")}>
                    {pct1(rate(t.lost, t.orders), 0)}
                  </p>
                  <p className="mb-2.5 mt-1 text-xs tabular-nums text-ink-2">
                    lost · {int(t.lost)} of {int(t.orders)}
                  </p>
                  <dl className="space-y-1.5 text-[11px]">
                    {METRICS.filter((m) => m.value !== "lostRate").map((m) => (
                      <div
                        key={m.value}
                        className="flex flex-wrap items-baseline justify-between gap-x-1"
                        // SAR lost explains itself through its sign (explanation mode).
                        title={m.value === "lost" ? undefined : m.title}
                      >
                        <dt className="text-ink-2">
                          {m.label}
                          {m.value === "lost" && k === PAY_KINDS[0] && (
                            <ExplainSign k="store.sarLost" className="ml-1 align-middle" />
                          )}
                        </dt>
                        <dd
                          className={cn(
                            "ml-auto font-bold tabular-nums",
                            k === "cod" && m.value === "lost" ? "text-warn" : "text-ink",
                          )}
                        >
                          {m.value === "lost" ? int(Math.round(t.lostRevenue)) : show(m.value, payMetric(m.value, t, all))}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              );
            })}
          </div>
          {payment.unknownOrders > 0 && (
            <p className="text-xs tabular-nums text-ink-2">
              {int(payment.unknownOrders)} orders not paid yet or with no payment method
            </p>
          )}
          <div role="figure" aria-label="Lost rate of COD and prepaid orders over the range">
            <h3 className={cn(STORE_LIST_TITLE, "mb-1.5")}>COD lost rate over time</h3>
            <div className="h-32">
              <PayChart points={points} metric="lostRate" kinds={PAY_KINDS} small />
            </div>
          </div>
          <div className="space-y-2 text-xs text-ink-2">
            {worst.length > 0 && (
              <p className="tabular-nums">
                Most lost COD orders:{" "}
                {worst.map(({ name, row }, i) => (
                  <Fragment key={name}>
                    {i > 0 && ", "}
                    <span title={`${int(row.lost)} of its ${int(row.orders)} COD orders were cancelled or returned`}>
                      <bdi>{name}</bdi> {pct1(rate(row.lost, row.orders), 0)}
                    </span>
                  </Fragment>
                ))}
                .
              </p>
            )}
            <PaymentDetail payment={payment} from={from} to={to} lost={totals.cod.lost} />
          </div>
        </div>
      )}
    </StoreCard>
  );
}

/** Any reading over time, and every city and platform behind the lost COD orders. */
function PaymentDetail({
  payment,
  from,
  to,
  lost,
}: {
  payment: StoreInsightsPayment;
  from: string;
  to: string;
  lost: number;
}) {
  const [metric, setMetric] = useState<PayMetric>("lostRate");
  const [picked, setPicked] = useState<GroupBy | null>(null);
  const groupBy = picked ?? defaultGroup(from, to);
  const [shown, setShown] = useState<Set<string>>(() => new Set(PAY_KINDS));
  const points = useMemo(
    () => pointsOf(payment, metric, groupBy, from, to),
    [payment, metric, groupBy, from, to],
  );
  const metricLabel = METRICS.find((m) => m.value === metric)!.label;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-semibold text-module-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        >
          All cities, platforms and trends
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="grid-cols-[minmax(0,1fr)] sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>COD vs prepaid</DialogTitle>
        </DialogHeader>
        <section role="figure" aria-label={`${metricLabel} of COD and prepaid orders over the range`}>
          <ChartHeader
            title="Over time"
            picker={<MetricPicker<PayMetric> options={METRICS} value={metric} onChange={setMetric} />}
            controls={
              <SegmentedControl<GroupBy>
                ariaLabel="Group by"
                value={groupBy}
                onChange={setPicked}
                options={[
                  { value: "day", label: "Day" },
                  { value: "week", label: "Week" },
                  { value: "month", label: "Month" },
                ]}
              />
            }
          />
          <div className={plotClass(false, "lg")}>
            <PayChart points={points} metric={metric} kinds={PAY_KINDS.filter((k) => shown.has(k))} />
          </div>
          <div className="mt-3">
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
          </div>
        </section>
        <div className="grid gap-6 pt-2 sm:grid-cols-2">
          <section className="@container min-w-0">
            <h3 id="ins-cod-city-title" className={cn(STORE_LIST_TITLE, "mb-1.5")}>
              Lost COD orders by city
            </h3>
            <LostCodList id="ins-cod-city" rows={payment.codCities} lost={lost} labelOf={cityLabel} />
          </section>
          <section className="@container min-w-0">
            <h3 id="ins-cod-platform-title" className={cn(STORE_LIST_TITLE, "mb-1.5")}>
              Lost COD orders by platform
            </h3>
            <LostCodList id="ins-cod-platform" rows={payment.codPlatforms} lost={lost} platforms labelOf={platformLabel} />
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One reading of both ways to pay over time. */
function PayChart({
  points,
  metric,
  kinds,
  small = false,
}: {
  points: readonly Point[];
  metric: PayMetric;
  kinds: readonly PayKind[];
  /** In the card: fewer ticks, a tighter axis. */
  small?: boolean;
}) {
  const fillId = useFillId();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart accessibilityLayer data={[...points]} margin={{ top: small ? 6 : 12, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fill: "var(--ink-3)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          tickMargin={6}
          interval="preserveStartEnd"
          minTickGap={16}
        />
        <YAxis
          domain={isRate(metric) && !small ? [0, 1] : [0, "auto"]}
          tickCount={small ? 4 : undefined}
          tickFormatter={(v: number) => (isRate(metric) ? `${Math.round(v * 100)}%` : sarCompact(v))}
          tick={{ fill: "var(--ink-3)", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={small ? 36 : isRate(metric) ? 48 : 64}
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
                    <span className="h-2 w-2 rounded-full" style={{ background: e.color }} />
                    <span className="text-ink-2">{PAY_KIND_LABEL[e.dataKey as PayKind]}</span>
                    <span className="ml-auto tabular-nums text-ink">
                      {show(metric, typeof e.value === "number" ? e.value : null)}
                    </span>
                  </div>
                ))}
              </ChartTooltip>
            );
          }}
        />
        {areaFills(fillId, kinds.map((k) => COLOR[k]))}
        {kinds.map((k, i) => (
          <Area
            fill={areaFill(fillId, i)}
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
