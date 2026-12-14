import { describe, expect, it } from "vitest";
import {
  OWN_LANDING_PAGE,
  compareFiltersSchema,
  sideIsEmpty,
  sideLandingFilter,
} from "@/validators/compare";
import { compareHref } from "@/components/compare/compare-link";
import { joinCsvText } from "@/lib/csv-params";
import { defaultDateRange } from "@/lib/date-presets";

const LP1 = "66666666-6666-4666-8666-666666666601";
const LP2 = "66666666-6666-4666-8666-666666666602";

describe("Compare's Landing page level", () => {
  it("reads each side's landing pages from its own CSV param", () => {
    const v = compareFiltersSchema.parse({ aLandingPages: `${LP1},own,${LP1}`, cLandingPages: LP2 });
    expect(v.sides.map((s) => s.landingPages)).toEqual([[LP1, "own"], [], [LP2]]);
  });

  it("a landing page alone makes a side non-empty (and keeps side C)", () => {
    const v = compareFiltersSchema.parse({ cLandingPages: LP2 });
    expect(v.sides).toHaveLength(3);
    expect(sideIsEmpty(v.sides[2]!)).toBe(false);
  });

  it("splits \"Product page\" from registered ids for KpiFilters", () => {
    expect(sideLandingFilter([])).toEqual({ landingPageIds: undefined, ownLandingPage: undefined });
    expect(sideLandingFilter(["lp1"])).toEqual({ landingPageIds: ["lp1"], ownLandingPage: undefined });
    expect(sideLandingFilter([OWN_LANDING_PAGE])).toEqual({ landingPageIds: undefined, ownLandingPage: true });
    expect(sideLandingFilter(["lp1", OWN_LANDING_PAGE])).toEqual({ landingPageIds: ["lp1"], ownLandingPage: true });
  });
});

// A hand-edited or stale link must never reach Postgres as a value it rejects
// (22008 / 22P02) — the page fell to its error boundary (audit, 2026-12-13).
describe("Compare's side params are checked before the query", () => {
  it("a side window needs two real dates in order, else the side follows the shared one", () => {
    const windowOf = (aFrom: string, aTo: string) => {
      const { from, to } = compareFiltersSchema.parse({ aFrom, aTo }).sides[0]!;
      return { from, to };
    };
    expect(windowOf("2026-02-01", "2026-03-05")).toEqual({ from: "2026-02-01", to: "2026-03-05" });
    for (const [f, t] of [["2026-02-30", "2026-03-05"], ["2026-13-01", "2026-13-02"], ["2026-03-05", "2026-03-01"]]) {
      expect(windowOf(f!, t!)).toEqual({ from: null, to: null });
    }
  });

  it("drops creative and landing-page ids that aren't ids, keeping the valid ones", () => {
    const [a] = compareFiltersSchema.parse({
      aCreatives: `foo,${LP1}`,
      aLandingPages: `lp1,own,${LP2}`,
    }).sides;
    expect(a!.creatives).toEqual([LP1]);
    expect(a!.landingPages).toEqual(["own", LP2]);
  });

  it("keeps a comma (and a %) inside an ad set's name", () => {
    const names = ["QA ➤ Women 25-44, Riyadh", "50%2C off", "Plain_1"];
    const [a] = compareFiltersSchema.parse({ aCampaigns: joinCsvText(names) }).sides;
    expect(a!.campaigns).toEqual(names);
    // A name with neither is written as itself, so links made before still work.
    expect(joinCsvText(["Plain_1", "50-off"])).toBe("Plain_1,50-off");
    expect(compareHref({ campaigns: names[0]! }, { from: "2026-02-01", to: "2026-02-07" })).toContain("25-44%252C");
  });

  it("a backwards or impossible shared range reads as the last 7 days", () => {
    const def = defaultDateRange();
    for (const [from, to] of [["2026-12-10", "2026-11-20"], ["2026-02-30", "2026-03-05"], ["2026-03-05", undefined]]) {
      const v = compareFiltersSchema.parse({ from, to });
      expect({ from: v.from, to: v.to }).toEqual(def);
    }
    const ok = compareFiltersSchema.parse({ from: "2026-03-01", to: "2026-03-05" });
    expect({ from: ok.from, to: ok.to }).toEqual({ from: "2026-03-01", to: "2026-03-05" });
  });

  it("drops a platform Compare doesn't cover", () => {
    const [a] = compareFiltersSchema.parse({ aPlatforms: "google,tiktok" }).sides;
    expect(a!.platforms).toEqual(["tiktok"]);
  });
});
