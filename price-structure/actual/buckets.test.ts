import { describe, expect, it } from "vitest";
import { bracketOf, bucketLabel, bucketOf, bucketRank, FULL, MULTI, normalizeName } from "./buckets";

describe("discount brackets", () => {
  it("rounds to the nearest 5%, under 2.5% is full price", () => {
    expect(bracketOf(0)).toBe(0);
    expect(bracketOf(0.02)).toBe(0);
    expect(bracketOf(0.03)).toBe(5);
    expect(bracketOf(0.05)).toBe(5); // 284.05 of 299
    expect(bracketOf(0.067)).toBe(5); // 279 of 299
    expect(bracketOf(0.1)).toBe(10); // 269.10 of 299
    expect(bracketOf(0.149)).toBe(15);
    expect(bracketOf(0.8)).toBe(50);
    expect(bracketOf(-0.1)).toBe(0); // paid above the regular price
    expect(bracketOf(Number.NaN)).toBe(0);
  });

  it("2+ units is its own bucket whatever the discount", () => {
    expect(bucketOf(2, 10)).toBe(MULTI);
    expect(bucketOf(1, 0)).toBe(FULL);
    expect(bucketOf(1, 5)).toBe("d5");
    expect(bucketLabel("d5")).toBe("About 5% off");
    expect(bucketLabel("d50")).toBe("50% off or more");
    expect(["multi", "d10", "full", "d5"].sort((a, b) => bucketRank(a) - bucketRank(b))).toEqual(["full", "d5", "d10", "multi"]);
  });
});

describe("product names", () => {
  it("folds case, spacing, Arabic letter forms and digits — and drops no word", () => {
    expect(normalizeName("  ساعة  أرجوان ألترا ٣ ")).toBe(normalizeName("ساعه ارجوان الترا 3"));
    expect(normalizeName("Ultra 3")).toBe("ultra 3");
    expect(normalizeName("Ultra 3 Pro")).not.toBe(normalizeName("Ultra 3"));
    expect(normalizeName(null)).toBe("");
  });
});
