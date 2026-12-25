import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  accounts,
  creatives,
  performanceRecords,
  products,
  storeOrderItems,
  storeProductAdLinks,
  storeProducts,
  storeOrders,
} from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { todayIso } from "@/lib/date-presets";
import { addDays } from "@/lib/period";
import { prevPeriod } from "@/lib/period";
import { buildCostSeries, costSpendByDay } from "@/lib/budget-costs";
import type { AdShareMode } from "@/lib/enums";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { brandUsdToSar } from "@/db/queries/fx";
import {
  lineProductKey,
  lineStoreProductId,
  lineUnitCost,
  storeProductOptions,
  type AdSourceRow,
} from "@/db/queries/store-costs";
import { brandSettings, listVersions, livePeriods, withBrandSettings } from "@/db/queries/price-structure";
import { isTyped } from "@/price-structure/actual/ad-shares";
import { computeActual } from "@/price-structure/actual/engine";
import { planDates, planOf, type ExtraDay } from "@/price-structure/engine/plan";
import { results, type PlanAgainst } from "@/price-structure/actual/results";
import type { LivePeriod } from "@/price-structure/actual/planned";
import { blankVersionData } from "@/price-structure/engine/sample";
import { attrNum, IS_LOST_SQL } from "@/db/queries/store-insights";
import { ORDER_STATUS_FIELD_KEY } from "@/store/order-status";
import { SAUDI_VAT_RATE } from "@/store/vat";
import type {
  ActualFacts,
  AdSpendFact,
  LineFact,
  OrderFact,
  Outcome,
} from "@/price-structure/actual/facts";

/**
 * Pricing · Actual — the query layer (2026-11-27). Reads the STORE (orders,
 * their lines, Product costs) and the ADS uploads (spend by the creative's
 * product) for a range. Every read is account-scoped. Three scans per render
 * (the trailing 90-day delivery-rate scan went 2026-12-05: open orders are
 * held to the brand's own rate, per order day, from the orders already read);
 * `lib/db.ts` is `max: 1`, so they run one after another. Nothing here is
 * mapped (2026-12-02): products and what they were sold as are read off the
 * lines themselves (`price-structure/actual/buckets.ts`).
 *
 * The money split is Salla's own identity (verified on a real order
 * 2026-11-27): total = sub_total − discount + shipping + COD fee + tax.
 * So per order: net = total − VAT · product = sub_total − discount ·
 * fees = net − product, and the product part is spread over the lines by
 * their line totals. An order Salla sent without its VAT (an upload) is
 * taken as 15% inclusive; one without a sub_total has fees = shipping + COD.
 */

/** The payment method attribute (feed-owned). Blank = "not reported". */
export const NOT_REPORTED = "not reported";
const PAYMENT_KEY = "payment_method";

/** A line Salla sent with neither SKU nor name — kept, so the lines still foot to the orders. */
export const UNNAMED = "(no SKU or name)";

const statusSlug = sql`LOWER(COALESCE(${storeOrders.attributes} ->> ${ORDER_STATUS_FIELD_KEY}, ''))`;
/**
 * delivered · lost (cancelled, deleted, refunded — the Store's own
 * `IS_LOST_SQL`) · uploaded (no status and the feed never wrote it) · open.
 */
const OUTCOME_SQL: SQL = sql`CASE WHEN ${IS_LOST_SQL} THEN 'lost'
  WHEN ${statusSlug} = 'delivered' THEN 'delivered'
  WHEN ${statusSlug} = '' AND ${storeOrders.connectorUpdatedAt} IS NULL THEN 'uploaded'
  ELSE 'open' END`;
const PAYMENT_SQL: SQL = sql`COALESCE(NULLIF(${storeOrders.attributes} ->> ${PAYMENT_KEY}, ''), ${NOT_REPORTED})`;

const num = (v: unknown) => Number(v ?? 0);

