/**
 * The plan curve's EDITING vocabulary (2026-12, second pass): SELECT days,
 * then say what they get — a level (× a normal day), an amount per day, a
 * share of the month, or a ramp from one value to another. Pure — no React,
 * no DB.
 *
 * Storage is the same thing it has been since v2: a curve month is
 * `Record<day, weight>` with absent = 1. What changed is that a weight is now
 * ANY number in [WEIGHT_MIN, WEIGHT_MAX] at the stored precision — 0 is a day
 * off, and there is no 0.5 grid — so an amount typed here is the amount the
 * plan carries (user decision: "customize it as much as I want").
 *
 * Nothing in this file is stored. An edit WRITES weights and `curveRuns` READS
 * them back, so a plan reopens as the same short list it was saved as — a
 * ramp included, because a ramp is recognised from its weights.
 */
import { WEIGHT_DECIMALS, WEIGHT_MAX, WEIGHT_MIN, monthStartIso } from "@/lib/budget";

export type DayWeights = Record<number, number>;

const SCALE = 10 ** WEIGHT_DECIMALS;
/** Two weights are one level when they agree at the stored precision. */
const SAME = 0.5 / SCALE;
/** Neighbouring steps of one ramp differ by the rounding of their ends. */
const STEP_SLACK = 2.5 / SCALE;
/** A step smaller than this is a flat run, not a ramp. */
const MIN_STEP = 1e-4;
/** A ramp needs a middle: two days are just two different days. */
export const RAMP_MIN_DAYS = 3;

/** Clamp to the bounds and round to the stored precision; garbage → normal. */
export function cleanWeight(weight: number): number {
  if (!Number.isFinite(weight)) return 1;
  const clamped = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, weight));
  return Math.round(clamped * SCALE) / SCALE;
}

const weightOf = (weights: DayWeights, day: number) => weights[day] ?? 1;
const same = (a: number, b: number) => Math.abs(a - b) <= SAME;

function weightSum(weights: DayWeights, totalDays: number): number {
  let sum = 0;
  for (let day = 1; day <= totalDays; day++) sum += weightOf(weights, day);
  return sum;
}

/** Inclusive day range, clamped to the month and ordered. */
export function dayRange(from: number, to: number, totalDays: number): number[] {
  const a = Math.max(1, Math.min(totalDays, Math.floor(Math.min(from, to))));
  const b = Math.max(1, Math.min(totalDays, Math.floor(Math.max(from, to))));
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** Sorted, de-duplicated, inside the month. */
export function cleanDays(days: Iterable<number>, totalDays: number): number[] {
  return [...new Set(days)]
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= totalDays)
    .sort((a, b) => a - b);
}

/** True when sorted `days` are one unbroken run. */
export function isContiguous(days: readonly number[]): boolean {
  return days.length > 0 && days[days.length - 1]! - days[0]! === days.length - 1;
}

// ── Writing ──────────────────────────────────────────────────────────────────

/** Why an edit was refused — the editor turns each into a sentence. */
export type CurveEditError =
  /** Every day of the month would be off. */
  | "all_off"
  /** No other day carries weight, so these days already share the whole plan. */
  | "needs_other_days"
  /** The days would take the whole plan or more. */
  | "over_plan"
  /** A day would need more than WEIGHT_MAX × a normal day. */
  | "too_much";

export type CurveEdit =
  | { ok: true; weights: DayWeights }
  | { ok: false; error: CurveEditError };

/**
 * Apply per-day weights. Weight 1 removes the override (1 = no override), and
 * a month whose days all land on ONE level is "every day equal" — stored as
 * nothing, since a curve is only its proportions.
 */
function write(
  weights: DayWeights,
  entries: ReadonlyArray<readonly [number, number]>,
  totalDays: number,
): CurveEdit {
  if (entries.some(([, w]) => w > WEIGHT_MAX + SAME)) return { ok: false, error: "too_much" };
  const next: DayWeights = {};
  for (let day = 1; day <= totalDays; day++) {
    const w = weights[day];
    if (w !== undefined && w !== 1) next[day] = w;
  }
  for (const [day, weight] of entries) {
    if (day < 1 || day > totalDays) continue;
    const w = cleanWeight(weight);
    if (w === 1) delete next[day];
    else next[day] = w;
  }
  if (weightSum(next, totalDays) <= 0) return { ok: false, error: "all_off" };
  const first = weightOf(next, 1);
  let level = true;
  for (let day = 2; day <= totalDays && level; day++) level = same(weightOf(next, day), first);
  return { ok: true, weights: level ? {} : next };
}

