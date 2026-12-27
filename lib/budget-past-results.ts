import {
  monthEndIso,
  monthStartIso,
  pctShare,
  prevMonthKey,
  type BudgetObjective,
  type PlatformCoverage,
  type ResultFigures,
} from "@/lib/budget";
import { buildRangeModel } from "@/lib/budget-range";
import { shiftIso } from "@/lib/date-presets";
import type { BudgetPacingSeries } from "@/db/queries/budget";

/**
 * What a platform did lately, beside what the planner is about to give it
 * (Studio as drawn, 2026-12-27; it replaces the 2026-12-24 "nothing from past
 * months"). PLATFORM-REPORTED, off the same model Daily reads, so November here
 * and November there are the same numbers. Never the store's revenue.
 */
export const PAST_WINDOWS = ["month", "30d"] as const;
export type PastWindow = (typeof PAST_WINDOWS)[number];

export interface PastFigures extends ResultFigures {
  spend: number;
}
export interface PastPlatform extends PastFigures {
  /** Of what every platform spent in the window, percent. */
  share: number | null;
  stages: Partial<Record<BudgetObjective, PastFigures>>;
}
export interface PastResults {
  from: string;
  to: string;
  platforms: Record<string, PastPlatform>;
}

/**
 * The two windows for a planned month: the last calendar month that is over AND
 * comes before it, and the 30 days ending yesterday.
 */
export function pastWindows(month: string, today: string): Record<PastWindow, { from: string; to: string }> {
  const lastOver = prevMonthKey(today.slice(0, 7));
  const before = prevMonthKey(month);
  const full = before < lastOver ? before : lastOver;
  return {
    month: { from: monthStartIso(full), to: monthEndIso(full) },
    "30d": { from: shiftIso(today, -30), to: shiftIso(today, -1) },
  };
}

export function buildPastResults(input: {
  from: string;
  to: string;
  series: BudgetPacingSeries;
  coverage: PlatformCoverage;
  rate: number;
  today: string;
}): PastResults {
  const { from, to, coverage, rate, today } = input;
  const inWindow = (r: { date: string }) => r.date >= from && r.date <= to;
  const { board } = buildRangeModel({
    from,
    to,
    series: { spend: input.series.spend.filter(inWindow), days: input.series.days.filter(inWindow) },
    plans: [],
    rate,
    platforms: [],
    coverage,
    storeHorizon: null,
    today,
  });
  const total = board.platforms.reduce((sum, p) => sum + p.actual, 0);
  return {
    from,
    to,
    platforms: Object.fromEntries(
      board.platforms
        .filter((p) => p.actual > 0)
        .map((p) => [
          p.key,
          {
            ...p.results,
            spend: p.actual,
            share: pctShare(p.actual, total),
            stages: Object.fromEntries(
              Object.entries(p.resultsByObjective).map(([stage, r]) => [stage, { ...r.results, spend: r.spend }]),
            ),
          },
        ]),
    ),
  };
}

/** The days both windows need, for ONE scan. */
export function pastSpan(windows: Record<PastWindow, { from: string; to: string }>): { from: string; to: string } {
  const all = Object.values(windows);
  return {
    from: all.map((w) => w.from).sort()[0]!,
    to: all.map((w) => w.to).sort().at(-1)!,
  };
}
