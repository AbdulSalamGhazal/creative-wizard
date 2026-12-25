import { describe, expect, it } from "vitest";
import {
  ALL_PLATFORMS,
  FUNNEL_METRIC_COLOR,
  PLATFORMS_WITH_CREATIVES,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  seriesColor,
  TYPE_COLOR,
  productColor,
  productColors,
} from "@/lib/palette";
import { unavailableFieldsFor } from "@/csv/platforms/types";
import { platformEnum } from "@/db/schema";

describe("platform list — single source of truth", () => {
  it("ALL_PLATFORMS ≡ platformEnum (schema derives from palette)", () => {
    expect([...platformEnum]).toEqual([...ALL_PLATFORMS]);
  });

  it("every platform has a color and a label", () => {
    for (const p of ALL_PLATFORMS) {
      expect(PLATFORM_COLOR[p]).toBeTruthy();
      expect(PLATFORM_LABEL[p]).toBeTruthy();
    }
  });

  it("PLATFORMS_WITH_CREATIVES is ALL_PLATFORMS minus the ones with no creatives", () => {
    // Google's exports are campaign/ad-group rows — no creative column — so it
    // has no creative-level data. Every creative-level surface derives from
    // this set, so it must stay a strict, derived subset.
    expect(PLATFORMS_WITH_CREATIVES).toEqual(
      ALL_PLATFORMS.filter((p) => p !== "google"),
    );
    expect(PLATFORMS_WITH_CREATIVES).not.toContain("google");
    for (const p of PLATFORMS_WITH_CREATIVES) {
      expect(ALL_PLATFORMS).toContain(p);
    }
  });

  it("the excluded platform is exactly the one with no funnel to report", () => {
    // The two rules coincide today and the funnel surfaces reuse this set —
    // if that ever stops being true, this test is the reminder to split them.
    const missingFunnel = ALL_PLATFORMS.filter((p) =>
      unavailableFieldsFor(p).includes("landing_page_views"),
    );
    expect(missingFunnel).toEqual(
      ALL_PLATFORMS.filter((p) => !PLATFORMS_WITH_CREATIVES.includes(p)),
    );
  });
});

describe("coversAllPlatforms — what the Platforms pill calls \"All\"", () => {
  it("empty and every platform both mean all; a subset does not", async () => {
    const { coversAllPlatforms } = await import("@/lib/palette");
    expect(coversAllPlatforms([])).toBe(true);
    expect(coversAllPlatforms([...ALL_PLATFORMS].reverse())).toBe(true);
    expect(coversAllPlatforms(["instagram", "tiktok"])).toBe(false);
    expect(coversAllPlatforms(["instagram"], ["instagram"])).toBe(true);
  });
});

/** Two things drawn on one chart in one colour can't be told apart. */
const SERIES = Array.from({ length: 16 }, (_, i) => seriesColor(i));
describe("no colour map uses a colour twice", () => {
  it.each(Object.entries({ FUNNEL_METRIC_COLOR, PLATFORM_COLOR, SERIES, TYPE_COLOR }))(
    "%s",
    (_name, map) => {
      const colors = Object.values(map);
      expect(new Set(colors).size).toBe(colors.length);
    },
  );
});

describe("productColors — one donut, distinct slices", () => {
  it("gives every product its own colour while the palette lasts", () => {
    const names = ["Argan Oil", "Saffron Cream", "Rose Toner", "A", "B", "C", "D", "E"];
    expect(new Set(productColors(names)).size).toBe(8);
  });

  it("keeps a product's usual colour when nothing collides", () => {
    expect(productColors(["Argan Oil"])).toEqual([productColor("Argan Oil")]);
  });

  it("still answers past eight products", () => {
    const names = Array.from({ length: 12 }, (_, i) => `Product ${i}`);
    expect(productColors(names).every(Boolean)).toBe(true);
  });
});
