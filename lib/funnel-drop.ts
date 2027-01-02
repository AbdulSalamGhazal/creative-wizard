/**
 * Funnel "the biggest drop" (2026-12, Ads list 9.9 / 9.23, the user's call):
 * the step whose pass-through rate FELL the most against the previous period,
 * as a share of what it was. Not the step that loses the most people —
 * impressions → clicks always loses ~98%, so that would never move.
 *
 * Pure: the page passes the two windows' totals. A step with no rate in
 * either window (nothing reported) is never a candidate; nothing fell →
 * nothing is marked.
 */

export const FUNNEL_STAGE_KEYS = [
  "impressions",
  "clicks",
  "landingPageViews",
  "addToCart",
  "addPayment",
  "conversions",
] as const;
export type FunnelStageKey = (typeof FUNNEL_STAGE_KEYS)[number];

export type FunnelRateKey = "ctr" | "voc" | "atcRate" | "apRate" | "purchaseRate" | "cvr";

/** What the bars read: each stage's count and the guarded rates
 *  (lib/metrics — a step no platform in scope reported is NULL). */
export type FunnelInput = Record<FunnelStageKey, number> & Record<FunnelRateKey, number | null>;

/**
 * The stages the bars draw. A middle stage nobody in scope REPORTS is left
 * out rather than drawn as a zero (NULL ≠ 0 — a brand whose uploads carry no
 * Add to cart has not lost every visitor there): its neighbours join, so
 * LP views → Conversions is one step, judged by CvR.
 */
export function drawnStages(t: FunnelInput): FunnelStageKey[] {
  return FUNNEL_STAGE_KEYS.filter((k) => {
    if (k === "landingPageViews") return t.voc !== null || t.cvr !== null;
    if (k === "addToCart") return t.atcRate !== null;
    if (k === "addPayment") return t.apRate !== null || t.purchaseRate !== null;
    return true;
  });
}

/** The guarded rate a step between two drawn stages reads. */
const STEP_RATE: Partial<Record<`${FunnelStageKey}>${FunnelStageKey}`, FunnelRateKey>> = {
  "impressions>clicks": "ctr",
  "clicks>landingPageViews": "voc",
  "landingPageViews>addToCart": "atcRate",
  "addToCart>addPayment": "apRate",
  "addPayment>conversions": "purchaseRate",
  "landingPageViews>conversions": "cvr",
};

/** Every rate's one name on the Funnel page and in its tables. */
export const FUNNEL_RATE_LABEL: Record<FunnelRateKey, string> = {
  ctr: "CTR",
  voc: "VOC",
  atcRate: "ATC rate",
  apRate: "AP rate",
  purchaseRate: "CvR (AP)",
  cvr: "CvR (LP)",
};

export const FUNNEL_STAGE_LABEL: Record<FunnelStageKey, string> = {
  impressions: "Impressions",
  clicks: "Clicks",
  landingPageViews: "LP views",
  addToCart: "Add to cart",
  addPayment: "Add payment",
  conversions: "Conversions",
};

/** The rate a step is read by; NULL for a pair of stages that has none. */
export function stepRateKey(from: FunnelStageKey, to: FunnelStageKey): FunnelRateKey | null {
  return STEP_RATE[`${from}>${to}`] ?? null;
}

/** The step's name, by its rate. */
export function stepName(from: FunnelStageKey, to: FunnelStageKey): string {
  const key = STEP_RATE[`${from}>${to}`];
  return key ? FUNNEL_RATE_LABEL[key] : "This step";
}

/** The share of `from` that reached `to`: the guarded rate where one exists,
 *  else the two counts. NULL when `from` is empty. */
export function stepRate(t: FunnelInput, from: FunnelStageKey, to: FunnelStageKey): number | null {
  const key = STEP_RATE[`${from}>${to}`];
  if (key) return t[key];
  return t[from] > 0 ? t[to] / t[from] : null;
}

/** A rate that moved by less than this share of itself has not moved: daily
 *  noise is that wide. Smaller changes stay grey and never mark a step. */
export const RATE_NOISE = 0.03;

export interface FunnelFall {
  /** The stage the step leaves, and the one it reaches. */
  from: FunnelStageKey;
  to: FunnelStageKey;
  /** The rate in this window and the one before it. */
  now: number;
  before: number;
  /** now ÷ before − 1 — negative. */
  change: number;
}

/** Over the steps between `stages` (by default, the ones drawn this window). */
export function biggestFall(
  current: FunnelInput,
  previous: FunnelInput,
  stages: readonly FunnelStageKey[] = drawnStages(current),
): FunnelFall | null {
  let worst: FunnelFall | null = null;
  for (let i = 0; i < stages.length - 1; i++) {
    const from = stages[i]!;
    const to = stages[i + 1]!;
    const now = stepRate(current, from, to);
    const before = stepRate(previous, from, to);
    if (now === null || before === null || before <= 0) continue;
    const change = now / before - 1;
    if (change > -RATE_NOISE) continue;
    if (worst === null || change < worst.change) worst = { from, to, now, before, change };
  }
  return worst;
}
