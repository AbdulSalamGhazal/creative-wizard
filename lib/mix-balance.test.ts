import { describe, expect, it } from "vitest";
import { mixVerdicts } from "./mix-balance";

describe("mixVerdicts", () => {
  it("flags the under-funded winner and the over-funded loser", () => {
    // Total 1000: A 50% at 1.0, B 10% at 4.0, C 40% at 2.0.
    // Blended ROAS = (500 + 400 + 800) / 1000 = 1.7; average share = 1/3.
    const v = mixVerdicts([
      { angle: "A", spend: 500, roas: 1 },
      { angle: "B", spend: 100, roas: 4 },
      { angle: "C", spend: 400, roas: 2 },
    ]);
    expect(v.get("A")).toBe("much");
    expect(v.get("B")).toBe("little");
    // Above-average ROAS but not below-average share → no verdict.
    expect(v.has("C")).toBe(false);
  });

  it("uses the spend-weighted ROAS, not the mean of ratios", () => {
    // Mean of ratios = (1 + 1.5 + 10) / 3 ≈ 4.2; weighted = (900+150+100)/1000 = 1.15.
    // B at 1.5 is above the weighted average with a 10% share → too little.
    const v = mixVerdicts([
      { angle: "A", spend: 900, roas: 1 },
      { angle: "B", spend: 100, roas: 1.5 },
      { angle: "C", spend: 10, roas: 10 },
    ]);
    expect(v.get("B")).toBe("little");
  });

  it("never judges a row without spend or ROAS, nor a single row", () => {
    expect(mixVerdicts([{ angle: "A", spend: 100, roas: 2 }]).size).toBe(0);
    const v = mixVerdicts([
      { angle: "A", spend: 0, roas: 9 },
      { angle: "B", spend: 100, roas: null },
      { angle: "C", spend: 100, roas: 2 },
    ]);
    expect(v.size).toBe(0);
  });
});
