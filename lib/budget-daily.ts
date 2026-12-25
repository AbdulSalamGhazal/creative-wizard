import {
  BUDGET_OBJECTIVES,
  TOTAL_SERIES_KEY,
  comboSeriesKey,
  isoDaysBetween,
  pacingDeviation,
  platformSeriesKey,
  resultFigures,
  round2,
  type BudgetObjective,
  type ResultFigures,
} from "@/lib/budget";
import type { RangeModel } from "@/lib/budget-range";

/**
 * DAY PACING (2026-11-14, the Budget restructure) — one day at a time: what
 * the plan gave that day against what was spent on it. Read off the range
 * model's per-day maps; nothing is queried or expanded here.
 *
 * A day is judged ONLY on the platforms that have UPLOADED it — the raw last
 * uploaded day, not the month-level "a finished month is final" rule: a
 * platform that hasn't uploaded Nov 12 contributes neither its plan nor a $0
 * to Nov 12 (`reporting` says how many did), and the last two days of a
 * finished month nobody uploaded read "not reported", never −100%.
 *
 * In a CURVE month the day's plan is the curve's share of the month — nobody
 * typed it; in a day-by-day month it is the cell the sheet carried.
 */

export type DayState =
  /** Reported, with a plan to compare against. */
  | "judged"
  /** Reported, nothing planned that day (the actual is shown, no verdict). */
  | "no_plan"
  /** A past day no in-scope platform has uploaded yet — NOT zero. */
  | "not_reported"
  /** After today. */
  | "future";

export interface DayCell {
  date: string;
  state: DayState;
  /** The reporting platforms' plan for the day (the whole plan on a future day). */
  plan: number;
  /**
   * The WHOLE day's plan — every in-scope platform, reported or not. What the
   * day is meant to spend; `plan` is the part of it a verdict may be drawn on.
   */
  planAll: number;
  /**
   * Still to be spent: nothing reported and the day is today or later. Today
   * before its upload is `not_reported` by state, but it reads as the plan it
   * is waiting on (2026-12-06) — a PAST day nobody uploaded never does.
   */
  upcoming: boolean;
  /** Left for later in the plan — not a day off, and not a zero. */
  unplanned: boolean;
  /** Null when nothing is reported for the day. */
  actual: number | null;
  /** actual − plan (null unless judged). */
  delta: number | null;
  /** (actual − plan) ÷ plan (null unless judged). */
  deviation: number | null;
  /** How many in-scope platforms have reported the day, of how many. */
  reporting: number;
  platforms: number;
  /** Platform-reported results on the day (null = not reported / no day yet). */
  results: ResultFigures;
}

const at = (maps: Map<string, Map<string, number>>, key: string, date: string) =>
  maps.get(key)?.get(date);

function resultsAt(model: RangeModel, key: string, date: string, spend: number): ResultFigures {
  return resultFigures(
    spend,
    at(model.resultsPerDay.purchases, key, date) ?? null,
    at(model.resultsPerDay.value, key, date) ?? null,
  );
}

/** Has this platform uploaded this day? The RAW coverage, never the month rule. */
function reportedOn(model: RangeModel, platform: string, date: string): boolean {
  const last = model.coverage[platform] ?? null;
  return last !== null && last >= date;
}

const NO_RESULTS: ResultFigures = { purchases: null, purchaseValue: null, roas: null, cpa: null };

/** One cell per day of the model's range. */
export function buildDayGrid(model: RangeModel, today: string): DayCell[] {
  const keys = model.platformKeys;
  return isoDaysBetween(model.from, model.to).map((date) => {
    const reporters = keys.filter((p) => reportedOn(model, p, date));
    const reporting = reporters.length;
    const planAll = round2(at(model.planSpendPerDay, TOTAL_SERIES_KEY, date) ?? 0);
    const base = {
      date,
      reporting,
      platforms: keys.length,
      planAll,
      upcoming: reporting === 0 && date >= today,
      unplanned: model.unplanned.has(date),
    };
    if (reporting === 0) {
      return {
        ...base,
        state: date > today ? ("future" as const) : ("not_reported" as const),
        plan: planAll,
        actual: null,
        delta: null,
        deviation: null,
        results: NO_RESULTS,
      };
    }
    const plan = round2(
      reporters.reduce(
        (sum, p) => sum + (at(model.planSpendPerDay, platformSeriesKey(p), date) ?? 0),
        0,
      ),
    );
    // The actual of the platforms that reported the day — a laggard's
    // not-yet-uploaded day is absent from the map, never a zero in the sum.
    const actual = round2(at(model.spendPerDay, TOTAL_SERIES_KEY, date) ?? 0);
    const results = resultsAt(model, TOTAL_SERIES_KEY, date, actual);
    if (plan <= 0) {
      return { ...base, state: "no_plan" as const, plan: 0, actual, delta: null, deviation: null, results };
    }
    return {
      ...base,
      state: "judged" as const,
      plan,
      actual,
      delta: round2(actual - plan),
      deviation: pacingDeviation(actual, plan),
      results,
    };
  });
}

