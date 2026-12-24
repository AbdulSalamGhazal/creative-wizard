import { describe, expect, it } from "vitest";
import { isTyped, shareFractions, totalsTo100, wholePercents } from "./ad-shares";

const rev = (m: Record<string, number>) => (id: string) => m[id] ?? 0;

describe("how one advertised product's spend is shared (2026-12-24)", () => {
  it("by revenue: each product's part of their net revenue", () => {
    expect(shareFractions([{ id: "a", pct: null }, { id: "b", pct: null }], rev({ a: 300, b: 100 }))).toEqual([0.75, 0.25]);
  });

  it("equal parts when none sold, and a negative revenue counts as none", () => {
    expect(shareFractions([{ id: "a", pct: null }, { id: "b", pct: null }], rev({}))).toEqual([0.5, 0.5]);
    expect(shareFractions([{ id: "a", pct: null }, { id: "b", pct: null }], rev({ a: 100, b: -40 }))).toEqual([1, 0]);
  });

  it("typed percentages win over revenue, a 0% included", () => {
    expect(shareFractions([{ id: "a", pct: 80 }, { id: "b", pct: 20 }], rev({ a: 1, b: 999 }))).toEqual([0.8, 0.2]);
    expect(shareFractions([{ id: "a", pct: 100 }, { id: "b", pct: 0 }], rev({ b: 5 }))).toEqual([1, 0]);
  });

  it("a list only half typed is not typed", () => {
    expect(isTyped([{ id: "a", pct: 80 }, { id: "b", pct: null }])).toBe(false);
    expect(isTyped([])).toBe(false);
  });

  it("percentages must total 100 at two decimals", () => {
    expect(totalsTo100([33.33, 33.33, 33.34])).toBe(true);
    expect(totalsTo100([33.33, 33.33, 33.33])).toBe(false);
  });

  it("whole percentages still add to 100", () => {
    expect(wholePercents([1 / 3, 1 / 3, 1 / 3])).toEqual([34, 33, 33]);
    expect(wholePercents([0.806, 0.194])).toEqual([81, 19]);
    expect(wholePercents([])).toEqual([]);
  });
});
