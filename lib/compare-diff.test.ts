import { describe, expect, it } from "vitest";
import { BETTER_DIRECTION, betterSide, formatChange, isDirected, relativeChange } from "@/lib/compare-diff";

describe("relativeChange", () => {
  it("is B against A, as a fraction of A", () => {
    expect(relativeChange(100, 125)).toBeCloseTo(0.25);
    expect(relativeChange(2, 1)).toBeCloseTo(-0.5);
  });
  it("has no percentage from nothing or with a value missing", () => {
    expect(relativeChange(0, 5)).toBeNull();
    expect(relativeChange(null, 5)).toBeNull();
    expect(relativeChange(5, null)).toBeNull();
  });
});

describe("betterSide", () => {
  it("higher wins for a rate, lower for a cost", () => {
    expect(betterSide([0.01, 0.03, 0.02], "higher")).toBe(1);
    expect(betterSide([12, 9, 15], "lower")).toBe(1);
  });
  it("marks nothing on a tie or with fewer than two values", () => {
    expect(betterSide([2, 2], "higher")).toBeNull();
    expect(betterSide([2, null], "higher")).toBeNull();
    expect(betterSide([null, 3, 1], "lower")).toBe(2);
  });
});

describe("which metrics are judged", () => {
  it("rates and costs only — no volume gets a mark", () => {
    for (const k of ["ctr", "cvr", "roas", "hookRate", "voc", "holdRate", "completeRate", "aov"]) {
      expect(BETTER_DIRECTION[k as keyof typeof BETTER_DIRECTION]).toBe("higher");
    }
    for (const k of ["cpa", "cpm", "cpc"]) {
      expect(BETTER_DIRECTION[k as keyof typeof BETTER_DIRECTION]).toBe("lower");
    }
    for (const k of ["spend", "impressions", "clicks", "conversions", "conversionValue", "landingPageViews"]) {
      expect(isDirected(k)).toBe(false);
    }
  });
});

describe("formatChange", () => {
  it("says the direction with its sign", () => {
    expect(formatChange(0.25)).toBe("+25.0%");
    expect(formatChange(-0.083)).toBe("−8.3%");
    expect(formatChange(1.5)).toBe("+150%");
    expect(formatChange(0)).toBe("0.0%");
    expect(formatChange(null)).toBe("—");
  });
});