/** The per-order money, one row per order of the brand in the range (a MATERIALIZED CTE body). */
function ordersCte(acct: string, from: string, to: string): SQL {
  const vatAttr = attrNum("vat");
  const total = sql`${storeOrders.totalAmount}::numeric`;
  const vat = sql`COALESCE(${vatAttr}, ${total} - ${total} / ${1 + SAUDI_VAT_RATE})`;
  return sql`
    SELECT ${storeOrders.id} AS id,
           ${storeOrders.orderDate}::text AS day,
           ${OUTCOME_SQL} AS outcome,
           ${PAYMENT_SQL} AS pm,
           ${total} AS total,
           ${vat} AS vat,
           ${total} - ${vat} AS net,
           ${attrNum("subtotal")} AS subtotal,
           COALESCE(${attrNum("discount")}, 0) AS discount,
           COALESCE(${attrNum("shipping_fee")}, 0) + COALESCE(${attrNum("cod_fee")}, 0) AS fees,
           (SELECT SUM(COALESCE(${storeOrderItems.lineTotalSar}, 0)) FROM ${storeOrderItems}
             WHERE ${storeOrderItems.storeOrderId} = ${storeOrders.id}) AS lines_total,
           (SELECT SUM(${storeOrderItems.quantity}) FROM ${storeOrderItems}
             WHERE ${storeOrderItems.storeOrderId} = ${storeOrders.id}) AS lines_qty
      FROM ${storeOrders}
     WHERE ${storeOrders.accountId} = ${acct}
       AND ${storeOrders.orderDate} >= ${from}
       AND ${storeOrders.orderDate} <= ${to}`;
}

/**
 * The product part of an order's net (`o` = the orders CTE): sub_total −
 * discount when Salla sent a sub_total, else net − (shipping + COD). NULL on
 * an order without lines — its whole net is "orders without products".
 */
const PRODUCT_NET = sql`CASE WHEN o.lines_qty IS NULL THEN NULL
  WHEN o.subtotal IS NOT NULL THEN o.subtotal - o.discount
  ELSE o.net - o.fees END`;

/**
 * Discounts at or above this many percent share one bracket — the SQL twin of
 * `MAX_BRACKET` in `price-structure/actual/buckets.ts` (a test pins both).
 */
export const SQL_MAX_BRACKET = 50;

/**
 * One row per order and PRODUCT of the range (`o` = the orders CTE). Each
 * order line gets its share of its order's product money (`net`, before VAT,
 * after coupons and offers) and the unit cost in force on the order's day;
 * then an order's lines of ONE Store product (its colours — separate SKUs)
 * merge into one row (user decision, 2026-12-06: Black ×1 + White ×1 is ONE
 * order of 2 units, as the plan counts orders, not two orders at half the
 * bundle price). A line with no Store product merges with its own SKU only.
 * The merged row's DISCOUNT BRACKET is its net (VAT added back) against
 * Salla's regular price × quantity (the unit price before a sale price, else
 * the sold price, else the line total before VAT; a line with none counts at
 * what was paid), to the nearest 5%, under 2.5% = 0. `ks` keeps every SKU the
 * row merged, for the plan-product match.
 */
function pricedLines(acct: string): SQL {
  const net = sql`(${PRODUCT_NET}) * CASE WHEN o.lines_total > 0
         THEN COALESCE(${storeOrderItems.lineTotalSar}, 0) / o.lines_total
         ELSE ${storeOrderItems.quantity}::numeric / NULLIF(o.lines_qty, 0) END`;
  // Salla's unit prices and line total INCLUDE VAT (2026-12-05: a full-price
  // 299 SAR Ultra 3 — 260 before VAT — read "About 15% off" while the net was
  // compared with them as is), so the net gets its VAT back first.
  const regular = sql`${storeOrderItems.quantity} * COALESCE(
           ${storeOrderItems.originalUnitPriceSar},
           ${storeOrderItems.unitPriceSar},
           ${storeOrderItems.lineTotalSar} / NULLIF(${storeOrderItems.quantity}, 0))`;
  const gross = sql`(${net}) * ${1 + SAUDI_VAT_RATE}`;
  return sql`
    SELECT MIN(li.k) AS k,
           array_agg(DISTINCT li.k ORDER BY li.k) AS ks,
           li.pid,
           MAX(li.name) AS name,
           SUM(li.q)::int AS q,
           li.day, li.outcome, li.pm,
           SUM(li.net) AS net,
           COALESCE(LEAST(${SQL_MAX_BRACKET},
             ROUND(GREATEST(0, 1 - SUM(li.gross) / NULLIF(SUM(COALESCE(li.regular, li.gross)), 0)) * 20) * 5), 0)::int AS bracket,
           CASE WHEN SUM(li.q) = 1 THEN COALESCE(ROUND(SUM(li.gross)), 0) ELSE 0 END::int AS paid,
           SUM(li.q * li.unit_cost) AS cogs,
           COALESCE(SUM(li.q) FILTER (WHERE li.unit_cost IS NULL), 0)::int AS uncosted
      FROM (
        SELECT o.id AS oid,
               COALESCE(${lineProductKey}, ${UNNAMED}) AS k,
               ${lineStoreProductId} AS pid,
               ${storeOrderItems.name} AS name,
               ${storeOrderItems.quantity} AS q,
               o.day, o.outcome, o.pm,
               ${net} AS net,
               ${gross} AS gross,
               ${regular} AS regular,
               ${lineUnitCost} AS unit_cost
          FROM ${storeOrderItems}
          JOIN o ON o.id = ${storeOrderItems.storeOrderId}
          JOIN ${storeOrders} ON ${storeOrders.id} = ${storeOrderItems.storeOrderId}
         WHERE ${storeOrderItems.accountId} = ${acct}
      ) li
     GROUP BY li.oid, COALESCE(li.pid::text, 'sku:' || li.k), li.pid, li.day, li.outcome, li.pm`;
}

