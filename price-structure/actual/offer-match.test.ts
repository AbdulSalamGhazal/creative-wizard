import { describe, expect, it } from "vitest";
import { baseOffer, sampleVersionData } from "../engine/sample";
import type { Product } from "../engine/types";
import { skuOfferKey, type ActualMappings } from "./facts";
import { offerMatcher, offerPriceOf, priceMatches } from "./offer-match";

// The user's real case (2026-12-01): one Ultra 3 watch, list 299 incl. VAT,
// sold at 299 (full price), 284.05 (a 5% coupon), 269.10 (10% off) and 279
// (20 SAR off — no such offer in the version).
const { settings } = sampleVersionData();
const vatIncl = { ...settings, pricesIncludeVat: true };
const ultra: Product = {
  id: "ultra",
  name: "Ultra 3",
  sku: "",
  unitCost: 90,
  price: 299,
  colorSlot: 0,
  notes: "",
  offers: [
    baseOffer({ id: "full", name: "Full price", mechanic: { kind: "percent", qty: 1, pct: 0 } }),
    baseOffer({ id: "p5", name: "5% discount", mechanic: { kind: "percent", qty: 1, pct: 0.05 } }),
    baseOffer({ id: "p10", name: "10% discount", mechanic: { kind: "percent", qty: 1, pct: 0.1 } }),
    baseOffer({ id: "two", name: "2 units", mechanic: { kind: "percent", qty: 2, pct: 0.1 } }),
  ],
};
const none: ActualMappings = { skuProduct: { S005: "ultra" }, skuOffer: {}, adProduct: {} };

describe("offers matched by the price paid", () => {
  const m = offerMatcher(vatIncl, none);

  it("an offer's price is the engine's own: list × units after the discount, incl. VAT", () => {
    expect(offerPriceOf(ultra, ultra.offers[1]!, vatIncl)).toEqual({ units: 1, price: 284.05 });
  });

  it("matches each price to the nearest offer with as many units, within 1%", () => {
    expect(m.match(ultra, "S005", 1, 299)).toEqual({ offerId: "full", source: "price" });
    expect(m.match(ultra, "S005", 1, 284)).toEqual({ offerId: "p5", source: "price" });
    expect(m.match(ultra, "S005", 1, 269)).toEqual({ offerId: "p10", source: "price" });
    // 2 × 299 × 0.9 = 538.20 — only the 2-unit offer is a candidate.
    expect(m.match(ultra, "S005", 2, 538)).toEqual({ offerId: "two", source: "price" });
  });

  it("leaves a price no offer is near for the user — never guesses", () => {
    expect(m.match(ultra, "S005", 1, 279)).toEqual({ offerId: null, source: "none" });
    expect(m.match(ultra, "S005", 3, 299)).toEqual({ offerId: null, source: "none" });
  });

  it("the user's choice wins: for the price first, then the quantity at any price", () => {
    const chosen = offerMatcher(vatIncl, {
      ...none,
      skuOffer: { [skuOfferKey("S005", 1, 279)]: "p5", [skuOfferKey("S005", 2, null)]: "full" },
    });
    expect(chosen.match(ultra, "S005", 1, 279)).toEqual({ offerId: "p5", source: "manual" });
    expect(chosen.match(ultra, "S005", 1, 299)).toEqual({ offerId: "full", source: "price" });
    expect(chosen.match(ultra, "S005", 2, 538)).toEqual({ offerId: "full", source: "manual" });
  });

  it("a choice naming an offer the product lacks falls back to the price", () => {
    const stale = offerMatcher(vatIncl, { ...none, skuOffer: { [skuOfferKey("S005", 1, 299)]: "gone" } });
    expect(stale.match(ultra, "S005", 1, 299)).toEqual({ offerId: "full", source: "price" });
  });

  it("the tolerance is 1% of the offer's price, never under 1 SAR", () => {
    expect(priceMatches(301, 299)).toBe(true);
    expect(priceMatches(302, 299)).toBe(false);
    expect(priceMatches(51, 50)).toBe(true);
  });
});
