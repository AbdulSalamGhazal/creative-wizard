/**
 * Compare's difference between the sides (Ads list 14.16, 2026-12): each side
 * after the first against Side A, and which side's value is the better one.
 * Pure — the totals table renders it, a unit test pins it.
 */

/**
 * Which way is better, for the metrics where that means something. A volume
 * (spend, impressions, clicks, conversions, revenue, views, cart steps) is
 * absent: more of it is not "better" without knowing the budget, so it gets
 * no mark.
 */
export const BETTER_DIRECTION = {
  ctr: "higher",
  voc: "higher",
  cvr: "higher",
  roas: "higher",
  hookRate: "higher",
  holdRate: "higher",
  completeRate: "higher",
  aov: "higher",
  cpm: "lower",
  cpc: "lower",
  cpa: "lower",
} as const satisfies Record<string, "higher" | "lower">;

export type DirectedMetric = keyof typeof BETTER_DIRECTION;

export function isDirected(key: string): key is DirectedMetric {
  return key in BETTER_DIRECTION;
}

/**
 * B's change against A as a fraction (0.25 = +25%). Null when either is
 * missing, or A is 0 — a change from nothing has no percentage.
 */
export function relativeChange(a: number | null, b: number | null): number | null {
  if (a === null || b === null || !Number.isFinite(a) || !Number.isFinite(b) || a === 0) {
    return null;
  }
  return (b - a) / Math.abs(a);
}

/**
 * The index of the side whose value is better, or null: fewer than two sides
 * have a value, or the best is tied (a mark on a tie would claim a winner
 * that isn't there).
 */
export function betterSide(
  values: readonly (number | null)[],
  direction: "higher" | "lower",
): number | null {
  const present = values
    .map((v, i) => ({ v, i }))
    .filter((x): x is { v: number; i: number } => x.v !== null && Number.isFinite(x.v));
  if (present.length < 2) return null;
  const sorted = [...present].sort((x, y) => (direction === "higher" ? y.v - x.v : x.v - y.v));
  if (sorted[0]!.v === sorted[1]!.v) return null;
  return sorted[0]!.i;
}

/** "+25.0%", "−8.3%", "0.0%" — the sign is the whole message (show, don't label). */
export function formatChange(change: number | null): string {
  if (change === null) return "—";
  const p = Math.abs(change * 100);
  const digits = p >= 100 ? 0 : 1;
  const body = `${p.toFixed(digits)}%`;
  if (Number(p.toFixed(digits)) === 0) return `0${digits ? ".0" : ""}%`;
  return change > 0 ? `+${body}` : `−${body}`;
}
