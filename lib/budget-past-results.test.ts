import { describe, expect, it } from "vitest";
import { buildPastResults, pastSpan, pastWindows } from "./budget-past-results";

// What the planner shows beside each platform (2026-12-27): the last month that
// is over and before the planned one, and the 30 days ending yesterday.

describe("pastWindows", () => {
  it("never offers a month still running, nor the planned one", () => {
    expect(pastWindows("2027-01", "2026-12-27").month).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(pastWindows("2026-12", "2026-12-27").month).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(pastWindows("2026-10", "2026-12-27").month).toEqual({ from: "2026-09-01", to: "2026-09-30" });
  });
  it("ends the 30 days yesterday, and one scan covers both", () => {
    const w = pastWindows("2027-01", "2026-12-27");
    expect(w["30d"]).toEqual({ from: "2026-11-27", to: "2026-12-26" });
    expect(pastSpan(w)).toEqual({ from: "2026-11-01", to: "2026-12-26" });
  });
});

describe("buildPastResults", () => {
  it("has no platform when nothing was spent", () => {
    const r = buildPastResults({
      from: "2026-11-01", to: "2026-11-30", series: { spend: [], days: [] }, coverage: {}, rate: 3.75, today: "2026-12-27",
    });
    expect(r.platforms).toEqual({});
  });
});