/** `adShareMode` is the brand's own (set on Pricing · Results) unless the caller names one. */
export async function actualFacts(from: string, to: string, adShareMode?: AdShareMode, brand?: string): Promise<ActualFacts> {
  const acct = brand ?? (await getActiveAccountId());

  // 1 · Lines: one per order and product (its colours merged), product net
  //     spread by line totals (by quantity when every line total is
  //     zero/missing), the cost in force on the order's day, and the
  //     DISCOUNT BRACKET it sold at (2026-12-02). `lines` counts ORDERS of
  //     the product, as the plan does.
  const lineRows = await db.execute<Record<string, string | number | string[] | null>>(sql`
    WITH o AS MATERIALIZED (${ordersCte(acct, from, to)}),
    l AS (${pricedLines(acct)})
    SELECT l.k, l.ks, l.pid, (SELECT p.name FROM ${storeProducts} p WHERE p.id = l.pid) AS pname,
           MAX(l.name) AS name, l.q, l.bracket, l.paid, l.day, l.outcome, l.pm,
           count(*)::int AS lines,
           COALESCE(SUM(l.q), 0)::int AS units,
           COALESCE(SUM(l.net), 0) AS revenue,
           COALESCE(SUM(l.cogs), 0) AS cogs,
           COALESCE(SUM(l.uncosted), 0)::int AS uncosted
      FROM l
     GROUP BY l.k, l.ks, l.pid, l.q, l.bracket, l.paid, l.day, l.outcome, l.pm
  `);

  // 2 · Orders: totals, VAT, net and its product / fees split.
  const orderRows = await db.execute<Record<string, string | number | null>>(sql`
    WITH o AS MATERIALIZED (${ordersCte(acct, from, to)})
    SELECT o.day, o.outcome, o.pm,
           count(*)::int AS orders,
           COALESCE(SUM(o.total), 0) AS total,
           COALESCE(SUM(o.vat), 0) AS vat,
           COALESCE(SUM(o.net), 0) AS net,
           COALESCE(SUM(${PRODUCT_NET}), 0) AS product_net,
           COALESCE(SUM(o.net - (${PRODUCT_NET})), 0) AS fees_net,
           count(*) FILTER (WHERE o.lines_qty IS NULL)::int AS without_lines,
           COALESCE(SUM(o.net) FILTER (WHERE o.lines_qty IS NULL), 0) AS net_without_lines
      FROM o
     GROUP BY o.day, o.outcome, o.pm
  `);

  const adSpend = await actualAdSpend(acct, from, to);
  const extraCosts = costSpendByDay(
    await extraCostsInRange(from, to, acct),
    from,
    to,
    todayIso(),
    await brandUsdToSar(acct),
  );
  const adLinkRows = await db
    .select({
      libraryProductId: storeProductAdLinks.libraryProductId,
      storeProductId: storeProductAdLinks.storeProductId,
      storeProductName: storeProducts.name,
      sharePct: storeProductAdLinks.sharePct,
    })
    .from(storeProductAdLinks)
    .innerJoin(storeProducts, eq(storeProducts.id, storeProductAdLinks.storeProductId))
    .where(eq(storeProductAdLinks.accountId, acct));
  const adLinks = adLinkRows.map((l) => ({ ...l, sharePct: l.sharePct === null ? null : Number(l.sharePct) }));
  const planLinkRows = await db
    .select({ storeProductId: storeProducts.id, planProductId: storeProducts.planProductId })
    .from(storeProducts)
    .where(and(eq(storeProducts.accountId, acct), sql`${storeProducts.planProductId} IS NOT NULL`));
  const planLinks = planLinkRows.map((r) => ({ storeProductId: r.storeProductId, planProductId: r.planProductId! }));

  const lines: LineFact[] = lineRows.map((r) => ({
    productKey: String(r.k),
    productKeys: Array.isArray(r.ks) ? r.ks.map(String) : [String(r.k)],
    name: r.name === null ? null : String(r.name),
    storeProductId: r.pid === null ? null : String(r.pid),
    storeProductName: r.pname === null ? null : String(r.pname),
    quantity: num(r.q),
    bracket: num(r.bracket),
    paidInclVat: num(r.paid),
    day: String(r.day).slice(0, 10),
    outcome: String(r.outcome) as Outcome,
    paymentMethod: String(r.pm),
    lines: num(r.lines),
    units: num(r.units),
    revenue: num(r.revenue),
    cogs: num(r.cogs),
    uncostedUnits: num(r.uncosted),
  }));
  const orders: OrderFact[] = orderRows.map((r) => {
    const netWithoutLines = num(r.net_without_lines);
    return {
      day: String(r.day).slice(0, 10),
      outcome: String(r.outcome) as Outcome,
      paymentMethod: String(r.pm),
      orders: num(r.orders),
      totalInclVat: num(r.total),
      vat: num(r.vat),
      net: num(r.net),
      productNet: num(r.product_net),
      feesNet: num(r.fees_net),
      ordersWithoutLines: num(r.without_lines),
      netWithoutLines,
    };
  });
  return { from, to, lines, orders, adSpend, extraCosts, adLinks, adShareMode: adShareMode ?? (await brandAdShareMode(acct)), planLinks };
}

