import { describe, expect, it } from "vitest";
import {
  MONTH_KEY,
  planSchema,
  savePlanSchema,
  storedSnapshotSchema,
  WEIGHT_MAX,
  WEIGHT_MIN,
} from "@/validators/budget";

const base = {
  month: "2026-09",
  allocations: [],
  plannedRevenueSar: null,
};

const withWeight = (weight: number) =>
  planSchema.safeParse({ ...base, dayWeights: [{ day: 27, weight }] });

// One pair of bounds for the wire, the writer and the reader (lib/budget.ts):
// 0 is a day off, there is no grid, and the ceiling is 1000.
describe("planSchema day-weight bounds", () => {
  it("accepts the endpoints and any value between — there is no grid", () => {
    for (const w of [WEIGHT_MIN, 0.25, 1, 2.368421, 3, WEIGHT_MAX]) {
      expect(withWeight(w).success, `expected ${w} to be valid`).toBe(true);
    }
    expect(WEIGHT_MIN).toBe(0);
  });

  it("rejects weights outside the bounds", () => {
    for (const w of [-0.01, -1, WEIGHT_MAX + 0.5, 99_999]) {
      expect(withWeight(w).success, `expected ${w} to be rejected`).toBe(false);
    }
  });

  it("lets days be off, but not the whole month", () => {
    const offThrough = (n: number) =>
      planSchema.safeParse({
        ...base,
        dayWeights: Array.from({ length: n }, (_, i) => ({ day: i + 1, weight: 0 })),
      });
    expect(offThrough(29).success).toBe(true); // September: the 30th is still on
    expect(offThrough(30).success).toBe(false);
    // Day 31 doesn't exist in September, so it can't be the day that is "on".
    expect(offThrough(31).success).toBe(false);
  });

  it("judges \"off\" at the decimals the save stores (audit, 2026-12-06)", () => {
    const lastDayAt = (w: number) =>
      planSchema.safeParse({
        ...base,
        dayWeights: Array.from({ length: 30 }, (_, i) => ({ day: i + 1, weight: i === 29 ? w : 0 })),
      });
    // 0.0000001 is stored as 0.000000: the whole month off.
    expect(lastDayAt(0.0000001).success).toBe(false);
    expect(lastDayAt(0.000001).success).toBe(true);
  });

  it("defaults dayWeights and reserve when omitted", () => {
    const res = planSchema.safeParse(base);
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.dayWeights).toEqual([]);
      expect(res.data.reserveSpendUsd).toBe(0);
    }
  });
});

describe("MONTH_KEY", () => {
  it("accepts real months and rejects impossible ones", () => {
    for (const m of ["2026-01", "2026-09", "2026-12"]) {
      expect(MONTH_KEY.test(m), `${m} should be valid`).toBe(true);
    }
    // `2026-13` used to pass `\d{2}` and produce a nonsense month downstream.
    for (const m of ["2026-00", "2026-13", "2026-99", "2026-1", "26-01", "2026-ab"]) {
      expect(MONTH_KEY.test(m), `${m} should be rejected`).toBe(false);
    }
  });
});

describe("plan modes — the source pins the mode", () => {
  const base = {
    month: "2026-09",
    allocations: [],
    plannedRevenueSar: null,
    reserveSpendUsd: 0,
  };
  const cell = { day: 3, platform: "instagram", objective: "Awareness", plannedSpend: 10 };

  it("an old-shape save (no mode) is a curve plan from the editor — unchanged", () => {
    const r = savePlanSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.mode).toBe("curve");
      expect(r.data.source).toBe("editor");
      expect(r.data.days).toEqual([]);
    }
  });

  it("the upload writes daily plans, and only daily plans", () => {
    expect(
      savePlanSchema.safeParse({ ...base, source: "upload", mode: "daily", days: [cell], targetRoas: 3 })
        .success,
    ).toBe(true);
    expect(savePlanSchema.safeParse({ ...base, source: "upload" }).success).toBe(false);
  });

  it("the editor can't write a daily plan", () => {
    expect(savePlanSchema.safeParse({ ...base, mode: "daily", days: [cell] }).success).toBe(false);
  });

  it("a curve plan can't smuggle day cells or a ROAS", () => {
    expect(planSchema.safeParse({ ...base, days: [cell] }).success).toBe(false);
    expect(planSchema.safeParse({ ...base, targetRoas: 2 }).success).toBe(false);
  });

  it("ROAS must be positive and sane", () => {
    const daily = { ...base, mode: "daily", days: [cell] };
    expect(planSchema.safeParse({ ...daily, targetRoas: 0 }).success).toBe(false);
    expect(planSchema.safeParse({ ...daily, targetRoas: 5000 }).success).toBe(false);
    expect(planSchema.safeParse({ ...daily, targetRoas: null }).success).toBe(true);
  });

  it("a legacy snapshot (no mode) reads back as a curve plan", () => {
    const snap = storedSnapshotSchema.parse({
      allocations: [{ platform: "instagram", objective: "Awareness", plannedSpend: 1 }],
      plannedRevenueSar: null,
      reserveSpendUsd: 0,
      dayWeights: {},
    });
    expect(snap.mode).toBe("curve");
    expect(snap.days).toEqual([]);
    expect(snap.targetRoas).toBeNull();
  });
});

describe("Budget month and range resolution (W3-7: one resolver)", () => {
  it("a real ?month= wins, else the month today falls in", async () => {
    const { resolveBudgetMonth } = await import("@/validators/budget");
    expect(resolveBudgetMonth("2026-09", "2026-10-24")).toBe("2026-09");
    expect(resolveBudgetMonth("2026-13", "2026-10-24")).toBe("2026-10");
    expect(resolveBudgetMonth(undefined, "2026-10-24")).toBe("2026-10");
  });
  it("an explicit valid range wins (clamped); else the month's bounds", async () => {
    const { resolveBudgetRange } = await import("@/validators/budget");
    expect(resolveBudgetRange({ from: "2026-09-03", to: "2026-09-20" }, "2026-10-24")).toEqual({
      from: "2026-09-03",
      to: "2026-09-20",
      explicit: true,
    });
    expect(resolveBudgetRange({ from: "2026-09-30", to: "2026-09-01" }, "2026-10-24")).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
      explicit: false,
    });
    expect(resolveBudgetRange({ month: "2026-02" }, "2026-10-24")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
      explicit: false,
    });
  });
});
