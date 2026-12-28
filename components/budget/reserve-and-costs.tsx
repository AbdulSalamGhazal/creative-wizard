"use client";

import { DoorLink } from "@/components/overview/metric-card";
import { panelClass } from "@/components/ui/panel";
import { round2, MUTED_TONE } from "@/lib/budget";
import { costUsd, type ExtraCost } from "@/lib/budget-costs";
import type { RangeReserve } from "@/lib/budget-range";
import { cn } from "@/lib/utils";
import {
  BEHIND_STRONG,
  CARD_TITLE,
  FactTile,
  PaceBar,
  toneText,
} from "@/components/budget/budget-shared";
import { Explain } from "@/components/explain/explain";
import { CostPlatforms, CostStatusChip, spanText } from "@/components/budget/extra-cost-words";

/**
 * Daily's last card: what is left of the month's reserve and what drew on it,
 * beside the month's extra costs. Whole brand, whatever the platform filter
 * says — the reserve belongs to no platform.
 */
export function ReserveAndCosts({
  reserve,
  costs,
  costTotal,
  month,
  today,
  rate,
  fmt,
}: {
  reserve: RangeReserve;
  costs: readonly ExtraCost[];
  /** The month's extra costs, spent so far of planned. */
  costTotal: { actual: number; plan: number };
  month: string;
  today: string;
  rate: number;
  fmt: (usd: number) => string;
}) {
  const hasReserve = reserve.kind === "month" && (reserve.reserve > 0 || reserve.used > 0);
  if (!hasReserve && costs.length === 0) return null;
  const drawn = reserve.kind === "month" ? round2(reserve.used + reserve.taken) : 0;
  const left = reserve.kind === "month" ? round2(reserve.reserve - drawn) : 0;
  const both = hasReserve && costs.length > 0;
  return (
    <section
      className={cn(panelClass(), "min-w-0", both && "grid gap-x-8 gap-y-6 @4xl/main:grid-cols-2")}
      aria-label={both ? "Reserve and extra costs" : hasReserve ? "Reserve" : "Extra costs"}
    >
      {hasReserve && reserve.kind === "month" && (
        <div className="min-w-0">
          <h2 className={CARD_TITLE}>Reserve</h2>
          <p className="mt-3 flex flex-wrap items-baseline gap-x-2 text-[13px] text-ink-2">
            <span
              className={cn(
                "font-display text-2xl tabular-nums text-ink",
                left < 0 && toneText(BEHIND_STRONG),
              )}
            >
              <Explain
                k="budget.reserveLeft"
                value={`${left < 0 ? "\u2212" : ""}${fmt(Math.abs(left))}`}
                steps={[
                  { label: "Reserve", value: fmt(reserve.reserve) },
                  { label: "Taken by extra costs", value: fmt(reserve.taken) },
                  { label: "Platforms past their plan", value: fmt(reserve.used) },
                ]}
              >
                {left < 0 && <span aria-hidden>&minus;</span>}
                {fmt(Math.abs(left))}
              </Explain>
            </span>
            {left < 0 ? "past the reserve" : "left"} of{" "}
            <span className="tabular-nums">{fmt(reserve.reserve)}</span>
          </p>
          {reserve.reserve > 0 && (
            <div className="mt-3">
              <PaceBar
                bar={{
                  key: "reserve",
                  label: "Reserve",
                  plan: reserve.reserve,
                  actual: drawn,
                  planToDate: 0,
                  delta: 0,
                  deviation: null,
                }}
                fmt={fmt}
                name="Reserve"
                tone={left < 0 ? BEHIND_STRONG : MUTED_TONE}
                words={`Reserve: ${fmt(drawn)} used of ${fmt(reserve.reserve)}`}
              />
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <FactTile label="Platforms past their plan">{fmt(reserve.used)}</FactTile>
            <FactTile label="Taken by extra costs">{fmt(reserve.taken)}</FactTile>
          </div>
        </div>
      )}
      {costs.length > 0 && (
        <div className="min-w-0">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={CARD_TITLE}>Extra costs</h2>
            {costTotal.plan > 0 && (
              <p className="mr-auto text-xs text-ink-2">
                <span className="font-semibold tabular-nums text-ink">{fmt(costTotal.actual)}</span> of{" "}
                <span className="tabular-nums">{fmt(costTotal.plan)}</span> spent
              </p>
            )}
            <DoorLink href="/budget/costs" label="All extra costs" />
          </header>
          <ul className="mt-2 divide-y divide-line">
            {costs.map((c) => {
              const inMonth = round2(
                c.days.filter((d) => d.date.slice(0, 7) === month).reduce((sum, d) => sum + d.amount, 0),
              );
              const cancelled = c.cancelledAt !== null;
              return (
                <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm last:pb-0">
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn("block truncate text-left font-semibold text-ink", cancelled && "text-ink-2 line-through")}
                      dir="auto"
                      title={c.name}
                    >
                      {c.name}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-ink-2">
                      <span className="tabular-nums">{spanText(c)}</span>
                      <CostPlatforms cost={c} />
                    </span>
                  </span>
                  <CostStatusChip cost={c} today={today} />
                  <span
                    className={cn("shrink-0 font-semibold tabular-nums text-ink", cancelled && "text-ink-2 line-through")}
                  >
                    {fmt(costUsd(c, inMonth, rate))}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
