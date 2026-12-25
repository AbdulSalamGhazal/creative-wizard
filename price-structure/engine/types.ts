/**
 * The Price Structure data model (brief §4). Pure types, no I/O.
 *
 * Units: percentages are FRACTIONS (0.15 = 15%); money is SAR unless the field
 * name ends in `Usd`. Full precision is kept in storage and in every
 * calculation — rounding happens only in the formatters (`../format.ts`).
 *
 * The internal metric keys `profit` / `margin` / `profitPerUnit` /
 * `monthlyProfit` mean CML / CML % / CML per unit / monthly CML. They stay as
 * they are so the old standalone tool's exports import unchanged (§9.3); the
 * UI always shows the CML labels from `METRICS` (metrics.ts).
 */

/**
 * What the engine computes with. NONE of it is a version's own choice any
 * more (2026-12-05, user rule): every read fills it from the brand —
 * `usdToSar` and `deliveryRate` from Configuration → Brands, VAT fixed at
 * `FIXED_VAT`. The document keeps the keys so old documents and exports
 * still parse; nothing reads what it stores.
 */
export interface Settings {
  /** Always 0.15 (`FIXED_VAT`). */
  vatRate: number;
  /** Always true: product prices are entered incl. VAT (`FIXED_VAT`). */
  pricesIncludeVat: boolean;
  /** The brand's USD → SAR rate. */
  usdToSar: number;
  /** The brand's delivery rate: share of placed orders that get delivered, 0.01–1. */
  deliveryRate: number;
}

/** Saudi VAT, and prices always include it (user rule 2026-12-05) — no version can change either. */
export const FIXED_VAT = { vatRate: 0.15, pricesIncludeVat: true } as const satisfies Pick<Settings, "vatRate" | "pricesIncludeVat">;

export type Mechanic =
  | { kind: "percent"; qty: number; pct: number }
  | { kind: "amount"; qty: number; amount: number }
  | { kind: "bxgy"; buy: number; get: number }
  | { kind: "bxgy_pct"; buy: number; get: number; pct: number }
  | { kind: "bundle"; qty: number; price: number };

export type MechanicKind = Mechanic["kind"];

/**
 * How an offer's ad cost is set: a cost per placed order, a platform ROAS, or
 * the CML % to end at ("Reach the target", 2026-12-25), where the ad cost is
 * whatever is left and follows the price.
 */
export const AD_MODES = ["cpa", "roas", "target"] as const;
export type AdMode = (typeof AD_MODES)[number];

export interface Offer {
  id: string;
  name: string;
  mechanic: Mechanic;
  /** Extra general discount on top of the mechanic, 0–1. */
  couponDiscount: number;
  /** Which ad-cost input is used. */
  adMode: AdMode;
  /** Ad spend per PLACED order in USD (adMode = 'cpa'), ≥ 0. */
  cpaUsd: number;
  /** Platform ROAS (adMode = 'roas'), ≥ 0.01. */
  platformRoas: number;
  /** The CML % to end at (adMode = 'target'), 0–0.95. */
  targetMargin: number;
  /** null = use settings.deliveryRate (the brand's rate). */
  deliveryRateOverride: number | null;
  /** Kept for old documents only: volume lives in the plan (2026-12-25). */
  ordersPerMonth: number;
  notes: string;
}

export interface Product {
  id: string;
  /** The Store product's name once `storeProductId` is set (every read puts it back). */
  name: string;
  /** The Store product it was picked from (2026-12-24); absent = from before, not picked yet. */
  storeProductId?: string;
  /** Optional. */
  sku: string;
  /**
   * SAR, ≥ 0. The Store's cost for a product picked from it (every read puts
   * it in, 2026-12-25), unless `costTyped`: a cost typed here to test one.
   */
  unitCost: number;
  costTyped?: boolean;
  /** SAR list price of ONE unit, ≥ 0 (incl. VAT when pricesIncludeVat). */
  price: number;
  /** 0–7, index into the 8-colour categorical palette. */
  colorSlot: number;
  /** Order matters: shown in this order on every page. */
  offers: Offer[];
  notes: string;
}

