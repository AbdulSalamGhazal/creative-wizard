"use client";

import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TooltipProps } from "recharts";
import { CircleHelp, Megaphone, ShoppingBag, Tags } from "lucide-react";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_STROKE, ChartTooltip } from "@/components/charts/chart-tooltip";
import { MetricCard } from "@/components/overview/metric-card";
import { StoreHeading } from "@/components/store/store-card";
import { InfoTip } from "@/components/ui/info-tip";
import { Panel } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { int, intCompact, pct1, plural } from "@/lib/format";
import { seriesColor } from "@/lib/palette";
import { share } from "@/lib/store-insights";
import type { AttributionPicture, PicturePoint } from "@/lib/store-attribution";

type View = "total" | "time";

const CLAIMED_COLOR = seriesColor(1);
/** The store's orders by what their UTM says, in stack order: the first two
 *  are "the most it can be", so its top is where the second one ends. */
const PARTS = [
  { key: "adUtm", label: "Ad UTM", color: seriesColor(0) },
  { key: "noUtm", label: "No UTM", color: "var(--ink-3)" },
  { key: "other", label: "Not from ads", color: "var(--ink-2)" },
  { key: "unmapped", label: "Unmapped", color: "var(--warn)" },
] as const;

/**
 * The page in one look (list 3.1–3.3): what the store sold, what the
 * platforms claim, what a UTM proves, what nothing explains — and the most
 * the ads can have brought, which no honest claim can pass.
 */
export function PictureSection({
  picture,
  points,
}: {
  picture: AttributionPicture;
  points: readonly PicturePoint[];
}) {
  const [view, setView] = useState<View>("total");
  const p = picture;
  const parts = PARTS.filter((x) => p[x.key] > 0);

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-4">
        <MetricCard label="Store orders" value={int(p.orders)} icon={ShoppingBag} hideBreakdown />
        <MetricCard
          label="Claimed by platforms"
          value={int(p.claimed)}
          explain={{ k: "store.claimed" }}
          icon={Megaphone}
          hideBreakdown
        />
        <MetricCard
          label="With an ad UTM"
          value={int(p.adUtm)}
          explain={{ k: "store.utmShares" }}
          icon={Tags}
          hideBreakdown
          caption={`${pct1(share(p.adUtm, p.orders))} of orders`}
        />
        <MetricCard
          label="Without a UTM"
          value={int(p.noUtm)}
          explain={{ k: "store.utmShares" }}
          icon={CircleHelp}
          hideBreakdown
          caption={`${pct1(share(p.noUtm, p.orders))} of orders`}
        />
      </div>

      {view === "total" ? (
        <Panel>
          <PictureHeader view={view} onView={setView} />
          <PictureBars picture={p} parts={parts} />
        </Panel>
      ) : (
        <ChartShell
          ariaLabel="Claimed against store orders over time"
          summary="Store orders by what their UTM says, with the platforms' claims as a line"
          legend={
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
              {[...parts, { key: "claimed", label: "Claimed", color: CLAIMED_COLOR }].map((x) => (
                <li key={x.key} className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: x.color }} aria-hidden />
                  {x.label}
                </li>
              ))}
            </ul>
          }
        >
          {({ inFull, toggleExpand }) => (
            <div className={inFull ? "flex h-full flex-col" : undefined}>
              <ChartHeader
                title="Claimed against store orders"
                picker={<ViewToggle view={view} onView={setView} />}
                controls={<ExpandButton inFull={inFull} onClick={toggleExpand} />}
              />
              <div className={plotClass(inFull, "lg")}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    accessibilityLayer
                    data={points as PicturePoint[]}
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
                      tickFormatter={(v: number) => intCompact(v)}
                      tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                      axisLine={false} tickLine={false}
                      width={44}
                      allowDecimals={false}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--surface-2)" }}
                      content={(t: TooltipProps<number, string>) => {
                        if (!t.active || !t.payload?.length) return null;
                        const d = t.payload[0]!.payload as PicturePoint;
                        return (
                          <ChartTooltip>
                            <div className="mb-1 font-medium text-ink">{d.label}</div>
                            <TipRow color={CLAIMED_COLOR} label="Claimed" value={d.claimed} />
                            {parts.map((x) => (
                              <TipRow key={x.key} color={x.color} label={x.label} value={d[x.key]} />
                            ))}
                            <div className="mt-1 border-t border-line pt-1">
                              <TipRow label="Store orders" value={d.orders} />
                              <TipRow label="Most it can be" value={d.ceiling} />
                            </div>
                          </ChartTooltip>
                        );
                      }}
                    />
                    {parts.map((x) => (
                      <Bar
                        key={x.key}
                        dataKey={x.key}
                        name={x.label}
                        stackId="orders"
                        fill={x.color}
                        maxBarSize={56}
                        isAnimationActive={false}
                      />
                    ))}
                    <Line
                      dataKey="claimed"
                      name="Claimed"
                      type="monotone"
                      stroke={CLAIMED_COLOR}
                      strokeWidth={CHART_STROKE.emphasis}
                      dot={points.length <= 20 ? { r: 3, fill: CLAIMED_COLOR, stroke: "var(--surface)" } : false}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </ChartShell>
      )}
    </section>
  );
}