export interface DayLine {
  plan: number;
  actual: number;
  delta: number;
  /** Null when nothing was planned that day. */
  deviation: number | null;
}

export interface DayPlatform extends DayLine {
  platform: string;
  /** False = this platform hasn't uploaded the day yet: no figures, no zero. */
  reported: boolean;
  buckets: Array<DayLine & { objective: BudgetObjective }>;
  results: ResultFigures;
}

export interface DayDetail {
  date: string;
  cell: DayCell;
  /**
   * By VOLUME (2026-12-06): the platforms that reported the day, most spent
   * first; then the ones still to report, most planned first. A platform's
   * buckets stay in funnel order.
   */
  platforms: DayPlatform[];
  /** The range through this day: actual against each platform's own expectation. */
  toDate: { actual: number; expected: number; delta: number; deviation: number | null };
}

function line(plan: number, actual: number): DayLine {
  return {
    plan: round2(plan),
    actual: round2(actual),
    delta: round2(actual - plan),
    deviation: plan > 0 ? pacingDeviation(actual, plan) : null,
  };
}

/**
 * Reported platforms first, by what they spent; the rest by what they are
 * planned. `sort` is stable, so equal volumes keep the canonical platform order.
 */
function byVolume(a: DayPlatform, b: DayPlatform): number {
  if (a.reported !== b.reported) return a.reported ? -1 : 1;
  return a.reported ? b.actual - a.actual : b.plan - a.plan;
}

/** Everything about ONE day: each platform, its buckets, and the range to date. */
export function buildDayDetail(model: RangeModel, date: string, today: string): DayDetail {
  const cell =
    buildDayGrid(model, today).find((c) => c.date === date) ??
    ({
      date,
      state: "future",
      plan: 0,
      planAll: 0,
      upcoming: date >= today,
      unplanned: model.unplanned.has(date),
      actual: null,
      delta: null,
      deviation: null,
      reporting: 0,
      platforms: model.platformKeys.length,
      results: NO_RESULTS,
    } satisfies DayCell);

  const platforms: DayPlatform[] = model.platformKeys.map((p) => {
    const key = platformSeriesKey(p);
    const reported = reportedOn(model, p, date);
    const plan = at(model.planSpendPerDay, key, date) ?? 0;
    const actual = reported ? (at(model.spendPerDay, key, date) ?? 0) : 0;
    const buckets = BUDGET_OBJECTIVES.flatMap((objective) => {
      const combo = comboSeriesKey(p, objective);
      const bPlan = at(model.planSpendPerDay, combo, date) ?? 0;
      const bActual = reported ? (at(model.spendPerDay, combo, date) ?? 0) : 0;
      return bPlan > 0 || bActual > 0 ? [{ objective, ...line(bPlan, bActual) }] : [];
    });
    return {
      platform: p,
      reported,
      ...line(plan, actual),
      buckets,
      results: reported ? resultsAt(model, key, date, actual) : NO_RESULTS,
    };
  });

  let actualToDate = 0;
  let expectedToDate = 0;
  for (const iso of isoDaysBetween(model.from, date)) {
    if (model.card.spend.outside.days > 0 && model.unplanned.has(iso)) continue;
    actualToDate += at(model.spendPerDay, TOTAL_SERIES_KEY, iso) ?? 0;
    for (const p of model.platformKeys) {
      if (reportedOn(model, p, iso)) {
        expectedToDate += at(model.planSpendPerDay, platformSeriesKey(p), iso) ?? 0;
      }
    }
  }
  return {
    date,
    cell,
    // A platform that hasn't uploaded a day it could have is listed even with
    // no plan (its figures are owed); on a day still ahead, a platform with
    // nothing planned has nothing to say.
    platforms: platforms
      .filter((p) => p.plan > 0 || p.actual > 0 || (!p.reported && date <= today))
      .sort(byVolume),
    toDate: {
      actual: round2(actualToDate),
      expected: round2(expectedToDate),
      delta: round2(actualToDate - expectedToDate),
      deviation: expectedToDate > 0 ? pacingDeviation(actualToDate, expectedToDate) : null,
    },
  };
}
