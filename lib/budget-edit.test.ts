import { describe, expect, it } from "vitest";
import { buildPlanSeries, round2, type PlanSeriesSource } from "@/lib/budget";
import {
  composeEdit,
  openDayFor,
  planCellsOf,
  rebaseOpen,
  splitPlanAt,
  weightsOfPlan,
} from "@/lib/budget-edit";

/** September 2026 (30 days): $6,000 TikTok, $3,000 Instagram, SAR 90,000. */
const base: PlanSeriesSource = {
  month: "2026-09",
  planMode: "curve",
  allocations: [
    { platform: "tiktok", objective: "Activation", plannedSpend: 6000 },
    { platform: "instagram", objective: "Awareness", plannedSpend: 3000 },
  ],
  plannedRevenueSar: 90_000,
  dayWeights: {},
  planDays: [],
  targetRoas: null,
  usdToSarRate: 3.75,
};
const sum = (rows: Array<{ plannedSpend: number }>) =>
  round2(rows.reduce((s, r) => s + r.plannedSpend, 0));

describe("composeEdit — keeping past days", () => {
  const edited = composeEdit({
    base,
    openFrom: 11,
    keep: "planned",
    // The remaining 20 days: money moved from TikTok to Snapchat.
    open: [
      { platform: "tiktok", objective: "Activation", plannedSpend: 1000 },
      { platform: "snapchat", objective: "Retargeting", plannedSpend: 5000 },
    ],
    openRevenueSar: 80_000,
    weights: null,
  });

  it("leaves every kept day exactly as planned", () => {
    const before = planCellsOf(base).filter((c) => c.day <= 10);
    const after = edited.days.filter((c) => c.day <= 10);
    expect(sum(after)).toBe(sum(before));
    expect(after.filter((c) => c.platform === "tiktok").every((c) => c.plannedSpend === 200)).toBe(true);
    expect(edited.dayRevenue!.slice(0, 10).every((v) => v === 3000)).toBe(true);
  });

  it("puts exactly the typed money on the open days", () => {
    const open = edited.days.filter((c) => c.day > 10);
    expect(sum(open.filter((c) => c.platform === "tiktok"))).toBe(1000);
    expect(sum(open.filter((c) => c.platform === "snapchat"))).toBe(5000);
    expect(open.some((c) => c.platform === "instagram")).toBe(false);
    expect(edited.plannedRevenueSar).toBe(110_000);
  });

  it("a target that doesn't divide evenly still adds up to itself", () => {
    const odd = composeEdit({
      base: { ...base, plannedRevenueSar: 100_000 },
      openFrom: 24,
      keep: "planned",
      open: [{ platform: "tiktok", objective: "Activation", plannedSpend: 700 }],
      openRevenueSar: splitPlanAt({ ...base, plannedRevenueSar: 100_000 }, 24).openRevenueSar,
      weights: null,
    });
    expect(odd.plannedRevenueSar).toBe(100_000);
  });

  it("reads back through the one plan series", () => {
    const series = buildPlanSeries({
      ...base,
      planMode: "daily",
      planDays: edited.days,
      dayRevenue: edited.dayRevenue,
    });
    expect(series.plannedRevenueSar).toBe(110_000);
    expect(series.revenueToDate(10)).toBe(30_000);
    expect(series.spendToDate(0, 10)).toBeCloseTo(3000, 6);
  });

  it("can keep what was really spent, but only on days a platform uploaded", () => {
    const spent = composeEdit({
      base,
      openFrom: 11,
      keep: "spent",
      spent: {
        cells: [
          { day: 1, platform: "tiktok", objective: "Activation", plannedSpend: 555 },
          { day: 12, platform: "tiktok", objective: "Activation", plannedSpend: 999 },
        ],
        coveredDay: { tiktok: 9 },
      },
      open: [],
      openRevenueSar: null,
      weights: null,
    });
    const tiktok = spent.days.filter((c) => c.platform === "tiktok");
    // Day 1 real, days 2–9 uploaded with nothing spent, day 10 not uploaded yet.
    expect(tiktok.map((c) => [c.day, c.plannedSpend])).toEqual([[1, 555], [10, 200]]);
    // Instagram never uploaded: its plan stands.
    expect(sum(spent.days.filter((c) => c.platform === "instagram"))).toBe(1000);
  });

  it("follows a redrawn curve over the open days only", () => {
    const drawn = composeEdit({
      base,
      openFrom: 29,
      keep: "planned",
      open: [{ platform: "tiktok", objective: "Activation", plannedSpend: 400 }],
      openRevenueSar: null,
      weights: { 30: 3 },
    });
    expect(drawn.days.filter((c) => c.day >= 29).map((c) => c.plannedSpend)).toEqual([100, 300]);
  });
});

