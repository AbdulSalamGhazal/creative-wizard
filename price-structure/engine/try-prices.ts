import { evaluateOffer, safeDiv } from "./evaluate";
import { baseOffer } from "./sample";
import { isRoasTargetMetric, roasNeeded } from "./targets";
import type { Product, Settings, Target } from "./types";

/** The ad cost a target level allows; a NaN cost (and infinite ROAS) = out of reach even with no ads. */
export interface AdRoom {
  maxCpaUsd: number;
  roas: number;
}

/** What one price leaves, and what it allows for ads at a target's two levels. */
export interface PriceOutcome {
  price: number;
  /** Net revenue − COGS, SAR per delivered order. */
  left: number;
  leftPct: number;
  /** null without a CML target. */
  a: AdRoom | null;
  b: AdRoom | null;
}

/**
 * "Try prices" (2026-12-25): one unit of the product at full price, at each
 * price. The same evaluation and the same "ROAS for A / B" as an offer's.
 */
export function priceOutcomes(product: Product, settings: Settings, target: Target | null, prices: readonly number[]): PriceOutcome[] {
  const one = baseOffer({ name: "", mechanic: { kind: "percent", qty: 1, pct: 0 } });
  return prices.map((price) => {
    const r = evaluateOffer({ ...product, price }, one, settings);
    const at = (level: "a" | "b"): AdRoom | null => {
      if (!target || !isRoasTargetMetric(target.metric)) return null;
      const { maxCpaUsd, roas } = roasNeeded(r, target.metric, target[level], settings.usdToSar);
      return { maxCpaUsd, roas };
    };
    return { price, left: r.contribution, leftPct: safeDiv(r.contribution, r.netRevenue), a: at("a"), b: at("b") };
  });
}
