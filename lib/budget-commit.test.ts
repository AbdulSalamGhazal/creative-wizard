import { describe, expect, it } from "vitest";
import { buildPlanSeries, type PlanSeriesSource } from "@/lib/budget";
import { budgetDaysOf, commitSpans, commitToMonth, sameTotals, splitOverSpans, totalsOver, type CommitBase, type CommitPlan } from "./budget-commit";

const JAN = "2027-01";
const src = (over: Partial<PlanSeriesSource> = {}): PlanSeriesSource => ({
  month: JAN,
  planMode: "curve",
  allocations: [
    { platform: "tiktok", objective: "Activation", plannedSpend: 18_600 },
    { platform: "snapchat", objective: "Awareness", plannedSpend: 6_200 },
  ],
  plannedRevenueSar: 620_000,
  dayWeights: {},
  planDays: [],
  targetRoas: null,
  dayRevenue: null,
  unplannedDays: [],
  usdToSarRate: 3.75,
  ...over,
});
const base = (over: Partial<PlanSeriesSource> = {}, reserveSpendUsd = 0): CommitBase => ({ source: src(over), reserveSpendUsd });
/** What Budget would hold after the write. */
const after = (p: CommitPlan): CommitBase => ({
  reserveSpendUsd: p.reserveSpendUsd,
  source: src({ planMode: p.mode, allocations: p.allocations, plannedRevenueSar: p.plannedRevenueSar, dayWeights: p.dayWeights, planDays: p.days, dayRevenue: p.dayRevenue, unplannedDays: p.unplannedDays }),
});
const span = (fromDay: number, toDay: number) => ({ month: JAN, fromDay, toDay, totalDays: 31 });
const iso = (d: number) => `${JAN}-${String(d).padStart(2, "0")}`;
const over = (p: CommitPlan, from: number, to: number) => totalsOver(budgetDaysOf(after(p)), iso(from), iso(to));

describe("the plan's dates over months", () => {
  it("split by days, and add up to the plan to the cent", () => {
    const spans = commitSpans("2026-12-12", "2027-01-12");
    expect(spans).toEqual([
      { month: "2026-12", fromDay: 12, toDay: 31, totalDays: 31 },
      { month: "2027-01", fromDay: 1, toDay: 12, totalDays: 31 },
    ]);
    const parts = splitOverSpans(1_000_000.01, spans);
    expect(parts[0]! + parts[1]!).toBeCloseTo(1_000_000.01, 6);
    expect(parts[1]!).toBeCloseTo((1_000_000.01 * 12) / 32, 1);
  });
});

describe("committing part of a month", () => {
  it("keeps the other days as they were, money and target", () => {
    const p = commitToMonth({ base: base(), span: span(1, 12), spendUsd: 24_000, revenueSar: 480_000, rest: "keep", fallback: null });
    expect(over(p, 1, 12)).toEqual({ spendUsd: 24_000, revenueSar: 480_000 });
    expect(over(p, 13, 31).spendUsd).toBeCloseTo((24_800 * 19) / 31, 1);
    expect(over(p, 13, 31).revenueSar).toBeCloseTo((620_000 * 19) / 31, 1);
    expect(p.unplannedDays).toEqual([]);
  });
  it("or leaves them not planned", () => {
    const p = commitToMonth({ base: base(), span: span(1, 12), spendUsd: 24_000, revenueSar: 480_000, rest: "empty", fallback: null });
    expect(p.mode).toBe("curve");
    expect(over(p, 1, 31)).toEqual({ spendUsd: 24_000, revenueSar: 480_000 });
    expect(over(p, 13, 31)).toEqual({ spendUsd: 0, revenueSar: 0 });
    expect(p.unplannedDays).toHaveLength(19);
  });
  it("the split between platforms stays, whichever way", () => {
    for (const rest of ["keep", "empty"] as const) {
      const p = commitToMonth({ base: base(), span: span(1, 12), spendUsd: 24_000, revenueSar: 0, rest, fallback: null });
      const total = p.allocations.reduce((s, a) => s + a.plannedSpend, 0);
      expect(p.allocations.find((a) => a.platform === "tiktok")!.plannedSpend / total).toBeCloseTo(0.75, 5);
    }
  });
  it("the reserve keeps its share of the total, inside the plan's money", () => {
    const b = base({}, 6_200); // 20% of 31,000
    const p = commitToMonth({ base: b, span: span(1, 12), spendUsd: 24_000, revenueSar: 1, rest: "keep", fallback: null });
    expect(over(p, 1, 12).spendUsd).toBeCloseTo(24_000, 0);
    const total = p.allocations.reduce((s, a) => s + a.plannedSpend, 0) + p.reserveSpendUsd;
    expect(p.reserveSpendUsd / total).toBeCloseTo(0.2, 5);
  });
  it("days that were not planned get an average day, not nothing", () => {
    const daily = src({
      planMode: "daily",
      planDays: [1, 2, 3, 4, 5].map((day) => ({ day, platform: "tiktok", objective: "Activation", plannedSpend: 100 })),
      allocations: [{ platform: "tiktok", objective: "Activation", plannedSpend: 500 }],
      plannedRevenueSar: null,
      unplannedDays: Array.from({ length: 26 }, (_, i) => i + 6),
    });
    const p = commitToMonth({ base: { source: daily, reserveSpendUsd: 0 }, span: span(1, 10), spendUsd: 2_000, revenueSar: 0, rest: "keep", fallback: null });
    const days = buildPlanSeries(after(p).source).spendDays();
    expect(days.slice(0, 10).every((v) => Math.abs(v - 200) < 0.02)).toBe(true);
    expect(p.unplannedDays).toEqual(Array.from({ length: 21 }, (_, i) => i + 11));
  });
});

describe("committing a whole month", () => {
  it("scales the totals and keeps the shape of the days", () => {
    const p = commitToMonth({ base: base({ dayWeights: { 10: 3, 11: 0 } }, 1_000), span: span(1, 31), spendUsd: 50_000, revenueSar: 900_000, rest: "keep", fallback: null });
    expect(p).toMatchObject({ mode: "curve", dayWeights: { 10: 3, 11: 0 }, unplannedDays: [], plannedRevenueSar: 900_000 });
    expect(over(p, 1, 31).spendUsd).toBeCloseTo(50_000, 1);
  });
  it("a month with no plan takes the split it is given, or waits in the reserve", () => {
    const empty = base({ allocations: [], plannedRevenueSar: null });
    const given = commitToMonth({ base: empty, span: span(1, 12), spendUsd: 1_000, revenueSar: 10_000, rest: "keep", fallback: { lines: src().allocations, reserveShare: 0.1 } });
    expect(given.reserveSpendUsd).toBe(100);
    expect(given.allocations.map((a) => a.plannedSpend)).toEqual([675, 225]);
    expect(given.unplannedDays).toHaveLength(19);
    const none = commitToMonth({ base: empty, span: span(1, 12), spendUsd: 1_000, revenueSar: 10_000, rest: "keep", fallback: null });
    expect(none).toMatchObject({ allocations: [], reserveSpendUsd: 1_000 });
    expect(over(none, 1, 12)).toEqual({ spendUsd: 1_000, revenueSar: 10_000 });
  });
});

it("cents don't break a match; a changed target does", () => {
  expect(sameTotals({ spendUsd: 32_735, revenueSar: 812_643 }, { spendUsd: 32_734.6, revenueSar: 812_643.4 })).toBe(true);
  expect(sameTotals({ spendUsd: 32_735, revenueSar: 812_643 }, { spendUsd: 33_000, revenueSar: 812_643 })).toBe(false);
});