/** Every one of `days` at `weight` × a normal day (0 = off, 1 = normal). */
export function setLevel(
  weights: DayWeights,
  days: readonly number[],
  weight: number,
  totalDays: number,
): CurveEdit {
  return write(
    weights,
    days.map((d) => [d, weight] as const),
    totalDays,
  );
}

/** The straight line between two values over `n` days. */
function line(from: number, to: number, n: number): number[] {
  if (n <= 1) return [from];
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
}

/** `days` (sorted) climb or fall in equal steps from `from` × to `to` ×. */
export function setRamp(
  weights: DayWeights,
  days: readonly number[],
  from: number,
  to: number,
  totalDays: number,
): CurveEdit {
  const levels = line(from, to, days.length);
  return write(
    weights,
    days.map((d, i) => [d, levels[i]!] as const),
    totalDays,
  );
}

/**
 * The weights that make each of `days` plan its `amounts[i]` out of `planned`,
 * every other day kept as it is. With O = Σ other weights and A = Σ amounts,
 * the days' weights must total S where planned·S ÷ (O + S) = A, so
 * S = A·O ÷ (planned − A) and each wᵢ = aᵢ·(O + S) ÷ planned.
 */
function solveAmounts(
  weights: DayWeights,
  days: readonly number[],
  amounts: readonly number[],
  totalDays: number,
  planned: number,
): CurveEdit {
  const inSet = new Set(days);
  let others = 0;
  for (let day = 1; day <= totalDays; day++) {
    if (!inSet.has(day)) others += weightOf(weights, day);
  }
  if (others <= 0) return { ok: false, error: "needs_other_days" };
  const asked = amounts.reduce((s, a) => s + a, 0);
  if (!(planned > 0) || asked >= planned) return { ok: false, error: "over_plan" };
  const scale = (others + (asked * others) / (planned - asked)) / planned;
  return write(
    weights,
    days.map((d, i) => [d, amounts[i]! * scale] as const),
    totalDays,
  );
}

/** Each of `days` plans `perDay` (same unit as `planned`); 0 = off. */
export function setAmount(
  weights: DayWeights,
  days: readonly number[],
  totalDays: number,
  planned: number,
  perDay: number,
): CurveEdit {
  return solveAmounts(
    weights,
    days,
    days.map(() => perDay),
    totalDays,
    planned,
  );
}

/** `days` (sorted) run in equal steps from `first` per day to `last` per day. */
export function setAmountRamp(
  weights: DayWeights,
  days: readonly number[],
  totalDays: number,
  planned: number,
  first: number,
  last: number,
): CurveEdit {
  return solveAmounts(weights, days, line(first, last, days.length), totalDays, planned);
}

