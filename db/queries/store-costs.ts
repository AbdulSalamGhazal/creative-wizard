import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { storeOrderItems, storeOrders, storeProductCosts, users } from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { beforeVat } from "@/store/vat";

/**
 * Product costs (COGS) for the Store module — account-scoped. A cost is
 * keyed by a PRODUCT or by one of its colours (2026-12-02, user decision:
 * "the variants should be grouped"):
 *   · the product's cost is keyed by its Salla NAME — every colour (SKU) of
 *     a product shares the name, and a line with no SKU was always keyed by
 *     its name, so one key covers both;
 *   · a colour's own cost is keyed by its SKU, and WINS over the product's.
 * The cost of a line is the cost IN FORCE on its order's date: the row with
 * the latest `effective_from` on or before it — the colour's, else the
 * product's.
 */

/** The product key of an order line (SQL): its SKU, or its name when Salla sent none. */
export const lineProductKey: SQL = sql`COALESCE(${storeOrderItems.sku}, ${storeOrderItems.name})`;

/** The cost in force for `key` on the line's order day (SQL scalar), or NULL. */
const costInForce = (key: SQL) => sql`(
  SELECT c.unit_cost_sar FROM ${storeProductCosts} c
  WHERE c.account_id = ${storeOrderItems.accountId}
    AND c.product_key = ${key}
    AND c.effective_from <= ${storeOrders.orderDate}
  ORDER BY c.effective_from DESC
  LIMIT 1
)`;

/**
 * The unit cost in force for a line, given the alias-free columns of
 * `store_order_items` and `store_orders` in scope: its colour's (SKU) cost,
 * else its product's (name). NULL = no cost entered on or before that day.
 */
export const lineUnitCost: SQL = sql`COALESCE(${costInForce(sql`${storeOrderItems.sku}`)}, ${costInForce(sql`${storeOrderItems.name}`)})`;

/** One colour (SKU) of a product. */
export interface StoreVariantRow {
  sku: string;
  units30: number;
  /** The colour's OWN cost in force today (null = it uses the product's). */
  ownCost: number | null;
  ownFrom: string | null;
}

/** A product: every colour (SKU) of one Salla product name. */
export interface StoreProductRow {
  /** The product's cost key: its Salla name (or the SKU when Salla sent no name). */
  productKey: string;
  name: string | null;
  /** Its colours, most sold first (empty for a product sold without SKUs). */
  variants: StoreVariantRow[];
  /** Units sold in the last 30 days (every order counts). */
  units30: number;
  /** Line totals before VAT over the last 30 days, SAR. */
  salesBeforeVat30: number;
  /** The PRODUCT's cost in force today, or null. */
  currentCost: number | null;
  currentFrom: string | null;
  /** Colours left with no cost at all (neither their own nor the product's). */
  uncostedVariants: number;
}

/**
 * Every product the brand's orders have carried — colours folded by Salla
 * name — most sold (30 days) first, with the product's cost in force today
 * and each colour's own. One GROUP BY over the brand's lines.
 */