/** How the brand shares ad spend over its products on Results. */
export async function brandAdShareMode(acct: string): Promise<AdShareMode> {
  const [row] = await db.select({ mode: accounts.adShareMode }).from(accounts).where(eq(accounts.id, acct));
  return row?.mode ?? "revenue";
}

/** Save it; returns what it was, and the brand's name for the audit row. */
export async function writeAdShareMode(acct: string, mode: AdShareMode): Promise<{ from: AdShareMode; name: string | null }> {
  const [before] = await db.select({ mode: accounts.adShareMode, name: accounts.name }).from(accounts).where(eq(accounts.id, acct));
  await db.update(accounts).set({ adShareMode: mode }).where(eq(accounts.id, acct));
  return { from: before?.mode ?? "revenue", name: before?.name ?? null };
}

/** Budget's extra costs as PLANNED (SAR per day, cancelled ones out), the days ahead included: what a Pricing plan reads. */
export async function plannedExtraDays(acct: string, from: string, to: string): Promise<ExtraDay[]> {
  const rate = await brandUsdToSar(acct);
  const costs = await extraCostsInRange(from, to, acct);
  if (costs.length === 0) return [];
  const { plan } = buildCostSeries({ costs, from, to, today: to, rate });
  return [...plan].map(([day, usd]) => ({ day, sar: usd * rate })).sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Pricing · Results: the range, the equal period before it, and what the
 * brand had planned — read once, worked out by `results`. Null without a
 * live setup (the module makes one the first time it is opened).
 *
 * `compare: false` skips the period before (half the reads): Home and the
 * alerts show no change against it. `brand` as in `budgetPacingSeries`.
 */
export async function pricingResults(
  from: string,
  to: string,
  against: PlanAgainst,
  { brand, compare = true }: { brand?: string; compare?: boolean } = {},
) {
  const acct = brand ?? (await getActiveAccountId());
  const live = (await listVersions(acct)).find((v) => v.liveSince);
  if (!live) return null;
  const periods: LivePeriod[] = (await livePeriods(acct, from)).map((p) => ({ from: p.from, name: p.name, data: p.open ? live.data : p.data }));
  const setups = against === "now" ? [live.data] : periods.map((p) => p.data);
  const dates = setups.flatMap((d) => {
    const plan = planOf(d);
    const on = plan && planDates(plan);
    return on ? [on.from, on.to] : [];
  });
  const extras =
    dates.length > 0
      ? await plannedExtraDays(acct, dates.reduce((a, b) => (a < b ? a : b)), dates.reduce((a, b) => (a > b ? a : b)))
      : [];
  const facts = await actualFacts(from, to, undefined, acct);
  const before = prevPeriod(from, to);
  const prev = compare
    ? await actualFacts(before.from, before.to, facts.adShareMode, acct)
    : // Its ad spend stays: it is how a range nobody uploaded ads for is told from a brand that doesn't advertise.
      { ...facts, ...before, lines: [], orders: [], adSpend: await actualAdSpend(acct, before.from, before.to), extraCosts: [] };
  const out = results({ facts, prev, live: live.data, liveName: live.name, periods, against, extras, today: todayIso() });
  return { ...out, live };
}

/**
 * Ad spend (USD) per Library product over the range — RAW like every Budget
 * actual (no exclusion filter: money spent is spent), every platform. The
 * product is the creative's (`creatives.product_id` is NOT NULL).
 */
async function actualAdSpend(acct: string, from: string, to: string): Promise<AdSpendFact[]> {
  const rows = await db
    .select({
      productId: creatives.productId,
      productName: products.name,
      day: performanceRecords.date,
      spend: sql<string>`COALESCE(SUM(${performanceRecords.spend}), 0)`,
    })
    .from(performanceRecords)
    .innerJoin(creatives, eq(creatives.id, performanceRecords.creativeId))
    .innerJoin(products, eq(products.id, creatives.productId))
    .where(
      and(
        eq(performanceRecords.accountId, acct),
        gte(performanceRecords.date, from),
        lte(performanceRecords.date, to),
      ),
    )
    .groupBy(creatives.productId, products.name, performanceRecords.date);
  return rows.map((r) => ({ productId: r.productId, productName: r.productName, day: String(r.day).slice(0, 10), spendUsd: Number(r.spend) }));
}

/** One advertised (Library) product on the Ad costs view. */
export interface AdCostRow {
  id: string;
  name: string;
  archived: boolean;
  /** USD, raw (every platform, nothing excluded). */
  spendUsd: number;
  /**
   * Whose spend it is: typed percentages, by net revenue, tied by the name
   * alone (no list saved yet), or nobody's.
   */
  by: "typed" | "revenue" | "name" | "none";
  /** `pct` only when typed; a name-tied part can be an Unassigned SKU (`storeProductId` null). */
  parts: Array<{ storeProductId: string | null; name: string; pct: number | null; netRevenue: number }>;
}

export interface AdCosts {
  from: string;
  to: string;
  /** Whether Results reads this list ("ads"), or shares every riyal by revenue. */
  mode: AdShareMode;
  rows: AdCostRow[];
  /** Every store product with its net revenue in the range (SAR): what an edit shares by. */
  products: Array<{ id: string; name: string; netRevenue: number }>;
}

/**
 * Store → Products → Ad costs (2026-12-24): every advertised product with
 * spend or a saved list over the 30 days to `today`, and the store products
 * its spend is charged to — read off Pricing's own CML computation
 * (`computeActual`), so the view can't disagree with it. The name tie needs a
 * Pricing setup: the live one.
 */
export async function adCosts(sources: readonly AdSourceRow[], today: string): Promise<AdCosts> {
  const acct = await getActiveAccountId();
  const from = addDays(today, -29);
  // This view IS the Advertising way, whichever one Results uses.
  const facts = await actualFacts(from, today, "ads");
  const setups = await listVersions(acct);
  const version = (setups.find((v) => v.liveSince) ?? setups[0])?.data ?? withBrandSettings(blankVersionData(), await brandSettings(acct));
  const actual = computeActual(facts, version, null);
  const revenue = new Map(actual.products.map((p) => [p.key, p.revenue]));
  const byName = new Map(actual.adSharing.filter((s) => s.by === "name").map((s) => [s.productId, s]));
  const options = await storeProductOptions();
  const known = new Set(options.map((o) => o.id));
  const links = new Map<string, typeof facts.adLinks>();
  for (const l of facts.adLinks) links.set(l.libraryProductId, [...(links.get(l.libraryProductId) ?? []), l]);
  const rows = sources.flatMap((s): AdCostRow[] => {
    const own = links.get(s.id) ?? [];
    if (own.length === 0 && s.spend30Usd <= 0) return [];
    const base = { id: s.id, name: s.name, archived: s.archived, spendUsd: s.spend30Usd };
    if (own.length > 0) {
      const typed = isTyped(own.map((l) => ({ id: l.storeProductId, pct: l.sharePct })));
      const parts = own.map((l) => ({
        storeProductId: l.storeProductId,
        name: l.storeProductName,
        pct: typed ? l.sharePct : null,
        netRevenue: revenue.get(l.storeProductId) ?? 0,
      }));
      return [{ ...base, by: typed ? "typed" : "revenue", parts }];
    }
    const tied = byName.get(s.id);
    if (!tied) return [{ ...base, by: "none", parts: [] }];
    const parts = tied.parts.map((p) => ({
      storeProductId: known.has(p.key) ? p.key : null,
      name: p.name,
      pct: null,
      netRevenue: revenue.get(p.key) ?? 0,
    }));
    return [{ ...base, by: "name", parts }];
  });
  return { from, to: today, mode: await brandAdShareMode(acct), rows, products: options.map((o) => ({ ...o, netRevenue: revenue.get(o.id) ?? 0 })) };
}
