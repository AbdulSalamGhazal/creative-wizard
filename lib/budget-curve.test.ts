import { describe, expect, it } from "vitest";
import { WEIGHT_DECIMALS, WEIGHT_MAX, monthDayIncrements } from "@/lib/budget";
import {
  CURVE_SELECTS,
  cleanDays,
  cleanWeight,
  curveRuns,
  dayRange,
  isContiguous,
  selectionShape,
  setAmount,
  setAmountRamp,
  setLevel,
  setRamp,
  setShare,
  type CurveEdit,
  type DayWeights,
} from "@/lib/budget-curve";

const DEC = "2026-12"; // 31 days, Dec 1 is a Tuesday
const POT = 31_000; // $1,000 a normal day when every day is equal

/** Unwrap an edit the test expects to succeed. */
function ok(edit: CurveEdit): DayWeights {
  if (!edit.ok) throw new Error(`edit refused: ${edit.error}`);
  return edit.weights;
}
const errorOf = (edit: CurveEdit) => (edit.ok ? null : edit.error);
const money = (weights: DayWeights, pot = POT) => monthDayIncrements(DEC, weights, pot);
/** What the database hands back: every weight at the stored precision. */
const stored = (weights: DayWeights): DayWeights =>
  Object.fromEntries(
    Object.entries(weights).map(([d, w]) => [Number(d), Number(w.toFixed(WEIGHT_DECIMALS))]),
  );
const select = (key: string) => CURVE_SELECTS.find((s) => s.key === key)!.days(DEC, 31);

describe("cleanWeight", () => {
  it("keeps any value in bounds — there is no grid", () => {
    expect(cleanWeight(2.3)).toBe(2.3);
    expect(cleanWeight(0)).toBe(0);
    expect(cleanWeight(0.07)).toBe(0.07);
  });
  it("clamps to the bounds and rounds to the stored precision", () => {
    expect(cleanWeight(-1)).toBe(0);
    expect(cleanWeight(5000)).toBe(WEIGHT_MAX);
    expect(cleanWeight(1.23456789)).toBe(1.234568);
    expect(cleanWeight(Number.NaN)).toBe(1);
  });
});

describe("setLevel", () => {
  it("sets days to a level; level 1 removes the override", () => {
    expect(ok(setLevel({}, [3, 4], 2.4, 31))).toEqual({ 3: 2.4, 4: 2.4 });
    expect(ok(setLevel({ 3: 2, 4: 2 }, [3], 1, 31))).toEqual({ 4: 2 });
  });
  it("turns a day off", () => {
    const w = ok(setLevel({}, [5], 0, 31));
    expect(w).toEqual({ 5: 0 });
    expect(money(w)[4]).toBe(0);
    expect(money(w)[5]).toBeCloseTo(POT / 30, 6);
  });
  it("stores nothing when every day lands on one level", () => {
    expect(ok(setLevel({}, dayRange(1, 31, 31), 2, 31))).toEqual({});
    expect(ok(setLevel({ 1: 3 }, dayRange(2, 31, 31), 3, 31))).toEqual({});
  });
  it("refuses a month with every day off", () => {
    expect(errorOf(setLevel({}, dayRange(1, 31, 31), 0, 31))).toBe("all_off");
    expect(errorOf(setLevel(ok(setLevel({}, dayRange(2, 31, 31), 0, 31)), [1], 0, 31))).toBe(
      "all_off",
    );
  });
  it("refuses a level above the ceiling instead of clamping it silently", () => {
    expect(errorOf(setLevel({}, [5], WEIGHT_MAX + 1, 31))).toBe("too_much");
    expect(ok(setLevel({}, [5], WEIGHT_MAX, 31))).toEqual({ 5: WEIGHT_MAX });
  });
});

