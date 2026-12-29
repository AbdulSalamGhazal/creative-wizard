"use client";

import { useState } from "react";
import { RowToggle } from "@/components/ui/row-split-toggle";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { onFill } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { MIX_MEASURES, type MixLine, type MixMeasure, type SalesMix } from "@/price-structure/actual/mix";
import type { ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1, pp1 } from "@/price-structure/format";
import { productColor } from "../palette";
import { SectionCard } from "../section-card";
import { useViewPref } from "../view-prefs";

const OUTSIDE = "Not in the plan";
const OUTSIDE_COLOR = "var(--ink-3)";
const colorOf = (l: MixLine) => (l.colorSlot === null ? OUTSIDE_COLOR : productColor(l.colorSlot));

/** Narrow: the name on its own line, the bar and the numbers under it. Wide: one line. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem_4.25rem] items-center gap-x-2 gap-y-1 rounded-md px-2 py-1.5 text-sm @xl/mix:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_4rem_4rem_4.75rem] @xl/mix:gap-x-3";
const NAME = "col-span-full flex min-w-0 items-center gap-2 @xl/mix:col-span-1";
const NUM = "text-right tabular-nums";

/**
 * Sales mix (2026-12-29, mockup B): each product's share of what sold in the
 * range, beside the share the plan gave it. What sold is one bar over the
 * plan's bar; then a line per product. Sales outside the plan are one line
 * that opens. The arithmetic is `price-structure/actual/mix.ts`.
 */
export function SalesMixSection({ model }: { model: ResultsModel }) {
  const [measure, setMeasure] = useViewPref<MixMeasure>("results.mix", "orders", MIX_MEASURES);
  const [open, setOpen] = useState(false);
  const mix = model.mix[measure];
  const planned = mix.planTotal !== null;
  const amount = (v: number) => (measure === "orders" ? int0(v) : `${money0(v)} SAR`);
  const out = mix.outside;
  const scale = Math.max(0.0001, ...[...mix.lines, ...(out ? [out] : [])].flatMap((l) => [l.share ?? 0, l.planShare ?? 0]));
  const none = mix.total <= 0;

  return (
    <SectionCard
      title="Sales mix"
      info="Each product's part of everything sold in these dates, beside the part the plan gave it. Blue: it took more than planned. Amber: less. An order with two products counts once in each; shipping fees stay out."
      actions={
        <SegmentedControl<MixMeasure>
          ariaLabel="Share of"
          value={measure}
          onChange={setMeasure}
          options={[
            { value: "orders", label: "Orders" },
            { value: "revenue", label: "Net revenue" },
          ]}
        />
      }
      contentClassName="@container/mix space-y-3"
    >
      {none && !planned ? (
        <p className="text-xs text-ink-2">No products sold in these dates.</p>
      ) : (
        <>
          <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-xs font-medium text-ink-2">
            <span>Sold</span>
            {none ? <span className="font-normal">Nothing sold in these dates</span> : <Stack mix={mix} side="share" />}
            {planned && (
              <>
                <span>Plan</span>
                <Stack mix={mix} side="planShare" />
              </>
            )}
          </div>
          <div>
            <div className={cn(ROW, "py-0 text-xs font-medium text-ink-2")} aria-hidden>
              <span className="hidden @xl/mix:block">Product</span>
              <span />
              <span className="text-right">Sold</span>
              <span className="text-right">{planned ? "Plan" : ""}</span>
              <span />
            </div>
            <ul>
              {mix.lines.map((l) => (
                <Line key={l.key} name={<Name line={l} />} sub={amount(l.value)} label={l.name} share={l.share} planShare={l.planShare} planned={planned} color={colorOf(l)} scale={scale} />
              ))}
              {out && (
                <li className="mt-1 rounded-md bg-surface-2">
                  <ul>
                    <Line
                      name={
                        <>
                          {out.lines.length > 0 && <RowToggle open={open} noun="products" onToggle={() => setOpen((v) => !v)} />}
                          <span className="truncate font-medium">{OUTSIDE}</span>
                        </>
                      }
                      sub={out.lines.length > 0 ? `${int0(out.lines.length)} ${out.lines.length === 1 ? "product" : "products"}` : amount(out.value)}
                      label={OUTSIDE}
                      share={out.share}
                      planShare={out.planShare}
                      planTitle={out.planShare === null ? "The plan gives its other products revenue, not orders" : "The plan's other products"}
                      planned={planned}
                      color={OUTSIDE_COLOR}
                      scale={scale}
                    />
                    {open &&
                      out.lines.map((l) => (
                        <Line key={l.key} sub={amount(l.value)} name={<Name line={l} nested />} label={l.name} share={l.share} planShare={null} planned={false} color={colorOf(l)} scale={scale} />
                      ))}
                  </ul>
                </li>
              )}
            </ul>
          </div>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
            <span className="tabular-nums">
              {amount(mix.total)}
              {measure === "orders" ? (Math.round(mix.total) === 1 ? " order" : " orders") : ""} on product lines
            </span>
            {planned && (
              <span className="flex items-center gap-1.5">
                <span className="h-3 w-0.5 rounded-full bg-ink" aria-hidden />
                Plan
              </span>
            )}
          </p>
        </>
      )}
    </SectionCard>
  );
}

