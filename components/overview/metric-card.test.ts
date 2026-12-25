import { describe, expect, it } from "vitest";
import { displayValueFontSize } from "@/components/overview/metric-card";

const ems = (v: string) => Number(/100cqi \/ ([\d.]+)/.exec(displayValueFontSize(v))![1]);

describe("displayValueFontSize", () => {
  it("counts each glyph's own width, so a money figure stays inside its tile", () => {
    // Plus Jakarta Sans 800, tabular: "$86,897" is 0.75 + 5 × 0.7 + 0.41.
    expect(ems("$86,897")).toBeCloseTo(4.66);
    expect(ems("12.34%")).toBeCloseTo(4.28);
  });

  it("never divides by less than one em, so a short value keeps the full size", () => {
    expect(ems("—")).toBe(1);
  });
});