function ViewToggle({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <SegmentedControl<View>
      ariaLabel="Total or over time"
      value={view}
      onChange={onView}
      options={[
        { value: "total", label: "Total" },
        { value: "time", label: "Over time" },
      ]}
    />
  );
}

function PictureHeader({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <StoreHeading title="Claimed against store orders" />
      <ViewToggle view={view} onView={onView} />
    </div>
  );
}

/** Three bars on one scale: the claim, the most it can be, all store orders. */
function PictureBars({
  picture: p,
  parts,
}: {
  picture: AttributionPicture;
  parts: ReadonlyArray<(typeof PARTS)[number]>;
}) {
  const max = Math.max(1, p.claimed, p.orders);
  const width = (n: number) => `${(n / max) * 100}%`;
  const inCeiling = parts.filter((x) => x.key === "adUtm" || x.key === "noUtm");
  const rows = [
    { label: "Claimed", total: p.claimed, segments: [{ key: "claimed", label: "Claimed", color: CLAIMED_COLOR, n: p.claimed }] },
    {
      label: "Most it can be",
      info: "Orders with an ad UTM plus every order without one. If all the unexplained orders came from ads, this is what the ads brought.",
      total: p.ceiling,
      segments: inCeiling.map((x) => ({ ...x, n: p[x.key] })),
    },
    { label: "Store orders", total: p.orders, segments: parts.map((x) => ({ ...x, n: p[x.key] })) },
  ];
  return (
    <div className="space-y-3">
      <dl className="space-y-2.5">
        {rows.map((r) => (
          <div
            key={r.label}
            className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[8.5rem_1fr_4rem]"
          >
            <dt className="flex items-center gap-1.5 text-xs text-ink-2">
              {r.label}
              {r.info && <InfoTip label="About the most it can be">{r.info}</InfoTip>}
            </dt>
            <dd className="text-right text-sm tabular-nums text-ink sm:order-last">{int(r.total)}</dd>
            <div className="col-span-2 flex h-4 gap-0.5 sm:col-span-1" aria-hidden>
              {r.segments
                .filter((s) => s.n > 0)
                .map((s) => (
                  <span
                    key={s.key}
                    className="h-full rounded-sm"
                    style={{ width: width(s.n), background: s.color }}
                    title={`${s.label}: ${int(s.n)}`}
                  />
                ))}
            </div>
          </div>
        ))}
      </dl>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {parts.map((x) => (
          <li key={x.key} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: x.color }} aria-hidden />
            {x.label}
            <span className="tabular-nums text-ink">{int(p[x.key])}</span>
          </li>
        ))}
      </ul>
      {p.overCeiling > 0 && (
        <p className="text-xs text-ink">
          <span className="font-medium text-warn">
            {plural(p.overCeiling, "claimed order")} above the most it can be
          </span>{" "}
          — claimed by two platforms, or brought by another source.
        </p>
      )}
    </div>
  );
}

function TipRow({ color, label, value }: { color?: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      {color && <span className="h-2 w-2 rounded-full" style={{ background: color }} />}
      <span className="text-ink-2">{label}</span>
      <span className="ml-auto tabular-nums text-ink">{int(value)}</span>
    </div>
  );
}
