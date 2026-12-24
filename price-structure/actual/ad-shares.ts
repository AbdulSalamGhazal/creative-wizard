/**
 * How ONE advertised product's spend is shared between the store products it
 * sells (2026-12-24). Pure and dependency-free: the CML engine splits with it
 * and Store → Products → Ad costs previews an edit with it, so what the page
 * shows before saving is what Pricing computes after.
 *
 *   · typed: every part carries a percentage — each takes its part of their sum;
 *   · by revenue: each takes its part of their net revenue in the range,
 *     equal parts when none of them sold.
 */
export interface SharePart {
  id: string;
  /** The typed percentage, or null = by revenue. */
  pct: number | null;
}

/** Typed only when EVERY part has a percentage and they add to something. */
export function isTyped(parts: readonly SharePart[]): boolean {
  return parts.length > 0 && parts.every((p) => p.pct !== null) && parts.reduce((s, p) => s + p.pct!, 0) > 0;
}

/** Each part's fraction (0–1), in the parts' order. They add to 1. */
export function shareFractions(parts: readonly SharePart[], revenueOf: (id: string) => number): number[] {
  const weights = isTyped(parts) ? parts.map((p) => p.pct!) : parts.map((p) => Math.max(0, revenueOf(p.id)));
  const total = weights.reduce((s, w) => s + w, 0);
  return weights.map((w) => (total > 0 ? w / total : 1 / parts.length));
}

/** Typed percentages must add to 100, at the two decimals they are stored with. */
export function totalsTo100(pcts: readonly number[]): boolean {
  return Math.abs(pcts.reduce((s, p) => s + p, 0) - 100) < 0.005;
}

/**
 * Whole percentages for fractions that add to 1, still adding to 100 (largest
 * remainder) — what "By percentage" starts from, so switching changes little.
 */
export function wholePercents(fractions: readonly number[]): number[] {
  const floors = fractions.map((f) => Math.floor(f * 100));
  let left = 100 - floors.reduce((s, x) => s + x, 0);
  const order = fractions.map((f, i) => ({ i, rest: f * 100 - Math.floor(f * 100) })).sort((a, b) => b.rest - a.rest);
  for (const { i } of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  return floors;
}
