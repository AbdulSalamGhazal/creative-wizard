"use client";

import type { ReactNode } from "react";
import { CircleDollarSign, Store, Zap } from "lucide-react";
import { plural, roas as fmtRoas, sar, sarCompact, signedPct } from "@/lib/format";
import { pacingDeviation, pacingTone, variancePct, type TrackerBar } from "@/lib/budget";
import type { RangeCardData } from "@/lib/budget-range";
import { MetricCard } from "@/components/overview/metric-card";
import { FactTile, PaceBar, VerdictPill, anchorWords, toneText } from "@/components/budget/budget-shared";
import { Explain } from "@/components/explain/explain";

/**
 * The hero card for a date range — Daily draws three (spend · revenue · ROAS)
 * from the model's `RangeCardData` (`lib/budget-range.ts`).
 */
export type RangeMetric = "spend" | "revenue" | "roas";

const ICON = { spend: CircleDollarSign, revenue: Store, roas: Zap } as const;

/**
 * The ROAS card's bar: a ratio against a target. The tick is the plan's ROAS
 * to date (the verdict), `plan` the whole range's (the projection's yardstick);
 * there is no verdict before any spend (actual null).
 */
function roasBar(target: number, rangeTarget: number, actual: number | null): TrackerBar {
  return {
    key: "roas",
    label: "ROAS",
    plan: rangeTarget,
    actual: actual ?? 0,
    planToDate: target,
    delta: (actual ?? 0) - target,
    deviation: actual === null ? null : pacingDeviation(actual, target),
  };
}

/**
 * Daily's hero card, for a date range: the metric and its verdict, the range's
 * actual, what was planned, ONE PaceBar (track = the range's plan, fill =
 * actual, tick = expected through coverage, pale extension = projection), then
 * what the bar says in figures: expected so far, where this pace lands, and
 * how far that is from the plan. A fully covered range is "final"; a range
 * with no plan shows the number and says so.
 */
export function RangeCard({
  metric,
  title,
  card,
  fmtSpend,
  fmtWhole,
  scope,
}: {
  metric: RangeMetric;
  title: string;
  card: RangeCardData;
  /** To the cent: the headline. */
  fmtSpend: (usd: number) => string;
  /** Whole units: the figures under the bar. */
  fmtWhole: (usd: number) => string;
  /** What the figure covers when a platform filter is on ("TikTok", "whole brand"). */
  scope?: ReactNode;
}) {
  const label = metric === "roas" ? "ROAS" : metric === "revenue" ? "Revenue" : "Spend";
  const shell = { label, labelScope: scope, icon: ICON[metric], hideBreakdown: true };

  if (metric === "roas") {
    const r = card.roas;
    const roasExplain = {
      k: "budget.roas",
      steps: [
        { label: "Store revenue", value: sar(r.parts.revenueSar) },
        { label: "Ad spend with extra costs", value: fmtSpend(r.parts.spendUsd) },
      ],
    } as const;
    if (r.target === null) {
      return (
        <MetricCard {...shell} value={fmtRoas(r.actual)} explain={roasExplain} caption="No plan for this month" />
      );
    }
    const whole = r.rangeTarget ?? r.target;
    const future = r.state === "future";
    const live = r.state === "live";
    const bar = roasBar(r.target, whole, future ? null : r.actual);
    return (
      <MetricCard
        {...shell}
        value={fmtRoas(future ? whole : r.actual)}
        // Before the range starts the figure is the plan's, not a worked-out ROAS.
        explain={future ? undefined : roasExplain}
        aside={!future && <VerdictPill bar={bar} fmt={fmtRoas} variant="target" />}
        caption={future ? `On plan for ${title}` : <Planned amount={fmtRoas(whole)} title={title} />}
      >
        <div className="mt-4">
          <PaceBar
            bar={bar}
            fmt={fmtRoas}
            name="ROAS"
            scale={Math.max(bar.actual, r.target, whole, r.projected ?? 0) * 1.15}
            projection={live ? r.projected : null}
            anchor={future ? "when it starts" : anchorWords(r.through, r.lastData)}
          />
        </div>
        <Facts
          state={r.state}
          expected={fmtRoas(r.target)}
          projected={r.projected}
          plan={whole}
          fmt={fmtRoas}
        />
      </MetricCard>
    );
  }

  const side = metric === "revenue" ? card.revenue : card.spend;
  const fmt = metric === "revenue" ? sar : fmtSpend;
  const short = metric === "revenue" ? sarCompact : fmtWhole;
  const { bar } = side;
  if (bar.plan <= 0) {
    return (
      <MetricCard
        {...shell}
        value={fmt(bar.actual)}
        explain={{ k: metric === "spend" ? "budget.spend" : "budget.revenue" }}
        caption="No plan for this month"
      />
    );
  }
  const future = side.state === "future";
  // Part of the range has actuals and no plan: the bar still shows the plan
  // against everything that happened, but a verdict and a projection over that
  // comparison would be noise — say why instead.
  const judged = side.unplanned.months === 0;
  return (
    <MetricCard
      {...shell}
      value={fmt(future ? bar.plan : bar.actual)}
      // Before the range starts the figure is the plan's, not what happened.
      explain={future ? undefined : { k: metric === "spend" ? "budget.spend" : "budget.revenue" }}
      aside={
        !future &&
        judged &&
        (metric === "spend" && bar.deviation !== null ? (
          <Explain k="budget.gap">
            <VerdictPill bar={bar} fmt={short} />
          </Explain>
        ) : (
          <VerdictPill bar={bar} fmt={short} />
        ))
      }
      caption={future ? `Planned for ${title}` : <Planned amount={fmt(bar.plan)} title={title} />}
    >
      <div className="mt-4">
        <PaceBar
          bar={bar}
          fmt={fmt}
          name={label}
          projection={side.state === "live" ? side.projected : null}
          anchor={future ? "when it starts" : anchorWords(side.through, side.lastData)}
        />
      </div>
      {judged ? (
        <Facts
          state={side.state}
          expected={short(bar.planToDate)}
          projected={side.projected}
          plan={bar.plan}
          fmt={short}
          explained={metric === "spend"}
        />
      ) : (
        <p className="mt-3 text-xs text-ink-2">
          <span className="tabular-nums text-ink">{fmt(side.unplanned.amount)}</span> of it fell in{" "}
          {side.unplanned.months === 1 ? "a month" : `${side.unplanned.months} months`} with no plan
        </p>
      )}
      <OutsideNote side={side} fmt={fmt} />
    </MetricCard>
  );
}

