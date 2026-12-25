/**
 * Pricing · Actual (2026-11-27) — the FACTS the actual-CML engine reads. The
 * query layer (`db/queries/price-structure-actual.ts`) fills them from the
 * Store's orders, Product costs and the Ads uploads; the engine
 * (`./engine.ts`) is pure and turns them into the page. Money is SAR before
 * VAT unless the name ends in `Usd` or `InclVat`.
 *
 * An order's money splits two ways, by construction (Salla's own identity,
 * verified on a real order 2026-11-27: total = sub_total − discount +
 * shipping + COD fee + tax, every part before VAT but the tax):
 *   net        = total − VAT
 *   productNet = sub_total − discount  (coupons + offers)
 *   feesNet    = net − productNet      (shipping + COD fee)
 * and productNet is spread over the order's lines in proportion to their
 * line totals — so every line, fee and order foots back to the store total.
 */
import type { AdShareMode } from "@/lib/enums";

/**
 * Where an order stands: delivered · lost (cancelled, deleted, refunded) ·
 * open (any other Salla status) · uploaded (an order the feed never wrote:
 * no status at all, so nothing says whether it arrived — it counts as open).
 * What an open order counts at is decided per ORDER DAY from these counts and
 * the brand's delivery rate (`openDays` in `./engine.ts`, 2026-12-05).
 */
export type Outcome = "delivered" | "open" | "lost" | "uploaded";

/** One group of order LINES: a SKU at one quantity and discount bracket, one outcome, one payment method. */
export interface LineFact {
  /** The Store's line key: the SKU, or the name when Salla sent none (what a cost is keyed by). */
  productKey: string;
  /**
   * Every SKU this row merged (an order's colours of one Store product are ONE
   * row, 2026-12-06); `productKey` is the first. Absent = just `productKey`.
   */
  productKeys?: string[];
  /** The Salla product name the lines carried. */
  name: string | null;
  /**
   * The PRODUCT the SKU belongs to on Store → Product costs (2026-12-02: the
   * user's own list, a SKU in one product), or null = Unassigned.
   */
  storeProductId: string | null;
  storeProductName: string | null;
  quantity: number;
  /**
   * The discount bracket, whole % (`buckets.ts`): what was paid for the line
   * (its share of the order's product money, after coupons and offers, VAT
   * added back) against Salla's regular price × units (VAT included, as Salla
   * sends it), to the nearest 5%; 0 = full price.
   */
  bracket: number;
  /**
   * What ONE unit was paid, VAT included, whole SAR (one-unit lines only; 0 on
   * a 2+ unit line, or unknown). A store product that counts toward a Pricing
   * product is bracketed against THAT product's list price instead of Salla's
   * (2026-12-05): plan and actual then read discounts off the same price.
   */
  paidInclVat: number;
  /** The order day (YYYY-MM-DD) — the daily CML chart groups by it. */
  day: string;
  outcome: Outcome;
  paymentMethod: string;
  /** How many lines (one line = one "order of this product"). */
  lines: number;
  units: number;
  /** The lines' share of their orders' product money, before VAT, after discounts. */
  revenue: number;
  /** Units × the cost in force on the order's day — costed lines only. */
  cogs: number;
  /** Units with no cost in force on their order's day. */
  uncostedUnits: number;
}

/** The orders of one outcome and payment method. */
export interface OrderFact {
  /** The order day (YYYY-MM-DD). */
  day: string;
  outcome: Outcome;
  paymentMethod: string;
  orders: number;
  totalInclVat: number;
  vat: number;
  /** total − VAT. */
  net: number;
  /** The product part of `net` on orders that carry lines. */
  productNet: number;
  /** Shipping and COD fees (before VAT) on orders that carry lines. */
  feesNet: number;
  /** Orders with no product lines (uploads): their whole `net` is unsplit. */
  ordersWithoutLines: number;
  netWithoutLines: number;
}

/** Ad spend of one Library product over the range (raw, every platform). */
export interface AdSpendFact {
  productId: string;
  productName: string;
  /** The day the spend happened (YYYY-MM-DD). */
  day: string;
  spendUsd: number;
}

/**
 * An EXTRA COST's spend on a day (Budget → Extra costs: an influencer deal, a
 * partnership ad). No upload reports it and it belongs to no product.
 */
export interface ExtraCostFact {
  id: string;
  name: string;
  day: string;
  spendUsd: number;
}

export interface ActualFacts {
  from: string;
  to: string;
  lines: LineFact[];
  orders: OrderFact[];
  adSpend: AdSpendFact[];
  /** Extra costs whose day has come (2026-12-24): they lower the CML, on their own line. */
  extraCosts: ExtraCostFact[];
  /**
   * "Ads from" on Store → Products (2026-12-04): which store product a Library
   * product's spend belongs to. Several links for one Library product split
   * its spend by their typed shares, else by net revenue in the range.
   */
  adLinks: AdLinkFact[];
  /**
   * How ad spend reaches the products (2026-12-25, the brand's choice on
   * Results): every product sold shares all of it by its net revenue, or each
   * takes what Advertising ties to it (`adLinks`, then the name).
   */
  adShareMode: AdShareMode;
  /** "Plan product" on Store → Products (2026-12-04): the Pricing product a store product counts toward. */
  planLinks: Array<{ storeProductId: string; planProductId: string }>;
}

export interface AdLinkFact {
  libraryProductId: string;
  storeProductId: string;
  storeProductName: string;
  /** Its typed share of the spend in percent; null = shared by net revenue (2026-12-24). */
  sharePct: number | null;
}