describe("setAmount", () => {
  it("plans exactly the amount typed — no snapping", () => {
    const w = ok(setAmount({}, [10], 31, POT, 2_800));
    const days = money(stored(w));
    expect(days[9]).toBeCloseTo(2_800, 2);
    expect(days[0]).toBeCloseTo((POT - 2_800) / 30, 2);
    expect(days.reduce((s, v) => s + v, 0)).toBeCloseTo(POT, 6);
  });
  it("gives each day of a run the amount", () => {
    const days = money(stored(ok(setAmount({}, [12, 13, 14], 31, POT, 1_850))));
    for (const i of [11, 12, 13]) expect(days[i]).toBeCloseTo(1_850, 2);
  });
  it("keeps the other days' proportions", () => {
    const before = { 1: 3, 2: 0.5 };
    const days = money(stored(ok(setAmount(before, [10], 31, POT, 4_000))));
    expect(days[9]).toBeCloseTo(4_000, 2);
    expect(days[0]! / days[1]!).toBeCloseTo(6, 4);
    expect(days[0]! / days[2]!).toBeCloseTo(3, 4);
  });
  it("lets one day carry most of the month", () => {
    const days = money(stored(ok(setAmount({}, [27], 31, POT, 25_000))));
    expect(days[26]).toBeCloseTo(25_000, 1);
  });
  it("reads an amount of 0 as a day off", () => {
    expect(ok(setAmount({}, [5], 31, POT, 0))).toEqual({ 5: 0 });
  });
  it("refuses an amount the plan cannot hold", () => {
    expect(errorOf(setAmount({}, [10], 31, POT, POT))).toBe("over_plan");
    expect(errorOf(setAmount({}, [10, 11], 31, POT, 16_000))).toBe("over_plan");
    expect(errorOf(setAmount({}, [10], 31, 0, 500))).toBe("over_plan");
  });
  it("refuses when no other day can absorb the difference", () => {
    const onlyTwoOn = ok(setLevel({}, dayRange(3, 31, 31), 0, 31));
    expect(errorOf(setAmount(onlyTwoOn, [1, 2], 31, POT, 9_000))).toBe("needs_other_days");
    expect(errorOf(setAmount({}, dayRange(1, 31, 31), 31, POT, 900))).toBe("needs_other_days");
  });
  it("refuses an amount that needs more than the ceiling", () => {
    // 30 days sharing $1 means the 31st would be ~930,000× a normal day.
    expect(errorOf(setAmount({}, [10], 31, POT, POT - 1))).toBe("too_much");
  });
});

describe("setShare", () => {
  it("gives the selection its share of the month, split evenly", () => {
    const last7 = select("last7");
    const days = money(stored(ok(setShare({}, last7, 31, 40))));
    const sum = last7.reduce((s, d) => s + days[d - 1]!, 0);
    expect(sum).toBeCloseTo(POT * 0.4, 1);
    expect(days[30]).toBeCloseTo(days[24]!, 6);
  });
  it("works before a total exists (shares need no money)", () => {
    const w = ok(setShare({}, [10], 31, 10));
    expect(money(w, 100)[9]).toBeCloseTo(10, 4);
  });
  it("refuses 100% and more", () => {
    expect(errorOf(setShare({}, [10], 31, 100))).toBe("over_plan");
  });
});

describe("ramps", () => {
  it("climbs in equal steps between two levels", () => {
    const w = ok(setRamp({}, dayRange(10, 14, 31), 1, 2, 31));
    expect(w).toEqual({ 11: 1.25, 12: 1.5, 13: 1.75, 14: 2 });
  });
  it("climbs in equal AMOUNTS between two per-day figures", () => {
    const span = dayRange(20, 31, 31);
    const days = money(stored(ok(setAmountRamp({}, span, 31, POT, 800, 2_400))));
    expect(days[19]).toBeCloseTo(800, 2);
    expect(days[30]).toBeCloseTo(2_400, 2);
    const step = days[20]! - days[19]!;
    for (let i = 20; i < 31; i++) expect(days[i]! - days[i - 1]!).toBeCloseTo(step, 2);
  });
  it("reopens as ONE ramp row after a round trip through storage", () => {
    const span = dayRange(20, 31, 31);
    const w = stored(ok(setAmountRamp({}, span, 31, POT, 800, 2_400)));
    const runs = curveRuns(w, 31);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "ramp", from: 20, to: 31 });
    expect(selectionShape(w, span).kind).toBe("ramp");
  });
  it("a ramp down to a day off is still a ramp", () => {
    const w = ok(setRamp({}, dayRange(1, 5, 31), 2, 0, 31));
    expect(curveRuns(w, 31)).toEqual([
      { kind: "ramp", from: 1, to: 5, startWeight: 2, endWeight: 0 },
    ]);
  });
});