describe("a day-by-day month is editable", () => {
  const sheet: PlanSeriesSource = {
    ...base,
    planMode: "daily",
    allocations: [],
    plannedRevenueSar: null,
    targetRoas: 2,
    planDays: [
      { day: 1, platform: "tiktok", objective: "Activation", plannedSpend: 100 },
      { day: 2, platform: "tiktok", objective: "Activation", plannedSpend: 300 },
      { day: 2, platform: "instagram", objective: "Awareness", plannedSpend: 50 },
    ],
  };

  it("keeps each line's own days when only the money changed", () => {
    const { days } = composeEdit({
      base: sheet,
      openFrom: 1,
      keep: "planned",
      open: [
        { platform: "tiktok", objective: "Activation", plannedSpend: 800 },
        { platform: "instagram", objective: "Awareness", plannedSpend: 80 },
      ],
      openRevenueSar: 10_000,
      weights: null,
    });
    expect(days).toEqual([
      { day: 1, platform: "tiktok", objective: "Activation", plannedSpend: 200 },
      { day: 2, platform: "tiktok", objective: "Activation", plannedSpend: 600 },
      { day: 2, platform: "instagram", objective: "Awareness", plannedSpend: 80 },
    ]);
  });

  it("opens in the curve editor with the shape it has", () => {
    const w = weightsOfPlan(sheet);
    expect(w[1]! / w[2]!).toBeCloseTo(100 / 350, 3);
    expect(w[3]).toBe(0);
  });
});

it("a month kept by day reopens with its normal day at 1 and its sale at ×2", () => {
  const kept = composeEdit({
    base,
    openFrom: 11,
    keep: "planned",
    open: [
      { platform: "tiktok", objective: "Activation", plannedSpend: 5000 },
      { platform: "instagram", objective: "Awareness", plannedSpend: 1777 },
    ],
    openRevenueSar: null,
    weights: { 20: 2, 21: 2 },
  });
  const daily = { ...base, planMode: "daily" as const, planDays: kept.days, dayWeights: {} };
  const w = weightsOfPlan(daily, 15);
  expect(w[14]).toBe(0);
  expect(Object.entries(w).filter(([d]) => Number(d) >= 15)).toEqual([["20", 2], ["21", 2]]);
});

it("days a split left cents apart share one level", () => {
  const cell = (day: number, plannedSpend: number) => ({ day, platform: "tiktok", objective: "Activation", plannedSpend });
  const planDays = [
    ...Array.from({ length: 20 }, (_, i) => cell(i + 1, 100)),
    cell(21, 353.24),
    cell(22, 353.23),
    cell(23, 353.21),
  ];
  const w = weightsOfPlan({ ...base, planMode: "daily", planDays });
  expect(new Set([w[21], w[22], w[23]]).size).toBe(1);
});

describe("splitPlanAt / openDayFor", () => {
  it("splits a month's money and target at the day", () => {
    const split = splitPlanAt(base, 11);
    expect([split.kept, split.open]).toEqual([3000, 6000]);
    expect([split.keptRevenueSar, split.openRevenueSar]).toEqual([30_000, 60_000]);
    expect(split.keptByPlatform).toEqual({ tiktok: 2000, instagram: 1000 });
  });
  it("changing which days are kept holds the month's amounts", () => {
    const line = (platform: string, plannedSpend: number) => ({ platform, objective: "Activation", plannedSpend });
    // 6,000 month: 2,000 planned on the kept days, but only 1,500 spent.
    expect(rebaseOpen([line("tiktok", 4000)], [line("tiktok", 2000)], [line("tiktok", 1500)])).toEqual([
      line("tiktok", 4500),
    ]);
    expect(rebaseOpen([line("tiktok", 100)], [], [line("tiktok", 900)])).toEqual([]);
  });
  it("spend in a stage the plan gave nothing comes out of the platform's other stages, not on top", () => {
    const line = (objective: string, plannedSpend: number) => ({ platform: "tiktok", objective, plannedSpend });
    const open = [line("Awareness", 1000), line("Activation", 3000)];
    const planned = [line("Awareness", 500), line("Activation", 1500)];
    const spent = [line("Other", 2600)];
    const after = rebaseOpen(open, planned, spent);
    expect(sum([...after, ...spent])).toBe(sum([...open, ...planned]));
    expect(after).toEqual([line("Awareness", 850), line("Activation", 2550)]);
  });
  it("offers keeping days only inside the running month, from its second day", () => {
    expect(openDayFor("2026-09", "2026-09-14")).toBe(14);
    expect(openDayFor("2026-09", "2026-09-01")).toBeNull();
    expect(openDayFor("2026-10", "2026-09-14")).toBeNull();
  });
});
