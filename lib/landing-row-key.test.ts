import { describe, expect, it } from "vitest";
import { lpRowKey, parseLpRowKey } from "@/lib/landing-row-key";

const P = "22222222-2222-2222-2222-2222222222a1";
const L = "77777777-7777-7777-7777-777777777001";

describe("Landing pages row key (2026-12)", () => {
  it("round-trips a page, a product page and a platform row", () => {
    for (const t of [
      { productId: P, landingPageId: L, platform: null },
      { productId: P, landingPageId: null, platform: "instagram" as const },
      { productId: null, landingPageId: L, platform: null },
    ]) {
      expect(parseLpRowKey(lpRowKey(t.productId, t.landingPageId, t.platform))).toEqual(t);
    }
  });

  it("refuses anything that is not a row key", () => {
    expect(parseLpRowKey(undefined)).toBeNull();
    expect(parseLpRowKey("x::product::all")).toBeNull();
    expect(parseLpRowKey(`${P}::product::myspace`)).toBeNull();
    expect(parseLpRowKey(`${P}::product`)).toBeNull();
  });
});