export async function listStoreProducts(today: string): Promise<StoreProductRow[]> {
  const acct = await getActiveAccountId();
  const since = sql`(${today}::date - 29)`;
  const productKeySql = sql`COALESCE(${storeOrderItems.name}, ${storeOrderItems.sku})`;
  const rows = await db
    .select({
      productKey: sql<string>`${productKeySql}`,
      hasName: sql<boolean>`bool_or(${storeOrderItems.name} IS NOT NULL)`,
      sku: storeOrderItems.sku,
      units30: sql<number>`COALESCE(SUM(${storeOrderItems.quantity}) FILTER (WHERE ${storeOrders.orderDate} >= ${since}), 0)::int`,
      sales30: sql<string>`COALESCE(SUM(${storeOrderItems.lineTotalSar}) FILTER (WHERE ${storeOrders.orderDate} >= ${since}), 0)`,
    })
    .from(storeOrderItems)
    .innerJoin(storeOrders, eq(storeOrders.id, storeOrderItems.storeOrderId))
    .where(and(eq(storeOrderItems.accountId, acct), sql`${productKeySql} IS NOT NULL`))
    .groupBy(productKeySql, storeOrderItems.sku);

  const costs = await db
    .selectDistinctOn([storeProductCosts.productKey], {
      productKey: storeProductCosts.productKey,
      unitCost: storeProductCosts.unitCostSar,
      from: storeProductCosts.effectiveFrom,
    })
    .from(storeProductCosts)
    .where(and(eq(storeProductCosts.accountId, acct), sql`${storeProductCosts.effectiveFrom} <= ${today}`))
    .orderBy(storeProductCosts.productKey, desc(storeProductCosts.effectiveFrom));
  const costOf = new Map(costs.map((c) => [c.productKey, c]));

  const byProduct = new Map<string, { units30: number; sales30: number; variants: StoreVariantRow[]; hasName: boolean }>();
  for (const r of rows) {
    const p = byProduct.get(r.productKey) ?? { units30: 0, sales30: 0, variants: [], hasName: false };
    p.hasName ||= r.hasName;
    p.units30 += r.units30;
    p.sales30 += Number(r.sales30);
    if (r.sku && r.hasName) {
      const own = costOf.get(r.sku);
      p.variants.push({ sku: r.sku, units30: r.units30, ownCost: own ? Number(own.unitCost) : null, ownFrom: own?.from ?? null });
    }
    byProduct.set(r.productKey, p);
  }

  return [...byProduct.entries()]
    .map(([productKey, p]) => {
      const c = costOf.get(productKey);
      const currentCost = c ? Number(c.unitCost) : null;
      p.variants.sort((a, b) => b.units30 - a.units30 || a.sku.localeCompare(b.sku));
      return {
        productKey,
        name: p.hasName ? productKey : null,
        variants: p.variants,
        units30: p.units30,
        salesBeforeVat30: beforeVat(p.sales30),
        currentCost,
        currentFrom: c?.from ?? null,
        uncostedVariants:
          currentCost !== null ? 0 : p.variants.length === 0 ? 1 : p.variants.filter((v) => v.ownCost === null).length,
      };
    })
    .sort((a, b) => b.units30 - a.units30 || a.productKey.localeCompare(b.productKey));
}

export interface StoreCostRow {
  id: string;
  productKey: string;
  unitCost: number;
  effectiveFrom: string;
  createdBy: string | null;
  createdAt: string;
}

/** Every cost row of the brand (each product's history), newest first per product. */
export async function listStoreProductCosts(): Promise<StoreCostRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: storeProductCosts.id,
      productKey: storeProductCosts.productKey,
      unitCost: storeProductCosts.unitCostSar,
      effectiveFrom: storeProductCosts.effectiveFrom,
      createdBy: users.name,
      createdAt: storeProductCosts.createdAt,
    })
    .from(storeProductCosts)
    .leftJoin(users, eq(users.id, storeProductCosts.createdByUserId))
    .where(eq(storeProductCosts.accountId, acct))
    .orderBy(asc(storeProductCosts.productKey), desc(storeProductCosts.effectiveFrom));
  return rows.map((r) => ({
    ...r,
    unitCost: Number(r.unitCost),
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Upsert a cost from a day (same product + day replaces its cost). */
export async function upsertStoreProductCost(row: {
  accountId: string;
  productKey: string;
  unitCost: string;
  effectiveFrom: string;
  userId: string;
}): Promise<void> {
  await db
    .insert(storeProductCosts)
    .values({
      accountId: row.accountId,
      productKey: row.productKey,
      unitCostSar: row.unitCost,
      effectiveFrom: row.effectiveFrom,
      createdByUserId: row.userId,
    })
    .onConflictDoUpdate({
      target: [storeProductCosts.accountId, storeProductCosts.productKey, storeProductCosts.effectiveFrom],
      set: { unitCostSar: row.unitCost, createdByUserId: row.userId, createdAt: new Date() },
    });
}

/** Delete one cost row of the brand. Returns what was deleted (for the audit), or null. */
export async function deleteStoreProductCost(
  accountId: string,
  id: string,
): Promise<{ productKey: string; effectiveFrom: string } | null> {
  const [gone] = await db
    .delete(storeProductCosts)
    .where(and(eq(storeProductCosts.accountId, accountId), eq(storeProductCosts.id, id)))
    .returning({ productKey: storeProductCosts.productKey, effectiveFrom: storeProductCosts.effectiveFrom });
  return gone ?? null;
}

/** Does the brand have any order line at all? (cheap probe for the empty state) */
export async function brandHasOrderLines(): Promise<boolean> {
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({ id: storeOrderItems.id })
    .from(storeOrderItems)
    .where(eq(storeOrderItems.accountId, acct))
    .limit(1);
  return row !== undefined;
}

