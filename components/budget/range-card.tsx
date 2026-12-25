"use client";

import { plural, roas as fmtRoas, sar } from "@/lib/format";
import { pacingDeviation, type TrackerBar } from "@/lib/budget";
import type { RangeCardData } from "@/lib/budget-range";
import { Hero, HeroVerdict, PaceBar, anchorWords } from "@/components/budget/budget-shared";
import type { BreakdownBar } from "@/components/overview/metric-card";

/**
 * The hero card for a date range — Daily draws three (spend · revenue · ROAS)
 * from the model's `RangeCardData` (`lib/budget-range.ts`).
 */
export type RangeMetric = "spend" | "revenue" | "roas";

/** What Home adds to a card: where it comes from, its parts, and yesterday. */
export interface RangeCardExtras {
  aside?: React.ReactNode;
  bars?: BreakdownBar[];
  footer?: React.ReactNode;
}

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
 * Daily's hero card, for a date range: the big number is the range's
 * actual, the context says what was planned for the range, ONE PaceBar
 * (track = the range's plan, fill = actual, tick = expected through coverage,
 * pale extension = projection) and the verdict line. A fully covered range
 * is "final for <range>"; a range with no plan shows the number and says so.
 */
export function RangeCard({
  metric,
  title,
  card,
  fmtSpend,
  scope,
  extras = {},
}: {
  metric: RangeMetric;
  title: string;
  card: RangeCardData;
  fmtSpend: (usd: number) => string;
  /** What the figure covers when a platform filter is on ("TikTok", "whole brand"). */
  scope?: string;
  extras?: RangeCardExtras;
}) {
  const planned = (word: string) => (
    <span className="flex items-center gap-2">
      <span className="text-[11px] text-ink-3">{word}</span>
      {extras.aside}
    </span>
  );
  const named = (name: string) => (scope ? `${name} · ${scope}` : name);
  if (metric === "roas") {
    const r = card.roas;
    if (r.target === null) {
      return (
        <Hero
          {...extras}
          label={named("ROAS")}
          value={fmtRoas(r.actual)}
          context="no plan for this range"
        />
      );
    }
    const actual = r.actual ?? 0;
    const whole = r.rangeTarget ?? r.target;
    const scale = Math.max(actual, r.target, whole, r.projected ?? 0) * 1.15;
    const bar = roasBar(r.target, whole, r.actual);
    // The plan to date is named only when it reads differently from the month's.
    const uneven = r.state === "live" && fmtRoas(r.target) !== fmtRoas(whole);
    if (r.state === "future") {
      return (
        <Hero
          label={named("ROAS")}
          value={fmtRoas(whole)}
          {...extras}
          aside={planned("on plan")}
          context={<>for {title}</>}
        >
          <div className="mt-3">
            <PaceBar bar={bar} fmt={fmtRoas} name="ROAS" scale={scale} anchor="when it starts" />
          </div>
        </Hero>
      );
    }
    return (
      <Hero
        {...extras}
        label={named("ROAS")}
        value={fmtRoas(r.actual)}
        context={
          <>
            on plan{" "}
            {uneven && (
              <>
                <span className="tabular-nums text-ink-2">{fmtRoas(r.target)}</span> so far,{" "}
              </>
            )}
            <span className="tabular-nums text-ink-2">{fmtRoas(whole)}</span> for {title}
          </>
        }
      >
        <div className="mt-3">
          <PaceBar
            bar={bar}
            fmt={fmtRoas}
            name="ROAS"
            scale={scale}
            projection={r.state === "live" ? r.projected : null}
            anchor={anchorWords(r.through, r.lastData)}
          />
        </div>
        <HeroVerdict
          bar={bar}
          fmt={fmtRoas}
          projected={r.state === "live" ? r.projected : null}
          state={r.state}
          finalLabel={title}
          variant="target"
          vsLabel="vs plan"
        />
      </Hero>
    );
  }

  const side = metric === "revenue" ? card.revenue : card.spend;
  const fmt = metric === "revenue" ? sar : fmtSpend;
  const label = metric === "revenue" ? "Revenue" : "Spend";
  const { bar } = side;
  if (bar.plan <= 0) {
    return <Hero {...extras} label={named(label)} value={fmt(bar.actual)} context="no plan for this range" />;
  }
  if (side.state === "future") {
    return (
      <Hero
        label={named(label)}
        value={fmt(bar.plan)}
        {...extras}
        aside={planned("planned")}
        context={<>for {title}</>}
      >
        <div className="mt-3">
          <PaceBar bar={bar} fmt={fmt} name={label} anchor="when it starts" />
        </div>
        <OutsideNote side={side} fmt={fmt} />
      </Hero>
    );
  }
  return (
    <Hero
      {...extras}
      label={named(label)}
      value={fmt(bar.actual)}
      context={
        <>
          of <span className="tabular-nums text-ink-2">{fmt(bar.plan)}</span> planned for {title}
        </>
      }
    >
      <div className="mt-3">
        <PaceBar
          bar={bar}
          fmt={fmt}
          name={label}
          projection={side.state === "live" ? side.projected : null}
          anchor={anchorWords(side.through, side.lastData)}
        />
      </div>
      {side.unplanned.months > 0 ? (
        // Part of the range has actuals and no plan: the bar still shows the
        // range's plan against everything that happened, but a verdict and a
        // projection over that comparison would be noise — say why instead.
        <p className="mt-2 text-xs text-ink-3">
          <span className="tabular-nums text-ink-2">{fmt(side.unplanned.amount)}</span> of it
          fell in {side.unplanned.months === 1 ? "a month" : `${side.unplanned.months} months`}{" "}
          with no plan — nothing to pace the whole range against.
        </p>
      ) : (
        <HeroVerdict
          bar={bar}
          fmt={fmt}
          projected={side.projected}
          state={side.state}
          finalLabel={title}
          vsLabel={metric === "revenue" ? "vs target" : "vs plan"}
        />
      )}
      <OutsideNote side={side} fmt={fmt} />
    </Hero>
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