function Planned({ amount, title }: { amount: string; title: string }) {
  return (
    <>
      of <span className="tabular-nums text-ink">{amount}</span> planned for {title}
    </>
  );
}

/** The bar in figures, while the range is running; one word once it is over. */
function Facts({
  state,
  expected,
  projected,
  plan,
  fmt,
  explained = false,
}: {
  state: RangeCardData["spend"]["state"];
  expected: string;
  projected: number | null;
  plan: number;
  fmt: (v: number) => string;
  /** The spend card's figures explain themselves (explanation mode). */
  explained?: boolean;
}) {
  if (state === "final") return <p className="mt-3 text-xs text-ink-2">Final</p>;
  if (state !== "live") return null;
  const off = projected === null ? null : variancePct(projected, plan);
  return (
    <div className="mt-4 grid grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-1.5 [&>*]:px-2">
      <FactTile label="Expected so far">
        {explained ? (
          <Explain k="budget.expected" value={expected}>
            {expected}
          </Explain>
        ) : (
          expected
        )}
      </FactTile>
      <FactTile label="Projected">
        {explained && projected !== null ? (
          <Explain k="budget.projected" value={fmt(projected)}>
            {fmt(projected)}
          </Explain>
        ) : projected === null ? (
          "—"
        ) : (
          fmt(projected)
        )}
      </FactTile>
      <FactTile label="Projected vs plan">
        <span className={toneText(pacingTone(off), "text-ink")}>{off === null ? "—" : signedPct(off, 0)}</span>
      </FactTile>
    </div>
  );
}

/** What fell on days the plan left for later: shown, judged against nothing. */
function OutsideNote({ side, fmt }: { side: RangeCardData["spend"]; fmt: (v: number) => string }) {
  const { days, amount } = side.outside;
  if (days === 0) return null;
  return (
    <p className="mt-2 text-xs text-ink-2">
      {amount > 0 && (
        <>
          <span className="tabular-nums text-ink">{fmt(amount)}</span> more on{" "}
        </>
      )}
      <span className="tabular-nums">{plural(days, "day")}</span> not planned yet
    </p>
  );
}
