"use client";

import { useState } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipProps } from "recharts";
import { ChartTooltip } from "@/components/charts/chart-tooltip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ResultsModel } from "@/price-structure/actual/results";
import { money0, pct1 } from "@/price-structure/format";
import { EXTRA_COLOR, PART_COLOR, PART_LABEL } from "../palette";
import { SectionCard } from "../section-card";
import { useViewPref } from "../view-prefs";
import { dayLabel } from "./days";
import { Swatch } from "./swatch";

const ALL = "__all__";
type Show = "cml" | "shares";

/**
 * Each day's CML as a share of its net revenue, against the plan's (dashed) —
 * the whole brand or one product; or everything that day's revenue went to.
 * CML stays at the foot of the stack, so it is read the same way in both.
 */
export function DailyChart({ model }: { model: ResultsModel }) {
  const [show, setShow] = useViewPref<Show>("results.chart", "cml", ["cml", "shares"]);
  const [productKey, setProductKey] = useState(ALL);
  const product = model.products.find((p) => p.key === productKey) ?? null;

  const rows = model.days.map((d) => {
    const x = product ? (d.byProduct[product.key] ?? { netRevenue: 0, cogs: 0, adSpend: 0, cml: 0 }) : d;
    const plan = product ? d.plan?.byProduct[product.key] : d.plan;
    const net = x.netRevenue;
    const known = net > 0 && d.complete;
    const share = (v: number) => (known ? v / net : null);
    return {
      day: d.day,
      net,
      money: x.cml,
      cml: share(x.cml),
      marketing: share(x.adSpend),
      extra: product ? null : share(d.extraCosts),
      cogs: share(x.cogs),
      plan: plan && plan.netRevenue > 0 ? plan.cml / plan.netRevenue : null,
      complete: d.complete,
      adsUploaded: d.adsUploaded,
    };
  });
  const judged = rows.filter((r) => r.adsUploaded && r.cml !== null).map((r) => r.cml!);
  const plans = [...new Set(rows.flatMap((r) => (r.plan === null ? [] : [pct1(r.plan)])))];
  const hasPlan = plans.length > 0;
  const hasExtra = show === "shares" && rows.some((r) => (r.extra ?? 0) > 0);
  const anyMissing = rows.some((r) => !r.adsUploaded);

  return (
    <SectionCard
      title="CML over time"
      subtitle="Share of net revenue, by day"
      actions={
        <>
          <Select value={product ? product.key : ALL} onValueChange={setProductKey}>
            <SelectTrigger size="sm" className="h-8 max-w-[12rem] text-xs" aria-label="Product">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value={ALL}>All products</SelectItem>
              {model.products
                .filter((p) => p.revenue > 0)
                .map((p) => (
                  <SelectItem key={p.key} value={p.key}>
                    <bdi>{p.name}</bdi>
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          <SegmentedControl<Show>
            ariaLabel="Chart shows"
            value={show}
            onChange={setShow}
            options={[
              { value: "cml", label: "CML" },
              { value: "shares", label: "All shares" },
            ]}
          />
        </>
      }
    >
      <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
        {show === "shares" && (
          <>
            <Swatch color={PART_COLOR.cml} label={PART_LABEL.cml} />
            <Swatch color={PART_COLOR.marketing} label={PART_LABEL.marketing} />
            {hasExtra && <Swatch color={EXTRA_COLOR} label="Extra costs" />}
            <Swatch color={PART_COLOR.cogs} label={PART_LABEL.cogs} />
          </>
        )}
        {hasPlan && (
          <span className="flex items-center gap-1.5 tabular-nums">
            <span className="w-5 border-t-2 border-dashed border-ink" aria-hidden />
            Plan CML{plans.length === 1 ? ` ${plans[0]}` : ""}
          </span>
        )}
        {anyMissing && (
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm border border-dashed border-ink-2" aria-hidden />
            No ads uploaded
          </span>
        )}
      </div>
      <div
        className="h-60"
        role="img"
        aria-label={`CML share of net revenue by day${product ? ` for ${product.name}` : ""}: ${
          judged.length > 0 ? `from ${pct1(Math.min(...judged))} to ${pct1(Math.max(...judged))}` : "not known yet"
        }${plans.length === 1 ? `, plan ${plans[0]}` : ""}${anyMissing ? ". Some days have no ads uploaded" : ""}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart accessibilityLayer data={rows} stackOffset="sign" margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
            <XAxis dataKey="day" tickFormatter={(d: string) => dayLabel(d)} tick={{ fill: "var(--ink-3)", fontSize: 10 }} axisLine={false} tickLine={false} minTickGap={16} />
            <YAxis
              tick={{ fill: "var(--ink-3)", fontSize: 10 }}
              axisLine={false} tickLine={false}
              width={44}
              tickFormatter={(v: number) => `${Math.round(v * 100)}%`}
              allowDataOverflow
              // One terrible day (little sold, ads running) must not flatten the rest.
              domain={[(lo: number) => Math.max(-1, Math.min(0, lo)), (hi: number) => (show === "shares" ? Math.min(2, Math.max(1, hi)) : Math.max(0.1, hi))]}
            />
            <ReferenceLine y={0} stroke="var(--line-2)" />
            <Tooltip
              cursor={{ fill: "var(--surface-2)" }}
              content={(p: TooltipProps<number, string>) => {
                if (!p.active || !p.payload?.length) return null;
                const d = p.payload[0]!.payload as (typeof rows)[number];
                return (
                  <ChartTooltip>
                    <div className="font-medium text-ink">{dayLabel(d.day, true)}</div>
                    {product && (
                      <div className="text-ink-2" dir="auto">
                        {product.name}
                      </div>
                    )}
                    {!d.complete ? (
                      <div className="mt-1 text-warn">A product sold has no cost</div>
                    ) : d.cml === null ? (
                      <div className="mt-1 text-ink-2">No sales</div>
                    ) : (
                      <div className="mt-1 grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
                        <Row label={PART_LABEL.cml} value={pct1(d.cml)} strong />
                        {d.plan !== null && <Row label="Plan" value={pct1(d.plan)} />}
                        <Row label={PART_LABEL.cogs} value={pct1(d.cogs)} />
                        <Row label={PART_LABEL.marketing} value={d.adsUploaded ? pct1(d.marketing) : "not uploaded"} />
                        {(d.extra ?? 0) > 0 && <Row label="Extra costs" value={pct1(d.extra)} />}
                        <Row label="Net revenue" value={`${money0(d.net)} SAR`} />
                      </div>
                    )}
                  </ChartTooltip>
                );
              }}
            />
            {(show === "cml" ? (["cml"] as const) : (["cml", "marketing", "extra", "cogs"] as const)).map((part) => (
              <Bar key={part} dataKey={part} stackId="day" isAnimationActive={false} stroke="var(--surface)" strokeWidth={show === "shares" ? 1 : 0} radius={show === "cml" ? [6, 6, 0, 0] : 0}>
                {rows.map((d) => {
                  const color = part === "extra" ? EXTRA_COLOR : part === "cml" && (d.cml ?? 0) < 0 ? "var(--neg)" : PART_COLOR[part];
                  return d.adsUploaded ? (
                    <Cell key={d.day} fill={color} />
                  ) : (
                    <Cell key={d.day} fill="transparent" stroke={color} strokeWidth={1} strokeDasharray="3 2" />
                  );
                })}
              </Bar>
            ))}
            {hasPlan && <Line dataKey="plan" type="step" stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} activeDot={false} isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  );
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <>
      <span className={strong ? "font-medium text-ink" : "text-ink-2"}>{label}</span>
      <span className={strong ? "text-right font-medium text-ink" : "text-right text-ink-2"}>{value}</span>
    </>
  );
}
