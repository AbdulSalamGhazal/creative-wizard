import {
  BUDGET_OBJECTIVES,
  allocationsFromDays,
  buildPlanSeries,
  budgetComboKey,
  dayWeights,
  daysInMonth,
  monthStartIso,
  round2,
  splitByWeights,
  type PlanDayCell,
  type PlanSeriesSource,
} from "@/lib/budget";
import { ALL_PLATFORMS } from "@/lib/palette";

/**
 * EDITING A MONTH THAT IS ALREADY RUNNING (2026-12-24, the Budget rebuild).
 *
 * The planner chooses, on every edit, whether past days are KEPT. Kept: the
 * days before `openFrom` stay exactly as they are and the money typed is for
 * the open days only. Not kept: `openFrom` is 1 and the whole month re-spreads.
 *
 * One shared curve can't hold "TikTok had 30% until the 23rd and 50% after",
 * so an edit that keeps days is stored as DAY CELLS (`planMode: "daily"`),
 * the same cells an uploaded sheet writes. That is also what makes a sheet
 * month editable: its cells are the starting point, not a lock.
 *
 * Pure: the page previews with it and the server writes with it, so the
 * preview can't disagree with what is saved — and the kept days come from the
 * STORED plan on the server, never from the browser.
 */

/** What a kept day carries: what was planned, or what was really spent. */
export const KEEP_MODES = ["planned", "spent"] as const;
export type KeepMode = (typeof KEEP_MODES)[number];

/** One platform × stage amount over the OPEN days. */
export interface OpenAmount {
  platform: string;
  objective: string;
  plannedSpend: number;
}

/** Actual spend in the month, for `keep: "spent"`. */
export interface SpentCells {
  cells: ReadonlyArray<PlanDayCell>;
  /** Last uploaded day number per platform inside this month (0 = none). */
  coveredDay: Readonly<Record<string, number>>;
}

export interface ComposeEditInput {
  /** The plan as stored. */
  base: PlanSeriesSource;
  /** The first day the edit may change (1 = the whole month). */
  openFrom: number;
  /** The last day it may change (absent = the month's end): Pricing's commit changes a span. */
  openTo?: number;
  keep: KeepMode;
  spent?: SpentCells;
  open: ReadonlyArray<OpenAmount>;
  /** The revenue target of the open days, SAR (null = none). */
  openRevenueSar: number | null;
  /** The curve over the open days, or null = every line keeps its own days. */
  weights: Record<number, number> | null;
  /** Open days that had no plan: each takes an average day of whatever shape the open money follows. */
  fill?: ReadonlySet<number>;
}

export interface ComposedPlan {
  days: PlanDayCell[];
  /** SAR per day, index 0 = day 1; null = the month has no revenue target. */
  dayRevenue: number[] | null;
  plannedRevenueSar: number | null;
}

/**
 * A stored month as day cells, whatever mode it was planned in. A curve
 * month's lines are split cents-exactly, so the cells sum to the allocations.
 */
export function planCellsOf(src: PlanSeriesSource): PlanDayCell[] {
  if (src.planMode === "daily") return src.planDays.map((c) => ({ ...c }));
  const weights = dayWeights(monthStartIso(src.month), src.dayWeights);
  return src.allocations.flatMap((a) =>
    splitByWeights(a.plannedSpend, weights).flatMap((plannedSpend, i) =>
      plannedSpend > 0
        ? [{ day: i + 1, platform: a.platform, objective: a.objective, plannedSpend }]
        : [],
    ),
  );
}

function sumFrom(values: readonly number[], openFrom: number): number {
  let sum = 0;
  for (let i = openFrom - 1; i < values.length; i++) sum += values[i] ?? 0;
  return sum;
}

type Span = Pick<ComposeEditInput, "openFrom" | "openTo" | "fill">;
const isOpen = (day: number, s: Span) => day >= s.openFrom && day <= (s.openTo ?? Infinity);

