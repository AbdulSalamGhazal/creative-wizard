/**
 * The plan curve's EDITING vocabulary (2026-12): patterns, brushes, special
 * days and "type the dollars". Pure — no React, no DB.
 *
 * Storage is unchanged: a curve month is still `Record<day, weight>` with
 * absent = 1, every weight on the 0.5 grid within [WEIGHT_MIN, WEIGHT_MAX].
 * Nothing here is stored — a pattern is a way of WRITING weights, and the
 * special-days list is a way of READING them, so a plan reopens exactly as it
 * was saved (user decision: patterns only, no smooth shapes, because a smooth
 * shape would reopen as 31 unnamed rows).
 */
import { WEIGHT_MAX, WEIGHT_MIN } from "@/validators/budget";
import { monthStartIso } from "@/lib/budget";

export type DayWeights = Record<number, number>;

/** Snap to the stored grid (0.5) and bounds. */
export function snapWeight(weight: number): number {
  if (!Number.isFinite(weight)) return 1;
  return Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(weight * 2) / 2));
}

/** Set days to a weight; weight 1 removes the override (1 = no override). */
export function setDays(weights: DayWeights, days: readonly number[], weight: number): DayWeights {
  const next = { ...weights };
  const w = snapWeight(weight);
  for (const day of days) {
    if (w === 1) delete next[day];
    else next[day] = w;
  }
  return next;
}

/** The three brushes. "Off" (×0) is deliberately absent — weights stay ≥ 0.5. */
export const CURVE_BRUSHES = [
  { key: "high", label: "High", weight: 2 },
  { key: "normal", label: "Normal", weight: 1 },
  { key: "low", label: "Low", weight: 0.5 },
] as const;
export type CurveBrush = (typeof CURVE_BRUSHES)[number]["key"];

/** A pattern: a named set of days at one weight, toggled on and off. */
export interface CurvePattern {
  key: "paydays" | "weekends";
  label: string;
  title: string;
  weight: number;
  days: (month: string, totalDays: number) => number[];
}

export const CURVE_PATTERNS: readonly CurvePattern[] = [
  {
    key: "paydays",
    label: "Paydays ×3",
    title: "The 10th and the 25th at three times a normal day",
    weight: 3,
    days: (_month, totalDays) => [10, 25].filter((d) => d <= totalDays),
  },
  {
    key: "weekends",
    label: "Weekends ×½",
    // Fri–Sat: the Saudi weekend, not Sat–Sun.
    title: "Fridays and Saturdays at half a normal day",
    weight: 0.5,
    days: (month, totalDays) => {
      const start = monthStartIso(month);
      const out: number[] = [];
      for (let day = 1; day <= totalDays; day++) {
        const weekday = new Date(
          `${start.slice(0, 8)}${String(day).padStart(2, "0")}T00:00:00Z`,
        ).getUTCDay();
        if (weekday === 5 || weekday === 6) out.push(day);
      }
      return out;
    },
  },
];

const weightOf = (weights: DayWeights, day: number) => weights[day] ?? 1;

/*
 * Patterns can share a day (the 25th is a payday AND, some months, a Friday).
 * `CURVE_PATTERNS` order is PRIORITY: an earlier pattern that is on owns the
 * shared day, so a later one neither overwrites it nor counts it when asking
 * "am I on?" — and turning the earlier one off hands the day back to the
 * later one's weight instead of to normal.
 */

/** A pattern's days minus those owned by an earlier pattern that is on. */
function ownDays(
  pattern: CurvePattern,
  weights: DayWeights,
  month: string,
  totalDays: number,
): number[] {
  const idx = CURVE_PATTERNS.findIndex((p) => p.key === pattern.key);
  const taken = new Set<number>();
  for (const earlier of CURVE_PATTERNS.slice(0, Math.max(0, idx))) {
    if (patternIsOn(earlier, weights, month, totalDays)) {
      for (const d of earlier.days(month, totalDays)) taken.add(d);
    }
  }
  return pattern.days(month, totalDays).filter((d) => !taken.has(d));
}

/** A pattern is ON when every day it owns carries its weight. */
export function patternIsOn(
  pattern: CurvePattern,
  weights: DayWeights,
  month: string,
  totalDays: number,
): boolean {
  const days = ownDays(pattern, weights, month, totalDays);
  return days.length > 0 && days.every((d) => weightOf(weights, d) === pattern.weight);
}

/**
 * Toggle a pattern. On: the days it owns take its weight (overwriting). Off:
 * only the days still at its weight change — a day the user edited since
 * keeps the edit — and each goes back to the next pattern that is on and
 * includes it, else to normal.
 */
export function togglePattern(
  pattern: CurvePattern,
  weights: DayWeights,
  month: string,
  totalDays: number,
): DayWeights {
  const days = ownDays(pattern, weights, month, totalDays);
  if (!patternIsOn(pattern, weights, month, totalDays)) {
    return setDays(weights, days, pattern.weight);
  }
  const idx = CURVE_PATTERNS.findIndex((p) => p.key === pattern.key);
  const later = CURVE_PATTERNS.slice(idx + 1).filter((p) =>
    patternIsOn(p, weights, month, totalDays),
  );
  let next = weights;
  for (const day of days) {
    if (weightOf(weights, day) !== pattern.weight) continue;
    const heir = later.find((p) => p.days(month, totalDays).includes(day));
    next = setDays(next, [day], heir ? heir.weight : 1);
  }
  return next;
}

/** Inclusive day range, clamped to the month and ordered. */
export function dayRange(from: number, to: number, totalDays: number): number[] {
  const a = Math.max(1, Math.min(totalDays, Math.floor(Math.min(from, to))));
  const b = Math.max(1, Math.min(totalDays, Math.floor(Math.max(from, to))));
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** One row of the special-days list: a run of consecutive days at one weight. */
export interface SpecialRun {
  from: number;
  to: number;
  weight: number;
}

/** The days that differ from normal, as runs of consecutive equal weights. */
export function specialRuns(weights: DayWeights, totalDays: number): SpecialRun[] {
  const runs: SpecialRun[] = [];
  for (let day = 1; day <= totalDays; day++) {
    const w = weightOf(weights, day);
    if (w === 1) continue;
    const last = runs[runs.length - 1];
    if (last && last.to === day - 1 && last.weight === w) last.to = day;
    else runs.push({ from: day, to: day, weight: w });
  }
  return runs;
}

/**
 * The weight that makes EACH of `days` plan `perDay` out of `planned`, with
 * every other day kept as it is. Solves planned·w ÷ (others + n·w) = perDay
 * → w = perDay·others ÷ (planned − n·perDay), then snaps to the grid — so the
 * figure shown afterwards may differ slightly from the one typed.
 */
export function weightForAmount(
  weights: DayWeights,
  days: readonly number[],
  totalDays: number,
  planned: number,
  perDay: number,
): number {
  if (!(planned > 0) || !(perDay > 0) || days.length === 0) return WEIGHT_MIN;
  const inRun = new Set(days);
  let others = 0;
  for (let day = 1; day <= totalDays; day++) {
    if (!inRun.has(day)) others += weightOf(weights, day);
  }
  const denom = planned - days.length * perDay;
  if (denom <= 0 || others <= 0) return WEIGHT_MAX;
  return snapWeight((perDay * others) / denom);
}
