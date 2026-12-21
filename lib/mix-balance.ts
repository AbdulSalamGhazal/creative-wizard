/**
 * Too much / too little (2026-12, Ads list 12.10–12.12) — which angles (or
 * products) get a share of the spend out of line with how well they return.
 *
 * - "Too little": ROAS ABOVE the average AND share of spend BELOW the
 *   average — a winner we under-fund (the user's rule, 12.12).
 * - "Too much": the mirror — ROAS BELOW the average AND share ABOVE it.
 *
 * The average ROAS is the BLENDED one, Σ(ROAS × spend) ÷ Σ spend — i.e.
 * revenue ÷ spend over the rows, never a mean of their ratios. The average
 * share is 1 ÷ the rows with spend, because the shares of those rows sum to
 * one: an angle a creative shares with another counts toward both, so each
 * row's share is of the rows' own total, not of the brand's spend.
 *
 * Pure and client-safe; a row with no spend or no ROAS is never judged, and
 * fewer than two judged rows say nothing (there is no "average" of one).
 */

export type MixVerdict = "little" | "much";

export function mixVerdicts(
  rows: ReadonlyArray<{ angle: string; spend: number; roas?: number | null }>,
): Map<string, MixVerdict> {
  const judged = rows.filter(
    (r): r is { angle: string; spend: number; roas: number } =>
      r.spend > 0 && typeof r.roas === "number" && Number.isFinite(r.roas),
  );
  const out = new Map<string, MixVerdict>();
  if (judged.length < 2) return out;
  const total = judged.reduce((t, r) => t + r.spend, 0);
  const avgRoas = judged.reduce((t, r) => t + r.roas * r.spend, 0) / total;
  const avgShare = 1 / judged.length;
  for (const r of judged) {
    const share = r.spend / total;
    if (r.roas > avgRoas && share < avgShare) out.set(r.angle, "little");
    else if (r.roas < avgRoas && share > avgShare) out.set(r.angle, "much");
  }
  return out;
}