export const METRIC_KEYS = [
  "profit",
  "margin",
  "profitPerUnit",
  "accountantRoas",
  "platformRoas",
  "adCostPct",
  "netRevenue",
  "cogsPct",
  "monthlyProfit",
  "monthlyRevenue",
] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];

export interface Target {
  id: string;
  metric: MetricKey;
  /** Minimum acceptable. */
  a: number;
  /** Stretch goal. */
  b: number;
  enabled: boolean;
}

export interface Plan {
  id: string;
  name: string;
  /** Placed orders per day, ≥ 0. */
  ordersPerDay: number;
  /** Share of orders per product (fractions; normalised when used). */
  productShare: Record<string, number>;
  /** Share of the product's orders per offer (normalised within product). */
  offerShare: Record<string, number>;
  /**
   * The dates it is for (YYYY-MM-DD, both included); absent = not chosen yet,
   * and its totals are over `UNDATED_DAYS`. Every field from here on is
   * 2026-12-25 and optional: an older plan reads exactly as it did.
   */
  from?: string;
  to?: string;
  /** What the volume starts from: orders per day (default), or the sales it must reach. */
  goalBy?: PlanGoal;
  /** Sales over the plan's dates, SAR incl. VAT (`goalBy: "revenue"`): the figure Budget calls the revenue target. */
  revenueGoal?: number;
  /** What sets the ad spend: every offer's own ad cost (default), or the CML % to end at. */
  adBy?: PlanAds;
  /** 0–0.95, `adBy: "cml"`. */
  cmlGoal?: number;
  /** A typed number of placed orders per DAY, in place of the product's / offer's share. */
  productOrders?: Record<string, number>;
  offerOrders?: Record<string, number>;
  /** Everything sold that isn't here: its sales over the plan's dates (SAR incl. VAT) and the share of its net revenue it leaves. */
  other?: { revenue: number; margin: number };
}

export const PLAN_GOALS = ["orders", "revenue"] as const;
export type PlanGoal = (typeof PLAN_GOALS)[number];
export const PLAN_ADS = ["offers", "cml"] as const;
export type PlanAds = (typeof PLAN_ADS)[number];

export interface ActualPeriod {
  id: string;
  /** "October 2026" */
  name: string;
  /** Integer ≥ 1. */
  days: number;
  /** Total ad spend for the whole period, ≥ 0. */
  adSpendUsd: number;
  /** ROAS Meta reported, for reference only. */
  metaRoas: number | null;
  /** Real delivery rate for the period; null = use settings. */
  deliveryRate: number | null;
  /** Placed orders per offer for the whole period, keyed `${productId}:${offerId}`. */
  orders: Record<string, number>;
}

export interface VersionData {
  settings: Settings;
  /** Order matters (display order). */
  products: Product[];
  targets: Target[];
  /** Which CML target drives "ROAS for A / B"; '' = default (see targets.ts). */
  roasTargetId: string;
  /** At least one. */
  plans: Plan[];
  activePlanId: string;
  actuals: ActualPeriod[];
}

/** The key an actual period stores an offer's orders under. */
export function orderKey(productId: string, offerId: string): string {
  return `${productId}:${offerId}`;
}

export const DEFAULT_SETTINGS: Settings = {
  ...FIXED_VAT,
  // 3.75, not the 3.77 peg, ON PURPOSE: the brief's §11 numbers (the engine's
  // contract, `acceptance.test.ts`) are worked at 3.75. Inert in the app — the
  // brand's ONE rate replaces it on every read and save (`withBrandSettings`).
  usdToSar: 3.75,
  deliveryRate: 0.85,
};

/** The three target levels a status can land on. Ordered worst → best. */
export type Status = "miss" | "a" | "b";
