import { describe, expect, it } from "vitest";
import { biggestFall, drawnStages, stepName, type FunnelInput } from "@/lib/funnel-drop";

const input = (r: Partial<FunnelInput>): FunnelInput => ({
  impressions: 0,
  clicks: 0,
  landingPageViews: 0,
  addToCart: 0,
  addPayment: 0,
  conversions: 0,
  ctr: null,
  voc: null,
  atcRate: null,
  apRate: null,
  purchaseRate: null,
  cvr: null,
  ...r,
});

/** Every step reported. */
const full = { voc: 0.5, atcRate: 0.1, apRate: 0.5, purchaseRate: 0.5, cvr: 0.025 };

describe("biggestFall — the step that fell most vs the previous period (9.9)", () => {
  it("picks the biggest fall as a share of what the rate was", () => {
    const fall = biggestFall(
      input({ ...full, ctr: 0.009, voc: 0.5, atcRate: 0.05 }),
      input({ ...full, ctr: 0.01, voc: 0.6, atcRate: 0.1 }),
    );
    // ctr −10%, voc −16.7%, atcRate −50%.
    expect(fall).toMatchObject({ from: "landingPageViews", to: "addToCart" });
    expect(fall?.change).toBeCloseTo(-0.5, 6);
  });

  it("marks nothing when no step fell", () => {
    expect(biggestFall(input({ ctr: 0.02 }), input({ ctr: 0.01 }))).toBeNull();
  });

  it("under 3% of the rate itself is noise, 3% is a fall", () => {
    expect(biggestFall(input({ ctr: 0.0971 }), input({ ctr: 0.1 }))).toBeNull();
    expect(biggestFall(input({ ctr: 0.0969 }), input({ ctr: 0.1 }))).not.toBeNull();
  });

  it("skips a step with no rate in either window, or none before", () => {
    expect(biggestFall(input({ voc: 0.1 }), input({ voc: null }))).toBeNull();
    expect(biggestFall(input({ voc: 0 }), input({ voc: 0 }))).toBeNull();
  });

  it("judges LP views → Conversions by CvR when the brand reports no cart steps", () => {
    const now = input({ ctr: 0.026, voc: 0.82, cvr: 0.0567 });
    expect(drawnStages(now)).toEqual(["impressions", "clicks", "landingPageViews", "conversions"]);
    const fall = biggestFall(now, input({ ctr: 0.0262, voc: 0.8, cvr: 0.069 }));
    expect(fall).toMatchObject({ from: "landingPageViews", to: "conversions" });
    expect(stepName(fall!.from, fall!.to)).toBe("CvR (LP)");
  });
});