/** Keep only the open days of a shape; null when nothing is left to follow. */
function openShape(values: readonly number[], span: Span): number[] | null {
  const shape = values.map((v, i) => (isOpen(i + 1, span) ? Math.max(0, v) : 0));
  const on = shape.filter((v) => v > 0);
  if (on.length === 0) return null;
  const average = on.reduce((s, v) => s + v, 0) / on.length;
  return shape.map((v, i) => (v === 0 && span.fill?.has(i + 1) && isOpen(i + 1, span) ? average : v));
}

/**
 * The open days' shape per line: the curve when one is given, else the line's
 * own days, else its platform's, else the month's, else every day equal.
 */
function shapeOf(
  input: ComposeEditInput,
  perDay: (match: (platform: string, objective: string) => boolean) => number[],
  platform: string,
  objective: string,
): number[] {
  const { weights } = input;
  const monthIso = monthStartIso(input.base.month);
  const equal = Array.from({ length: daysInMonth(monthIso) }, () => 1);
  if (weights) {
    return openShape(dayWeights(monthIso, weights), input) ?? openShape(equal, input)!;
  }
  return (
    openShape(perDay((p, o) => p === platform && o === objective), input) ??
    openShape(perDay((p) => p === platform), input) ??
    openShape(perDay(() => true), input) ??
    openShape(equal, input)!
  );
}

export function composeEdit(input: ComposeEditInput): ComposedPlan {
  const { base } = input;
  const closed = (day: number) => !isOpen(day, input);
  const unplanned = new Set(base.unplannedDays ?? []);
  const totalDays = daysInMonth(monthStartIso(base.month));
  const cells = planCellsOf(base);
  const perDay = (match: (platform: string, objective: string) => boolean) => {
    const out = new Array<number>(totalDays).fill(0);
    for (const c of cells) {
      if (c.day <= totalDays && match(c.platform, c.objective)) out[c.day - 1]! += c.plannedSpend;
    }
    return out;
  };

  // ── The kept days ─────────────────────────────────────────────────────────
  const kept = cells.filter((c) => closed(c.day));
  const spent = input.keep === "spent" ? input.spent : undefined;
  // A platform's day it has not uploaded has no real figure: it keeps its plan.
  const isSpentDay = (c: { platform: string; day: number }) =>
    spent !== undefined && c.day <= (spent.coveredDay[c.platform] ?? 0);
  const past = [
    ...kept.filter((c) => !isSpentDay(c)),
    ...(spent?.cells ?? []).filter((c) => closed(c.day) && !unplanned.has(c.day) && c.plannedSpend > 0 && isSpentDay(c)),
  ];

  // ── The open days ─────────────────────────────────────────────────────────
  const open = input.open.flatMap((a) =>
    a.plannedSpend > 0
      ? splitByWeights(a.plannedSpend, shapeOf(input, perDay, a.platform, a.objective)).flatMap(
          (plannedSpend, i) =>
            plannedSpend > 0
              ? [{ day: i + 1, platform: a.platform, objective: a.objective, plannedSpend }]
              : [],
        )
      : [],
  );

  const days = [...past, ...open]
    .map((c) => ({ ...c, plannedSpend: round2(c.plannedSpend) }))
    .sort((a, b) => a.day - b.day);

  // ── Revenue: kept days keep their target; the rest follows the open spend ──
  const before = buildPlanSeries(base).revenueDays();
  const keptShare = (before ?? []).map((v, i) => (closed(i + 1) ? v : 0));
  const keptSum = round2(keptShare.reduce((s, v) => s + v, 0));
  // Cents-exact: 23 rounded days must still add up to what they were together.
  const keptRevenue = keptSum > 0 ? splitByWeights(keptSum, keptShare) : keptShare;
  if (input.openRevenueSar === null && keptSum <= 0) {
    return { days, dayRevenue: null, plannedRevenueSar: null };
  }
  const openPerDay = new Array<number>(totalDays).fill(0);
  for (const c of open) openPerDay[c.day - 1]! += c.plannedSpend;
  const shape =
    openShape(openPerDay, { ...input, fill: undefined }) ??
    shapeOf(input, perDay, "", "");
  const openRevenue = splitByWeights(input.openRevenueSar ?? 0, shape);
  const dayRevenue = Array.from({ length: totalDays }, (_, i) =>
    round2(closed(i + 1) ? (keptRevenue[i] ?? 0) : (openRevenue[i] ?? 0)),
  );
  return {
    days,
    dayRevenue,
    plannedRevenueSar: round2(dayRevenue.reduce((s, v) => s + v, 0)) || null,
  };
}

