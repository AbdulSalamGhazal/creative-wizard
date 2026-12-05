import { describe, expect, it } from "vitest";
import { monthDayIncrements } from "@/lib/budget";
import {
  CURVE_PATTERNS,
  dayRange,
  patternIsOn,
  setDays,
  snapWeight,
  specialRuns,
  togglePattern,
  weightForAmount,
} from "@/lib/budget-curve";

const DEC = "2026-12"; // 31 days, Dec 1 is a Tuesday
const paydays = CURVE_PATTERNS.find((p) => p.key === "paydays")!;
const weekends = CURVE_PATTERNS.find((p) => p.key === "weekends")!;

describe("snapWeight / setDays", () => {
  it("snaps to the 0.5 grid within the stored bounds", () => {
    expect(snapWeight(2.3)).toBe(2.5);
    expect(snapWeight(0.1)).toBe(0.5);
    expect(snapWeight(40)).toBe(10);
    expect(snapWeight(Number.NaN)).toBe(1);
  });
  it("weight 1 removes the override", () => {
    expect(setDays({ 3: 2, 4: 2 }, [3], 1)).toEqual({ 4: 2 });
  });
});

describe("patterns", () => {
  it("weekends are Fri–Sat", () => {
    // Dec 2026: Fri 4, Sat 5, …, Fri 25, Sat 26
    expect(weekends.days(DEC, 31)).toEqual([4, 5, 11, 12, 18, 19, 25, 26]);
  });
  it("toggles on, reads as on, toggles off", () => {
    const on = togglePattern(paydays, {}, DEC, 31);
    expect(on).toEqual({ 10: 3, 25: 3 });
    expect(patternIsOn(paydays, on, DEC, 31)).toBe(true);
    expect(togglePattern(paydays, on, DEC, 31)).toEqual({});
  });
  it("turning a pattern off keeps days the user changed since", () => {
    const w = { ...togglePattern(weekends, {}, DEC, 31), 4: 2 };
    expect(patternIsOn(weekends, w, DEC, 31)).toBe(false);
    // Off-state click turns it ON (overwrites), a second click clears all.
    const on = togglePattern(weekends, w, DEC, 31);
    expect(on[4]).toBe(0.5);
    const partial = { ...on, 4: 2 };
    expect(patternIsOn(weekends, partial, DEC, 31)).toBe(false);
  });
  it("off after on leaves a later edit alone", () => {
    const on = togglePattern(paydays, {}, DEC, 31);
    const off = togglePattern(paydays, on, DEC, 31);
    expect(off).toEqual({});
    const shortMonth = paydays.days("2026-02", 28);
    expect(shortMonth).toEqual([10, 25]);
  });
});

describe("overlapping patterns (Dec 25 is a payday AND a Friday)", () => {
  it("weekends on top of paydays leaves the payday alone; both read as on", () => {
    let w = togglePattern(paydays, {}, DEC, 31);
    w = togglePattern(weekends, w, DEC, 31);
    expect(w[25]).toBe(3);
    expect(w[26]).toBe(0.5);
    expect(patternIsOn(paydays, w, DEC, 31)).toBe(true);
    expect(patternIsOn(weekends, w, DEC, 31)).toBe(true);
  });
  it("paydays on top of weekends takes the 25th; both read as on", () => {
    let w = togglePattern(weekends, {}, DEC, 31);
    w = togglePattern(paydays, w, DEC, 31);
    expect(w[25]).toBe(3);
    expect(patternIsOn(paydays, w, DEC, 31)).toBe(true);
    expect(patternIsOn(weekends, w, DEC, 31)).toBe(true);
  });
  it("paydays off hands the 25th back to the weekend, the 10th to normal", () => {
    let w = togglePattern(weekends, togglePattern(paydays, {}, DEC, 31), DEC, 31);
    w = togglePattern(paydays, w, DEC, 31);
    expect(w[25]).toBe(0.5);
    expect(w[10]).toBeUndefined();
    expect(patternIsOn(weekends, w, DEC, 31)).toBe(true);
  });
  it("weekends off keeps the payday", () => {
    let w = togglePattern(weekends, togglePattern(paydays, {}, DEC, 31), DEC, 31);
    w = togglePattern(weekends, w, DEC, 31);
    expect(w).toEqual({ 10: 3, 25: 3 });
  });
});

describe("dayRange", () => {
  it("orders and clamps", () => {
    expect(dayRange(20, 18, 31)).toEqual([18, 19, 20]);
    expect(dayRange(29, 40, 30)).toEqual([29, 30]);
  });
});

describe("specialRuns", () => {
  it("groups consecutive equal weights, skips normal days", () => {
    expect(specialRuns({ 10: 3, 12: 2, 13: 2, 14: 2, 16: 2, 17: 0.5 }, 31)).toEqual([
      { from: 10, to: 10, weight: 3 },
      { from: 12, to: 14, weight: 2 },
      { from: 16, to: 16, weight: 2 },
      { from: 17, to: 17, weight: 0.5 },
    ]);
    expect(specialRuns({}, 31)).toEqual([]);
  });
});

describe("weightForAmount", () => {
  it("finds the weight that plans the typed amount, to the grid", () => {
    // $31,000 over 31 days = $1,000 a day; ask day 10 for ≈ $2,800.
    const w = weightForAmount({}, [10], 31, 31_000, 2_800);
    expect(w).toBe(3);
    const perDay = monthDayIncrements(DEC, { 10: w }, 31_000);
    expect(perDay[9]).toBeCloseTo(2_818.18, 1);
  });
  it("solves a run so each of its days gets the amount", () => {
    const w = weightForAmount({}, [12, 13, 14], 31, 31_000, 1_800);
    expect(w).toBe(2);
  });
  it("respects the other days' existing weights", () => {
    const w = weightForAmount({ 1: 3 }, [10], 31, 32_000, 1_000);
    expect(w).toBe(1);
  });
  it("clamps an impossible amount to the bounds", () => {
    expect(weightForAmount({}, [10], 31, 31_000, 40_000)).toBe(10);
    expect(weightForAmount({}, [10], 31, 31_000, 1)).toBe(0.5);
    expect(weightForAmount({}, [10], 31, 0, 500)).toBe(0.5);
  });
  it("keeps every result a valid stored weight", () => {
    for (const amt of [10, 333, 999, 1500, 5000]) {
      const w = weightForAmount({}, [5], 31, 31_000, amt);
      expect(w * 2).toBe(Math.round(w * 2));
      expect(w).toBeGreaterThanOrEqual(0.5);
      expect(w).toBeLessThanOrEqual(10);
    }
  });
  it("patterns and runs stay in sync", () => {
    const w = setDays(togglePattern(paydays, {}, DEC, 31), dayRange(12, 14, 31), 2);
    expect(specialRuns(w, 31).map((r) => `${r.from}-${r.to}×${r.weight}`)).toEqual([
      "10-10×3",
      "12-14×2",
      "25-25×3",
    ]);
  });
});
