import { describe, expect, it } from "vitest";
import type { CompareDimensionRow } from "@/db/queries/performance";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { pruneBelow, sideFilter, type SidePicks } from "@/lib/compare-side";
import { OWN_LANDING_PAGE } from "@/validators/compare";

const RANGE = { from: "2026-03-01", to: "2026-03-31" };

const side = (p: Partial<SidePicks> = {}): SidePicks => ({
  platforms: [],
  parents: [],
  campaigns: [],
  creatives: [],
  landingPages: [],
  ...p,
});

const dim = (
  platform: CompareDimensionRow["platform"],
  parentId: string,
  campaign: string,
  creativeId: string,
  landingPageId: string | null = null,
): CompareDimensionRow => ({
  platform,
  campaign,
  parentId,
  parentName: parentId,
  parentNetwork: null,
  creativeId,
  creativeName: creativeId,
  productName: "Watch",
  landingPageId,
  landingPageName: landingPageId,
  landingPageCode: landingPageId,
});

const DIMS = [
  dim("tiktok", "P-TT", "TT ➤ One", "c1", "lp1"),
  dim("instagram", "P-META", "Meta ➤ One (IG)", "c1"),
  dim("instagram", "P-META", "Meta ➤ Two (IG)", "c2", "lp2"),
];

describe("sideFilter", () => {
  it("an unfiltered side covers the platforms Compare covers, never every platform", () => {
    expect(sideFilter(side(), RANGE, false).platforms).toEqual([...PLATFORMS_WITH_CREATIVES]);
    // A creative-only side (the Library's Compare link) too.
    expect(sideFilter(side({ creatives: ["c1"] }), RANGE, false).platforms).not.toContain("google");
  });

  it("a picked platform stands as picked", () => {
    expect(sideFilter(side({ platforms: ["tiktok"] }), RANGE, true)).toMatchObject({
      platforms: ["tiktok"],
      includeExcluded: true,
      ...RANGE,
    });
  });
});

describe("pruneBelow", () => {
  it("a platform change drops the campaign, ad set and landing page that don't fit, and keeps what does", () => {
    const s = side({
      platforms: ["instagram"],
      parents: ["P-TT"],
      campaigns: ["TT ➤ One"],
      creatives: ["c1"],
      landingPages: ["lp1"],
    });
    expect(pruneBelow(s, "platforms", DIMS)).toEqual(
      side({ platforms: ["instagram"], creatives: ["c1"] }),
    );
  });

  it("an ad-set change drops the creatives it doesn't contain, and leaves the levels above alone", () => {
    const s = side({
      parents: ["P-META"],
      campaigns: ["Meta ➤ Two (IG)"],
      creatives: ["c1", "c2"],
      landingPages: [OWN_LANDING_PAGE, "lp2"],
    });
    expect(pruneBelow(s, "campaigns", DIMS)).toEqual(
      side({ parents: ["P-META"], campaigns: ["Meta ➤ Two (IG)"], creatives: ["c2"], landingPages: ["lp2"] }),
    );
  });

  it("\"Product page\" stays while a matching record has no landing page", () => {
    const s = side({ creatives: ["c1"], landingPages: [OWN_LANDING_PAGE] });
    expect(pruneBelow(s, "creatives", DIMS).landingPages).toEqual([OWN_LANDING_PAGE]);
  });

  it("widening a level keeps every pick that still fits", () => {
    const s = side({ campaigns: ["TT ➤ One"], creatives: ["c1"], landingPages: ["lp1"] });
    expect(pruneBelow(s, "platforms", DIMS)).toEqual(s);
  });
});