/** A stored month split at `openFrom`: the kept days' sums and the open ones. */
export interface PlanSplit {
  kept: number;
  open: number;
  keptByPlatform: Record<string, number>;
  /** What each kept day carries, index 0 = day 1. */
  keptDays: number[];
  /** The kept days' platform × stage amounts. */
  keptAllocations: ReturnType<typeof allocationsFromDays>;
  /** The open days' platform × stage amounts — what the editor loads. */
  openAllocations: ReturnType<typeof allocationsFromDays>;
  keptRevenueSar: number;
  openRevenueSar: number | null;
}

export function splitPlanAt(
  base: PlanSeriesSource,
  openFrom: number,
  keep: KeepMode = "planned",
  spent?: SpentCells,
): PlanSplit {
  const series = buildPlanSeries(base);
  // The kept side goes through the composer, so "keep what was spent" shows
  // the figures the save will write.
  const composed = composeEdit({
    base,
    openFrom,
    keep,
    spent,
    open: [],
    openRevenueSar: null,
    weights: null,
  });
  const keptByPlatform: Record<string, number> = {};
  const keptDays = Array.from({ length: openFrom - 1 }, () => 0);
  for (const c of composed.days) {
    keptDays[c.day - 1] = round2((keptDays[c.day - 1] ?? 0) + c.plannedSpend);
    keptByPlatform[c.platform] = round2((keptByPlatform[c.platform] ?? 0) + c.plannedSpend);
  }
  const openAllocations = allocationsFromDays(planCellsOf(base).filter((c) => c.day >= openFrom));
  const revenue = series.revenueDays();
  return {
    kept: round2(composed.days.reduce((s, c) => s + c.plannedSpend, 0)),
    open: round2(openAllocations.reduce((s, a) => s + a.plannedSpend, 0)),
    keptByPlatform,
    keptDays,
    keptAllocations: allocationsFromDays(composed.days),
    openAllocations,
    keptRevenueSar: revenue ? round2(revenue.slice(0, openFrom - 1).reduce((s, v) => s + v, 0)) : 0,
    openRevenueSar: revenue ? round2(sumFrom(revenue, openFrom)) : null,
  };
}

/**
 * Change WHICH days are kept without losing what was typed: each PLATFORM's
 * month amount holds, and its open days take whatever the newly kept days
 * leave. (So keeping "what was spent" hands an underspend to the days left.)
 * Its stages share that in proportion to what each has left: spend that landed
 * in a stage the plan gave nothing comes out of the platform's other stages,
 * never on top of the month. A platform already past its month amount has
 * nothing left to give: 0, never negative.
 */
