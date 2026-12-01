import { evaluateOffer } from "../engine/evaluate";
import type { Offer, Product, Settings } from "../engine/types";
import { skuOfferKey, type ActualMappings } from "./facts";

/**
 * Which offer an order line was (2026-12-01, user decision): offers are told
 * apart by the PRICE PAID, not the quantity — most offers are one unit at a
 * discount (full price 299, 5% off 284.05, 10% off 269.10). In order:
 *   1 · the user's choice for this SKU · quantity · price ("manual");
 *   2 · the user's choice for this SKU · quantity at any price (rows saved
 *       before 2026-12-01 — still the user's word, so it still wins);
 *   3 · the product's offer with as many units whose price per order (incl.
 *       VAT, after its discount) is nearest, within 1% ("price");
 *   4 · none — the line counts under the product's "No offer" row.
 */

/** How close a price must be to an offer's: 1% of the offer's price, never under 1 SAR (prices are whole SAR). */
export const PRICE_TOLERANCE = 0.01;

export type OfferSource = "manual" | "price" | "none";

export interface OfferMatch {
  offerId: string | null;
  source: OfferSource;
}

/** An offer's per-order units and price (incl. VAT), from the engine's own evaluation. */
export function offerPriceOf(product: Product, offer: Offer, settings: Settings): { units: number; price: number } {
  const e = evaluateOffer(product, offer, settings);
  return { units: e.units, price: e.paidGross };
}

/** Is `price` within the tolerance of `offerPrice`? */
export function priceMatches(price: number, offerPrice: number): boolean {
  return Math.abs(price - offerPrice) <= Math.max(1, offerPrice * PRICE_TOLERANCE);
}

/**
 * A matcher over one version: evaluates each offer once, then resolves any
 * (product, SKU, quantity, price) to its offer and says why.
 */
export function offerMatcher(settings: Settings, mappings: ActualMappings) {
  const cache = new Map<string, Array<{ offer: Offer; units: number; price: number }>>();
  const priced = (product: Product) => {
    let list = cache.get(product.id);
    if (!list) {
      list = product.offers.map((offer) => ({ offer, ...offerPriceOf(product, offer, settings) }));
      cache.set(product.id, list);
    }
    return list;
  };
  return {
    /** The product's offers with this many units, nearest price first. */
    candidates(product: Product, quantity: number, price: number) {
      return priced(product)
        .filter((c) => c.units === quantity)
        .sort((a, b) => Math.abs(a.price - price) - Math.abs(b.price - price));
    },
    match(product: Product, productKey: string, quantity: number, price: number): OfferMatch {
      const has = (id: string | undefined) => (id && product.offers.some((o) => o.id === id) ? id : undefined);
      const manual =
        has(mappings.skuOffer[skuOfferKey(productKey, quantity, price)]) ??
        has(mappings.skuOffer[skuOfferKey(productKey, quantity, null)]);
      if (manual) return { offerId: manual, source: "manual" };
      const best = this.candidates(product, quantity, price)[0];
      if (best && priceMatches(price, best.price)) return { offerId: best.offer.id, source: "price" };
      return { offerId: null, source: "none" };
    },
  };
}