function Name({ line, nested = false }: { line: MixLine; nested?: boolean }) {
  return (
    <>
      {nested ? <span className="w-4 shrink-0" aria-hidden /> : <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(line) }} aria-hidden />}
      <span className={cn("truncate", !nested && "font-medium")} dir="auto" title={line.name}>
        {line.name}
      </span>
    </>
  );
}

/** One product: its bar on the section's one scale, the plan's share as a mark on it, then sold, plan and the distance. */
function Line({
  name,
  sub,
  label,
  share,
  planShare,
  planTitle,
  planned,
  color,
  scale,
}: {
  name: React.ReactNode;
  sub: string;
  /** The name as words, for the bar's description. */
  label: string;
  share: number | null;
  planShare: number | null;
  planTitle?: string;
  planned: boolean;
  color: string;
  scale: number;
}) {
  const w = (v: number) => `${Math.min(100, (Math.max(0, v) / scale) * 100)}%`;
  const gap = share !== null && planShare !== null ? share - planShare : null;
  return (
    <li className={ROW}>
      <span className={NAME}>
        {name}
        <span className="shrink-0 text-xs tabular-nums text-ink-2">{sub}</span>
      </span>
      <span
        className="relative h-3 rounded-full bg-surface-3"
        role="img"
        aria-label={`${label}: ${pct1(share)} of what sold${planShare === null ? "" : `, plan ${pct1(planShare)}`}`}
      >
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: w(share ?? 0), background: color }} />
        {planShare !== null && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: w(planShare) }} title={`Plan ${pct1(planShare)}`} />}
      </span>
      <span className={cn(NUM, "font-semibold")}>{pct1(share)}</span>
      <span className={cn(NUM, "text-ink-2")} title={planTitle}>
        {planned ? pct1(planShare) : ""}
      </span>
      <span className={cn(NUM, "font-semibold")}>{gap !== null && <Distance v={gap} />}</span>
    </li>
  );
}

/** How far a share is from the plan's, in the direction colours; the words stay for a screen reader. */
function Distance({ v }: { v: number }) {
  const text = pp1(v);
  const dir = /[1-9]/.test(text) ? (v > 0 ? "above" : "below") : null;
  return (
    <span className={dir === null ? undefined : dir === "above" ? "text-ahead" : "text-behind"}>
      {text}
      <span className="sr-only">{dir === null ? " on the plan" : ` ${dir} the plan`}</span>
    </span>
  );
}

/** Every share as one bar that adds to 100%: what sold, or what was planned (paler). */
function Stack({ mix, side }: { mix: SalesMix; side: "share" | "planShare" }) {
  const parts = [
    ...mix.lines.map((l) => ({ key: l.key, name: l.name, v: l[side] ?? 0, color: colorOf(l) })),
    ...(mix.outside ? [{ key: "outside", name: side === "share" ? OUTSIDE : "Other products", v: mix.outside[side] ?? 0, color: OUTSIDE_COLOR }] : []),
  ].filter((p) => p.v > 0);
  return (
    <span
      className={cn("flex w-full gap-0.5 overflow-hidden rounded-full", side === "share" ? "h-6" : "h-3 opacity-50")}
      role="img"
      aria-label={`${side === "share" ? "Sold" : "Plan"}: ${parts.map((p) => `${p.name} ${pct1(p.v)}`).join(", ")}`}
    >
      {parts.map((p) => (
        <span
          key={p.key}
          title={`${p.name}: ${pct1(p.v)}`}
          className="flex min-w-0.5 items-center justify-center overflow-hidden rounded-xs text-xs font-semibold tabular-nums"
          style={{ flexGrow: p.v, flexBasis: 0, background: p.color, color: onFill(p.color) }}
        >
          {side === "share" && p.v >= 0.08 ? `${Math.round(p.v * 100)}%` : ""}
        </span>
      ))}
    </span>
  );
}