export function rebaseOpen(
  open: ReadonlyArray<OpenAmount>,
  keptBefore: ReadonlyArray<OpenAmount>,
  keptAfter: ReadonlyArray<OpenAmount>,
): OpenAmount[] {
  const sumOf = (rows: ReadonlyArray<OpenAmount>, p: string, o: string) =>
    rows
      .filter((r) => r.platform === p && r.objective === o)
      .reduce((s, r) => s + r.plannedSpend, 0);
  return ALL_PLATFORMS.flatMap((platform) => {
    const left = BUDGET_OBJECTIVES.map(
      (o) => sumOf(open, platform, o) + sumOf(keptBefore, platform, o) - sumOf(keptAfter, platform, o),
    );
    const total = round2(left.reduce((s, v) => s + v, 0));
    if (total <= 0) return [];
    const amounts = splitByWeights(total, left.map((v) => Math.max(0, v)));
    return BUDGET_OBJECTIVES.flatMap((objective, i) =>
      amounts[i]! > 0 ? [{ platform, objective, plannedSpend: amounts[i]! }] : [],
    );
  });
}

/** Two days this close carry the same money: a split's cents land unevenly. */
const SAME_DAY_USD = 0.2;

/** What a NORMAL open day carries: the amount most days share, else the average. */
function normalDayOf(values: readonly number[]): number {
  const on = values.filter((v) => v > 0);
  if (on.length === 0) return 0;
  let best = { value: 0, count: 0 };
  for (const v of on) {
    const count = on.filter((x) => Math.abs(x - v) <= SAME_DAY_USD).length;
    if (count > best.count) best = { value: v, count };
  }
  return best.count >= 2 && best.count * 3 >= on.length
    ? best.value
    : on.reduce((s, v) => s + v, 0) / values.length;
}

/**
 * The curve a month ALREADY follows, as day weights (1 = a normal day) — how
 * a day-by-day month opens in the curve editor. Days before `openFrom` come
 * back as 0 so the editor divides the open money over the open days only.
 */
export function weightsOfPlan(base: PlanSeriesSource, openFrom = 1): Record<number, number> {
  const totalDays = daysInMonth(monthStartIso(base.month));
  const out: Record<number, number> = {};
  if (base.planMode === "curve") {
    for (let d = 1; d <= totalDays; d++) {
      const w = d < openFrom ? 0 : (base.dayWeights[d] ?? 1);
      if (w !== 1) out[d] = w;
    }
    return out;
  }
  const perDay = buildPlanSeries(base).spendDays();
  const normal = normalDayOf(perDay.slice(openFrom - 1));
  const levelOf = (amount: number) => {
    if (normal <= 0) return 1;
    // "×2" reads as ×2, not ×1.9998: a level within the cents is the round one.
    const round = Math.round((amount / normal) * 100) / 100;
    return Math.abs(amount - round * normal) <= SAME_DAY_USD
      ? round
      : Math.round((amount / normal) * 1e6) / 1e6;
  };
  // Days that differ by a split's cents share ONE level, so they read as a run.
  const seen: Array<{ amount: number; level: number }> = [];
  const sharedLevel = (amount: number) => {
    const held = seen.find((x) => Math.abs(x.amount - amount) <= SAME_DAY_USD);
    if (held) return held.level;
    const level = levelOf(amount);
    seen.push({ amount, level });
    return level;
  };
  for (let d = 1; d <= totalDays; d++) {
    const w = d < openFrom ? 0 : sharedLevel(perDay[d - 1] ?? 0);
    if (w !== 1) out[d] = w;
  }
  return out;
}

/** The first open day for an edit made today: today itself is still open. */
export function openDayFor(month: string, today: string): number | null {
  if (today.slice(0, 7) !== month.slice(0, 7)) return null;
  const day = Number(today.slice(8, 10));
  return day > 1 ? day : null;
}

/** Fold cells onto combos — a day's platform × stage appears once. */
export function mergeCells(cells: ReadonlyArray<PlanDayCell>): PlanDayCell[] {
  const byKey = new Map<string, PlanDayCell>();
  for (const c of cells) {
    const key = `${c.day}|${budgetComboKey(c.platform, c.objective)}`;
    const held = byKey.get(key);
    if (held) held.plannedSpend = round2(held.plannedSpend + c.plannedSpend);
    else byKey.set(key, { ...c });
  }
  return [...byKey.values()];
}