/** `days` together take `sharePct`% of the month, split evenly between them. */
export function setShare(
  weights: DayWeights,
  days: readonly number[],
  totalDays: number,
  sharePct: number,
): CurveEdit {
  if (days.length === 0) return { ok: true, weights };
  return solveAmounts(
    weights,
    days,
    days.map(() => sharePct / days.length),
    totalDays,
    100,
  );
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** One row of the special-days list. */
export type CurveRun =
  /** Consecutive days at one level. */
  | { kind: "flat"; from: number; to: number; weight: number }
  /** Consecutive days in equal steps from one level to another. */
  | { kind: "ramp"; from: number; to: number; startWeight: number; endWeight: number };

/** How many days from `day` on sit at `day`'s level. */
function flatLength(weights: DayWeights, day: number, totalDays: number): number {
  const w = weightOf(weights, day);
  let n = 1;
  while (day + n <= totalDays && same(weightOf(weights, day + n), w)) n++;
  return n;
}

/** How many days from `day` on move in one equal, non-zero step (≥ 2, or 1). */
function rampLength(weights: DayWeights, day: number, totalDays: number): number {
  if (day >= totalDays) return 1;
  const step = weightOf(weights, day + 1) - weightOf(weights, day);
  if (Math.abs(step) < MIN_STEP) return 1;
  let n = 2;
  while (
    day + n <= totalDays &&
    Math.abs(weightOf(weights, day + n) - weightOf(weights, day + n - 1) - step) <= STEP_SLACK
  ) {
    n++;
  }
  return n;
}

/**
 * The length of the ramp the LIST shows starting at `day`, or 0. A ramp may
 * start or end on a normal day (×1 → ×2 is a ramp), but RAMP_MIN_DAYS of its
 * days must differ from normal — otherwise two unrelated special days next to
 * a normal one (×3, ×2, then ×1) would read as a ramp nobody drew.
 */
function listedRamp(weights: DayWeights, day: number, totalDays: number): number {
  const n = rampLength(weights, day, totalDays);
  if (n < RAMP_MIN_DAYS) return 0;
  let special = 0;
  for (let d = day; d < day + n; d++) if (!same(weightOf(weights, d), 1)) special++;
  return special >= RAMP_MIN_DAYS ? n : 0;
}

/**
 * The days that differ from normal, as the fewest rows that say it: runs at
 * one level, and ramps. A level run gives its last day to a ramp that begins
 * there, so "×2 for a week, then down to ×1" is two rows.
 */
export function curveRuns(weights: DayWeights, totalDays: number): CurveRun[] {
  const runs: CurveRun[] = [];
  let day = 1;
  while (day <= totalDays) {
    const w = weightOf(weights, day);
    const flat = flatLength(weights, day, totalDays);
    if (flat >= 2) {
      const last = day + flat - 1;
      const end = listedRamp(weights, last, totalDays) > 0 ? last - 1 : last;
      if (!same(w, 1)) runs.push({ kind: "flat", from: day, to: end, weight: w });
      day = end + 1;
      continue;
    }
    const ramp = listedRamp(weights, day, totalDays);
    if (ramp > 0) {
      const to = day + ramp - 1;
      runs.push({
        kind: "ramp",
        from: day,
        to,
        startWeight: w,
        endWeight: weightOf(weights, to),
      });
      day = to + 1;
      continue;
    }
    if (!same(w, 1)) runs.push({ kind: "flat", from: day, to: day, weight: w });
    day++;
  }
  return runs;
}

/** What a selection currently holds — decides what the editor's boxes show. */
export type SelectionShape =
  | { kind: "flat"; weight: number }
  | { kind: "ramp"; startWeight: number; endWeight: number }
  | { kind: "mixed" };

export function selectionShape(weights: DayWeights, days: readonly number[]): SelectionShape {
  if (days.length === 0) return { kind: "mixed" };
  const first = weightOf(weights, days[0]!);
  if (days.every((d) => same(weightOf(weights, d), first))) return { kind: "flat", weight: first };
  if (days.length >= RAMP_MIN_DAYS && isContiguous(days)) {
    const last = days[days.length - 1]!;
    if (rampLength(weights, days[0]!, last) >= days.length) {
      return { kind: "ramp", startWeight: first, endWeight: weightOf(weights, last) };
    }
  }
  return { kind: "mixed" };
}

// ── Quick selections ─────────────────────────────────────────────────────────

/** Weekday (0 = Sunday) of a day of `month` (YYYY-MM or any ISO date in it). */
export function weekdayOf(month: string, day: number): number {
  const start = monthStartIso(month);
  return new Date(`${start.slice(0, 8)}${String(day).padStart(2, "0")}T00:00:00Z`).getUTCDay();
}

/** Fri–Sat: the Saudi weekend, not Sat–Sun. */
export const isWeekend = (month: string, day: number): boolean => {
  const weekday = weekdayOf(month, day);
  return weekday === 5 || weekday === 6;
};

/** A named set of days the editor can select in one click. It sets NOTHING —
 *  the user then types what those days get. */
export interface CurveSelect {
  key: "weekends" | "fridays" | "paydays" | "last7";
  label: string;
  title: string;
  days: (month: string, totalDays: number) => number[];
}

const monthDays = (totalDays: number) => Array.from({ length: totalDays }, (_, i) => i + 1);

export const CURVE_SELECTS: readonly CurveSelect[] = [
  {
    key: "weekends",
    label: "Weekends",
    title: "Every Friday and Saturday",
    days: (month, totalDays) => monthDays(totalDays).filter((d) => isWeekend(month, d)),
  },
  {
    key: "fridays",
    label: "Fridays",
    title: "Every Friday",
    days: (month, totalDays) => monthDays(totalDays).filter((d) => weekdayOf(month, d) === 5),
  },
  {
    key: "paydays",
    label: "Paydays",
    title: "The 10th and the 25th",
    days: (_month, totalDays) => [10, 25].filter((d) => d <= totalDays),
  },
  {
    key: "last7",
    label: "Last 7 days",
    title: "The last seven days of the month",
    days: (_month, totalDays) => dayRange(totalDays - 6, totalDays, totalDays),
  },
];
