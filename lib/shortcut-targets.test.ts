import { describe, expect, it } from "vitest";
import { matchingBrands } from "@/components/layout/account-switcher";
import { shownTarget } from "@/lib/shortcut-targets";

const target = (name: string, drawn: boolean) => ({
  name,
  trigger: { current: { getClientRects: () => (drawn ? [{}] : []) } as unknown as HTMLElement },
});

describe("the control a shortcut acts on", () => {
  it("is the newest one whose button is on screen", () => {
    expect(shownTarget([target("menu", true), target("header", false)])?.name).toBe("menu");
    expect(shownTarget([target("menu", false), target("header", true)])?.name).toBe("header");
    expect(shownTarget([target("old page", true), target("new page", true)])?.name).toBe("new page");
  });

  it("is none when nothing is drawn", () => {
    expect(shownTarget([])).toBeNull();
    expect(shownTarget([target("menu", false), { trigger: { current: null }, name: "gone" }])).toBeNull();
  });
});

describe("the brand list as shown (1 to 9 count its rows)", () => {
  const brands = [{ name: "Urjwan" }, { name: "Mesbah" }, { name: "أرجوان" }];
  it("keeps the order and narrows by any part of the name", () => {
    expect(matchingBrands(brands, " ")).toEqual(brands);
    expect(matchingBrands(brands, "ES")).toEqual([{ name: "Mesbah" }]);
    expect(matchingBrands(brands, "جو")).toEqual([{ name: "أرجوان" }]);
    expect(matchingBrands(brands, "zzz")).toEqual([]);
  });
});
