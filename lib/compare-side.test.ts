import { describe, expect, it } from "vitest";
import type { CompareDimensionRow } from "@/db/queries/performance";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { fitsExtras, pruneBelow, sideFilter, type SideExtras, type SidePicks } from "@/lib/compare-side";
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
  // c2 is the other product's image, with the "gift" angle.
  productId: creativeId === "c2" ? "prod-2" : "prod-1",
  creativeType: creativeId === "c2" ? "image" : "video",
  creativeAngles: creativeId === "c2" ? ["gift"] : ["price"],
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

describe("the folded picks (14.9)", () => {
  const none: SideExtras = { products: [], types: [], angles: [] };

  it("empty picks fit every row; each narrows, and they AND", () => {
    expect(DIMS.every((d) => fitsExtras(d, none))).toBe(true);
    expect(DIMS.filter((d) => fitsExtras(d, { ...none, types: ["image"] })).map((d) => d.creativeId)).toEqual(["c2"]);
    expect(DIMS.filter((d) => fitsExtras(d, { ...none, angles: ["price"] })).map((d) => d.creativeId)).toEqual(["c1", "c1"]);
    expect(DIMS.filter((d) => fitsExtras(d, { products: ["prod-1"], types: ["image"], angles: [] }))).toEqual([]);
  });

  it("reach the server filter", () => {
    expect(
      sideFilter({ ...side(), products: ["prod-1"], types: ["video"], angles: ["price"] }, RANGE, false),
    ).toMatchObject({ productIds: ["prod-1"], types: ["video"], angles: ["price"] });
    expect(sideFilter({ ...side(), ...none }, RANGE, false)).toMatchObject({
      productIds: undefined,
      types: undefined,
      angles: undefined,
    });
  });

  it("a change there drops every level pick that no longer fits", () => {
    const s = { ...side({ campaigns: ["Meta ➤ One (IG)", "Meta ➤ Two (IG)"], creatives: ["c1", "c2"] }), ...none, types: ["image" as const] };
    const next = pruneBelow(s, "extras", DIMS);
    expect(next.campaigns).toEqual(["Meta ➤ Two (IG)"]);
    expect(next.creatives).toEqual(["c2"]);
  });
});