describe("curveRuns", () => {
  it("is empty for a level month", () => {
    expect(curveRuns({}, 31)).toEqual([]);
  });
  it("groups consecutive equal days and keeps singles apart", () => {
    const w = { 12: 2, 13: 2, 14: 2, 16: 2, 17: 0.5 };
    expect(curveRuns(w, 31)).toEqual([
      { kind: "flat", from: 12, to: 14, weight: 2 },
      { kind: "flat", from: 16, to: 16, weight: 2 },
      { kind: "flat", from: 17, to: 17, weight: 0.5 },
    ]);
  });
  it("lists a day off", () => {
    expect(curveRuns({ 4: 0, 5: 0 }, 31)).toEqual([{ kind: "flat", from: 4, to: 5, weight: 0 }]);
  });
  it("reads a ramp that starts on a normal day, then the level it reaches", () => {
    const ramp = ok(setRamp({}, dayRange(10, 14, 31), 1, 2, 31));
    const w = ok(setLevel(ramp, dayRange(15, 20, 31), 2, 31));
    expect(curveRuns(w, 31)).toEqual([
      { kind: "ramp", from: 10, to: 14, startWeight: 1, endWeight: 2 },
      { kind: "flat", from: 15, to: 20, weight: 2 },
    ]);
  });
  it("a level run hands its last day to the ramp that starts there", () => {
    const w = { 1: 2, 2: 2, 3: 2, 4: 1.75, 5: 1.5, 6: 1.25 };
    expect(curveRuns(w, 31)).toEqual([
      { kind: "flat", from: 1, to: 2, weight: 2 },
      { kind: "ramp", from: 3, to: 7, startWeight: 2, endWeight: 1 },
    ]);
  });
  it("does not read neighbouring special days as a ramp nobody drew", () => {
    // ×3, ×2, then a normal day is an equal step — but only two days differ.
    expect(curveRuns({ 10: 3, 11: 2 }, 31)).toEqual([
      { kind: "flat", from: 10, to: 10, weight: 3 },
      { kind: "flat", from: 11, to: 11, weight: 2 },
    ]);
    expect(curveRuns({ 10: 0.5, 12: 1.5 }, 31)).toEqual([
      { kind: "flat", from: 10, to: 10, weight: 0.5 },
      { kind: "flat", from: 12, to: 12, weight: 1.5 },
    ]);
  });
  it("every non-normal day is in exactly one row", () => {
    const w: DayWeights = { 2: 0, 3: 0.4, 4: 0.8, 5: 1.2, 9: 3, 10: 3, 25: 7.25, 31: 0 };
    const covered = new Set<number>();
    for (const run of curveRuns(w, 31)) {
      for (const d of dayRange(run.from, run.to, 31)) {
        expect(covered.has(d)).toBe(false);
        covered.add(d);
      }
    }
    for (const d of Object.keys(w).map(Number)) expect(covered.has(d)).toBe(true);
  });
});

describe("selectionShape", () => {
  it("names what the selected days hold", () => {
    const w = { 5: 2, 6: 2, 10: 0.5 };
    expect(selectionShape(w, [5, 6])).toEqual({ kind: "flat", weight: 2 });
    expect(selectionShape(w, [1, 2])).toEqual({ kind: "flat", weight: 1 });
    expect(selectionShape(w, [5, 10])).toEqual({ kind: "mixed" });
    expect(selectionShape(w, [])).toEqual({ kind: "mixed" });
  });
  it("only a contiguous selection is a ramp", () => {
    const w = { 2: 1.5, 3: 2 };
    expect(selectionShape(w, [1, 2, 3])).toEqual({ kind: "ramp", startWeight: 1, endWeight: 2 });
    expect(selectionShape({ 3: 1.5, 5: 2 }, [1, 3, 5])).toEqual({ kind: "mixed" });
  });
});

describe("day helpers and quick selections", () => {
  it("orders, clamps and de-duplicates days", () => {
    expect(dayRange(20, 12, 31)).toEqual([12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(dayRange(29, 40, 30)).toEqual([29, 30]);
    expect(cleanDays([5, 3, 5, 0, 40, 2.5], 31)).toEqual([3, 5]);
    expect(isContiguous([3, 4, 5])).toBe(true);
    expect(isContiguous([3, 5])).toBe(false);
    expect(isContiguous([])).toBe(false);
  });
  it("selects the Saudi weekend, Fridays, paydays and the last week", () => {
    expect(select("weekends")).toEqual([4, 5, 11, 12, 18, 19, 25, 26]);
    expect(select("fridays")).toEqual([4, 11, 18, 25]);
    expect(select("paydays")).toEqual([10, 25]);
    expect(select("last7")).toEqual([25, 26, 27, 28, 29, 30, 31]);
  });
  it("a selection sets nothing until a value is typed", () => {
    const w = ok(setLevel({}, select("weekends"), 0.6, 31));
    expect(curveRuns(w, 31).map((r) => `${r.from}-${r.to}`)).toEqual([
      "4-5",
      "11-12",
      "18-19",
      "25-26",
    ]);
  });
});
