import { and, desc, eq, inArray, isNotNull, isNull, not, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  creatives,
  performanceRecords,
  products as libraryProducts,
  storeOrderItems,
  storeOrders,
  storeProductAdLinks,
  storeProductCosts,
  storeProducts,
  storeProductSkus,
} from "@/db/schema";
import { libraryProductOf, nameLibraryProduct } from "@/db/queries/products";
import { getActiveAccountId } from "@/lib/tenant";
import { beforeVat } from "@/store/vat";
import { normalizeName } from "@/price-structure/actual/buckets";

/**
 * The brand's PRODUCTS and their costs (COGS) — account-scoped (2026-12-02,
 * user decision: "a table whose unique key is the SKU; I identify the product
 * by its SKU and add the cost to it").
 *
 *   · `store_products` is the user's list; `store_product_skus` attaches each
 *     Salla SKU (the line key: SKU, or name when Salla sent none) to ONE product.
 *   · A cost is a product's (every SKU of it) or one SKU's own, which wins.
 *     The cost of a line is the cost IN FORCE on its order's date: the latest
 *     `effective_from` on or before it — the SKU's own, else its product's.
 *   · A SKU the list doesn't have yet joins the product whose SKUs carry the
 *     same Salla name (`attachNewSkus`, run as the feed writes lines), flagged
 *     `is_new`; a name nothing matches stays Unassigned until the user places it.
 */

/** The product key of an order line (SQL): its SKU, or its name when Salla sent none. */
export const lineProductKey: SQL = sql`COALESCE(${storeOrderItems.sku}, ${storeOrderItems.name})`;

/** The product a line's SKU is attached to (SQL scalar uuid), or NULL = Unassigned. */
export const lineStoreProductId: SQL = sql`(
  SELECT s.store_product_id FROM ${storeProductSkus} s
  WHERE s.account_id = ${storeOrderItems.accountId} AND s.sku = ${lineProductKey}
)`;

/**
 * The unit cost in force for a line, given the alias-free columns of
 * `store_order_items` and `store_orders` in scope: the SKU's own cost, else
 * its product's. NULL = no cost entered on or before that day.
 */
export const lineUnitCost: SQL = sql`COALESCE(
  (SELECT c.unit_cost_sar FROM ${storeProductCosts} c
    WHERE c.account_id = ${storeOrderItems.accountId}
      AND c.product_key = ${lineProductKey}
      AND c.effective_from <= ${storeOrders.orderDate}
    ORDER BY c.effective_from DESC LIMIT 1),
  (SELECT c.unit_cost_sar FROM ${storeProductCosts} c
    JOIN ${storeProductSkus} s ON s.store_product_id = c.store_product_id
    WHERE s.account_id = ${storeOrderItems.accountId}
      AND s.sku = ${lineProductKey}
      AND c.effective_from <= ${storeOrders.orderDate}
    ORDER BY c.effective_from DESC LIMIT 1)
)`;

/** One SKU of a product (or an Unassigned one). */
export interface StoreSkuRow {
  sku: string;
  /** The Salla name its lines carry. */
  sallaName: string | null;
  units30: number;
  salesBeforeVat30: number;
  /** Its OWN cost in force today (null = it uses the product's). */
  ownCost: number | null;
  ownFrom: string | null;
  /** Joined its product automatically and not confirmed yet. */
  isNew: boolean;
}

export interface StoreProductRow {
  id: string;
  name: string;
  skus: StoreSkuRow[];
  units30: number;
  salesBeforeVat30: number;
  /** The product's cost in force today, or null. */
  currentCost: number | null;
  currentFrom: string | null;
  /** SKUs with neither an own cost nor the product's. */
  uncostedSkus: number;
  newSkus: number;
  /** The Library products whose ad spend belongs to it ("Ads from", 2026-12-04). */
  adsFrom: Array<{ id: string; name: string }>;
  /** The Pricing product it counts toward in the plan ("Plan product", 2026-12-04), or null. */
  planProductId: string | null;
}

export interface StoreProductList {
  products: StoreProductRow[];
  /** SKUs in the orders that no product holds yet. */
  unassigned: StoreSkuRow[];
}

/**
 * The brand's products with their SKUs and today's costs, most sold (30
 * days) first, plus the SKUs no product holds. Two scans (line stats, the
 * list) and one cost read.
 */
export async function listStoreProducts(today: string): Promise<StoreProductList> {
  const acct = await getActiveAccountId();
  const since = sql`(${today}::date - 29)`;
  const stats = await db
    .select({
      sku: sql<string>`${lineProductKey}`,
      sallaName: sql<string | null>`MAX(${storeOrderItems.name})`,
      units30: sql<number>`COALESCE(SUM(${storeOrderItems.quantity}) FILTER (WHERE ${storeOrders.orderDate} >= ${since}), 0)::int`,
      sales30: sql<string>`COALESCE(SUM(${storeOrderItems.lineTotalSar}) FILTER (WHERE ${storeOrders.orderDate} >= ${since}), 0)`,
    })
    .from(storeOrderItems)
    .innerJoin(storeOrders, eq(storeOrders.id, storeOrderItems.storeOrderId))
    .where(and(eq(storeOrderItems.accountId, acct), sql`${lineProductKey} IS NOT NULL`))
    .groupBy(lineProductKey);
  const statOf = new Map(stats.map((s) => [s.sku, s]));

  const list = await db
    .select({
      id: storeProducts.id,
      name: storeProducts.name,
      planProductId: storeProducts.planProductId,
      sku: storeProductSkus.sku,
      sallaName: storeProductSkus.sallaName,
      isNew: storeProductSkus.isNew,
    })
    .from(storeProducts)
    .leftJoin(storeProductSkus, eq(storeProductSkus.storeProductId, storeProducts.id))
    .where(eq(storeProducts.accountId, acct));

  const costs = await db
    .select({
      productKey: storeProductCosts.productKey,
      productId: storeProductCosts.storeProductId,
      unitCost: storeProductCosts.unitCostSar,
      from: storeProductCosts.effectiveFrom,
    })
    .from(storeProductCosts)
    .where(and(eq(storeProductCosts.accountId, acct), sql`${storeProductCosts.effectiveFrom} <= ${today}`))
    .orderBy(desc(storeProductCosts.effectiveFrom));
  // Newest first, so the first one seen per key is the one in force today.
  const ownOf = new Map<string, { unitCost: number; from: string }>();
  const productCostOf = new Map<string, { unitCost: number; from: string }>();
  for (const c of costs) {
    const v = { unitCost: Number(c.unitCost), from: c.from };
    if (c.productKey !== null && !ownOf.has(c.productKey)) ownOf.set(c.productKey, v);
    if (c.productId !== null && !productCostOf.has(c.productId)) productCostOf.set(c.productId, v);
  }

  const skuRow = (sku: string, sallaName: string | null, isNew: boolean): StoreSkuRow => {
    const s = statOf.get(sku);
    const own = ownOf.get(sku);
    return {
      sku,
      sallaName: s?.sallaName ?? sallaName,
      units30: s?.units30 ?? 0,
      salesBeforeVat30: beforeVat(Number(s?.sales30 ?? 0)),
      ownCost: own?.unitCost ?? null,
      ownFrom: own?.from ?? null,
      isNew,
    };
  };

  const byId = new Map<string, StoreProductRow>();
  const held = new Set<string>();
  for (const r of list) {
    const p =
      byId.get(r.id) ??
      ({ id: r.id, name: r.name, skus: [], units30: 0, salesBeforeVat30: 0, currentCost: null, currentFrom: null, uncostedSkus: 0, newSkus: 0, adsFrom: [], planProductId: r.planProductId } satisfies StoreProductRow);
    if (r.sku !== null) {
      held.add(r.sku);
      p.skus.push(skuRow(r.sku, r.sallaName, r.isNew ?? false));
    }
    byId.set(r.id, p);
  }
  const products = [...byId.values()].map((p) => {
    const c = productCostOf.get(p.id);
    p.skus.sort((a, b) => b.units30 - a.units30 || a.sku.localeCompare(b.sku));
    p.units30 = p.skus.reduce((s, x) => s + x.units30, 0);
    p.salesBeforeVat30 = p.skus.reduce((s, x) => s + x.salesBeforeVat30, 0);
    p.currentCost = c?.unitCost ?? null;
    p.currentFrom = c?.from ?? null;
    p.uncostedSkus = p.currentCost !== null ? 0 : p.skus.filter((x) => x.ownCost === null).length;
    p.newSkus = p.skus.filter((x) => x.isNew).length;
    return p;
  });
  products.sort((a, b) => b.units30 - a.units30 || a.name.localeCompare(b.name));
  const unassigned = stats
    .filter((s) => !held.has(s.sku))
    .map((s) => skuRow(s.sku, s.sallaName, false))
    .sort((a, b) => b.units30 - a.units30 || a.sku.localeCompare(b.sku));
  const links = await db
    .select({ storeProductId: storeProductAdLinks.storeProductId, id: libraryProducts.id, name: libraryProducts.name })
    .from(storeProductAdLinks)
    .innerJoin(libraryProducts, eq(libraryProducts.id, storeProductAdLinks.libraryProductId))
    .where(eq(storeProductAdLinks.accountId, acct))
    .orderBy(libraryProducts.name);
  for (const l of links) byId.get(l.storeProductId)?.adsFrom.push({ id: l.id, name: l.name });
  return { products, unassigned };
}

/** A Library product as an ad source: its spend over the last 30 days and the store products it feeds. */
export interface AdSourceRow {
  id: string;
  name: string;
  archived: boolean;
  /** USD, raw (every platform, nothing excluded), the 30 days to today. */
  spend30Usd: number;
  linkedTo: string[];
  /** Its spend is shared by typed percentages (Ad costs view), not by sales. */
  typed: boolean;
}

/**
 * Every Library product of the brand as an ad source, most spend (30 days)
 * first — what the "Ads from" picker lists and what the page counts as not
 * linked yet.
 */
export async function listAdSources(today: string): Promise<AdSourceRow[]> {
  const acct = await getActiveAccountId();
  const since = sql`(${today}::date - 29)`;
  const rows = await db
    .select({
      id: libraryProducts.id,
      name: libraryProducts.name,
      status: libraryProducts.status,
      spend: sql<string>`COALESCE((
        SELECT SUM(pr.spend) FROM ${performanceRecords} pr
        JOIN ${creatives} c ON c.id = pr.creative_id
        WHERE pr.account_id = ${acct} AND c.product_id = "products"."id" AND pr.date >= ${since} AND pr.date <= ${today}
      ), 0)`,
    })
    .from(libraryProducts)
    .where(eq(libraryProducts.accountId, acct));
  const links = await db
    .select({ lib: storeProductAdLinks.libraryProductId, sp: storeProductAdLinks.storeProductId, pct: storeProductAdLinks.sharePct })
    .from(storeProductAdLinks)
    .where(eq(storeProductAdLinks.accountId, acct));
  const linkedTo = new Map<string, string[]>();
  for (const l of links) linkedTo.set(l.lib, [...(linkedTo.get(l.lib) ?? []), l.sp]);
  const typed = new Set(links.filter((l) => l.pct !== null).map((l) => l.lib));
  return rows
    .map((r) => ({ id: r.id, name: r.name, archived: r.status !== "active", spend30Usd: Number(r.spend), linkedTo: linkedTo.get(r.id) ?? [], typed: typed.has(r.id) }))
    .sort((a, b) => b.spend30Usd - a.spend30Usd || a.name.localeCompare(b.name));
}

// ── Writes (the actions check `config.store` first) ───────────────────────

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** What a cost is FOR: a product (every SKU) or one SKU's own. */
export type CostTarget = { productId: string } | { sku: string };

/** Upsert a cost from a day (same target + day replaces its cost). */
export async function upsertStoreProductCost(
  exec: Exec,
  row: { accountId: string; target: CostTarget; unitCost: string; effectiveFrom: string; userId: string },
): Promise<void> {
  const set = { unitCostSar: row.unitCost, createdByUserId: row.userId, createdAt: new Date() };
  if ("productId" in row.target) {
    await exec
      .insert(storeProductCosts)
      .values({
        accountId: row.accountId,
        storeProductId: row.target.productId,
        unitCostSar: row.unitCost,
        effectiveFrom: row.effectiveFrom,
        createdByUserId: row.userId,
      })
      .onConflictDoUpdate({
        target: [storeProductCosts.accountId, storeProductCosts.storeProductId, storeProductCosts.effectiveFrom],
        set,
      });
    return;
  }
  await exec
    .insert(storeProductCosts)
    .values({
      accountId: row.accountId,
      productKey: row.target.sku,
      unitCostSar: row.unitCost,
      effectiveFrom: row.effectiveFrom,
      createdByUserId: row.userId,
    })
    .onConflictDoUpdate({
      target: [storeProductCosts.accountId, storeProductCosts.productKey, storeProductCosts.effectiveFrom],
      set,
    });
}

/**
 * A cost typed on Store → Products applies to EVERY order, past and future
 * (user decision 2026-12-04: "always from the first order"): it is stored
 * from this day, earlier than any order, and replaces the target's history.
 */
export const ALL_ORDERS_FROM = "2000-01-01";

/**
 * Replace a product's or a SKU's cost: every row it had goes, and `unitCost`
 * (if not null) is stored from `ALL_ORDERS_FROM`. null clears it — a SKU then
 * falls back to its product's cost.
 */
export async function replaceStoreCost(exec: Exec, acct: string, target: CostTarget, unitCost: string | null, userId: string): Promise<void> {
  await exec
    .delete(storeProductCosts)
    .where(
      and(
        eq(storeProductCosts.accountId, acct),
        "productId" in target ? eq(storeProductCosts.storeProductId, target.productId) : eq(storeProductCosts.productKey, target.sku),
      ),
    );
  if (unitCost === null) return;
  await upsertStoreProductCost(exec, { accountId: acct, target, unitCost, effectiveFrom: ALL_ORDERS_FROM, userId });
}

/**
 * The cost file (2026-12-28): many SKUs' own costs in one go. Each REPLACES
 * that SKU's history and is stored from `ALL_ORDERS_FROM`, exactly like a
 * typed cost — batched, so a 2,000-row file is a handful of statements.
 */
export async function replaceSkuCosts(
  exec: Exec,
  acct: string,
  entries: readonly { sku: string; unitCost: string }[],
  userId: string,
): Promise<void> {
  const CHUNK = 500;
  for (let i = 0; i < entries.length; i += CHUNK) {
    const part = entries.slice(i, i + CHUNK);
    await exec
      .delete(storeProductCosts)
      .where(and(eq(storeProductCosts.accountId, acct), inArray(storeProductCosts.productKey, part.map((e) => e.sku))));
    await exec.insert(storeProductCosts).values(
      part.map((e) => ({ accountId: acct, productKey: e.sku, unitCostSar: e.unitCost, effectiveFrom: ALL_ORDERS_FROM, createdByUserId: userId })),
    );
  }
}

/** A cost saved for a SKU nobody ordered yet. */
export interface WaitingCostRow {
  sku: string;
  unitCost: number;
  /** When it was saved (ISO timestamp). */
  since: string;
}

/**
 * WAITING costs (2026-12-28): a SKU's own cost whose SKU no order line
 * carries and no product holds. Nothing "refills" them — `lineUnitCost` looks
 * a line's cost up by this same text, so the cost is in force the moment the
 * SKU's first line is written, and the row simply leaves this list. One row
 * per SKU (the cost in force today). The two NOT EXISTS probe
 * `store_order_items_account_sku_idx` (a key is the SKU, or the name when the
 * SKU is NULL) and `store_product_skus_account_sku_idx`.
 */
export async function listWaitingCosts(today: string, account?: string): Promise<WaitingCostRow[]> {
  const acct = account ?? (await getActiveAccountId());
  const rows = await db
    .selectDistinctOn([storeProductCosts.productKey], {
      sku: sql<string>`${storeProductCosts.productKey}`,
      unitCost: storeProductCosts.unitCostSar,
      since: storeProductCosts.createdAt,
    })
    .from(storeProductCosts)
    .where(
      and(
        eq(storeProductCosts.accountId, acct),
        isNotNull(storeProductCosts.productKey),
        sql`${storeProductCosts.effectiveFrom} <= ${today}`,
        sql`NOT EXISTS (SELECT 1 FROM ${storeOrderItems} WHERE ${storeOrderItems.accountId} = ${storeProductCosts.accountId} AND ${storeOrderItems.sku} = ${storeProductCosts.productKey})`,
        sql`NOT EXISTS (SELECT 1 FROM ${storeOrderItems} WHERE ${storeOrderItems.accountId} = ${storeProductCosts.accountId} AND ${storeOrderItems.sku} IS NULL AND ${storeOrderItems.name} = ${storeProductCosts.productKey})`,
        sql`NOT EXISTS (SELECT 1 FROM ${storeProductSkus} WHERE ${storeProductSkus.accountId} = ${storeProductCosts.accountId} AND ${storeProductSkus.sku} = ${storeProductCosts.productKey})`,
      ),
    )
    .orderBy(storeProductCosts.productKey, desc(storeProductCosts.effectiveFrom));
  return rows.map((r) => ({ sku: r.sku, unitCost: Number(r.unitCost), since: r.since.toISOString() }));
}

/** The brand's product by id, or null (tenancy rule 4: re-validate a caller's id). */
export async function storeProductInAccount(exec: Exec, acct: string, id: string): Promise<{ id: string; name: string } | null> {
  const [row] = await exec
    .select({ id: storeProducts.id, name: storeProducts.name })
    .from(storeProducts)
    .where(and(eq(storeProducts.accountId, acct), eq(storeProducts.id, id)));
  return row ?? null;
}

/** The brand's product of this name (exact), or null. */
export async function storeProductByName(exec: Exec, acct: string, name: string): Promise<{ id: string; name: string } | null> {
  const [row] = await exec
    .select({ id: storeProducts.id, name: storeProducts.name })
    .from(storeProducts)
    .where(and(eq(storeProducts.accountId, acct), eq(storeProducts.name, name)));
  return row ?? null;
}

/** Create a product, or return the existing one of that exact name. */
export async function ensureStoreProduct(exec: Exec, acct: string, name: string): Promise<{ id: string; name: string; created: boolean }> {
  const existing = await storeProductByName(exec, acct, name);
  if (existing) return { ...existing, created: false };
  const [row] = await exec
    .insert(storeProducts)
    .values({ accountId: acct, name })
    .returning({ id: storeProducts.id, name: storeProducts.name });
  return { ...row!, created: true };
}

/**
 * Rename a product. The Library product picked from it takes the name too
 * (2026-12-24: products are named here only), so another Library product
 * already called that refuses it, like another store product does. Run it in a
 * transaction: a refusal from the Library must leave the store name alone.
 */
export async function renameStoreProduct(exec: Exec, acct: string, id: string, name: string): Promise<"ok" | "store" | "library"> {
  const clash = await storeProductByName(exec, acct, name);
  if (clash && clash.id !== id) return "store";
  const lib = await libraryProductOf(exec, acct, id);
  if (lib && lib.name !== name && (await nameLibraryProduct(exec, acct, lib.id, name)) === "taken") return "library";
  await exec
    .update(storeProducts)
    .set({ name, updatedAt: sql`now()` })
    .where(and(eq(storeProducts.accountId, acct), eq(storeProducts.id, id)));
  return "ok";
}

/**
 * Attach SKUs to a product (moving them from wherever they were): the user's
 * own placement, so they are no longer "new". A SKU the brand never sold is
 * attached all the same (its orders may still be on the way).
 */
export async function attachSkus(exec: Exec, acct: string, productId: string, skus: readonly string[]): Promise<void> {
  if (skus.length === 0) return;
  await exec
    .insert(storeProductSkus)
    .values(skus.map((sku) => ({ accountId: acct, sku, storeProductId: productId, isNew: false })))
    .onConflictDoUpdate({
      target: [storeProductSkus.accountId, storeProductSkus.sku],
      set: { storeProductId: productId, isNew: false },
    });
}

/** Confirm SKUs where they are (clears "new"). */
export async function confirmSkus(exec: Exec, acct: string, skus: readonly string[]): Promise<void> {
  if (skus.length === 0) return;
  await exec
    .update(storeProductSkus)
    .set({ isNew: false })
    .where(and(eq(storeProductSkus.accountId, acct), inArray(storeProductSkus.sku, [...skus])));
}

/** Detach SKUs back to Unassigned. */
export async function detachSkus(exec: Exec, acct: string, skus: readonly string[]): Promise<void> {
  if (skus.length === 0) return;
  await exec.delete(storeProductSkus).where(and(eq(storeProductSkus.accountId, acct), inArray(storeProductSkus.sku, [...skus])));
}

/**
 * Merge `fromId` into `intoId`: its SKUs move; its cost history moves too
 * unless the target already has a cost that day (the target's wins). Its ads
 * come along (2026-12-24): an advertised product shared with both now gives
 * the target both typed shares. So does the Library product picked from it,
 * unless the target has one of its own (then it keeps its own name, unpicked),
 * and its "Plan product" where the target has none. Then the emptied product
 * goes.
 */
export async function mergeStoreProducts(
  exec: Exec,
  acct: string,
  fromId: string,
  intoId: string,
  /** The Pricing product picked from `fromId`, when none is picked from `intoId`: the target counts toward it now. */
  heirPlanProductId: string | null = null,
): Promise<void> {
  await exec
    .update(storeProductSkus)
    .set({ storeProductId: intoId })
    .where(and(eq(storeProductSkus.accountId, acct), eq(storeProductSkus.storeProductId, fromId)));
  await exec.execute(sql`
    UPDATE ${storeProductCosts} c SET store_product_id = ${intoId}
     WHERE c.account_id = ${acct} AND c.store_product_id = ${fromId}
       AND NOT EXISTS (SELECT 1 FROM ${storeProductCosts} t
                        WHERE t.account_id = ${acct} AND t.store_product_id = ${intoId}
                          AND t.effective_from = c.effective_from)`);
  await exec.execute(sql`
    UPDATE ${storeProductAdLinks} t SET share_pct = t.share_pct + f.share_pct
      FROM ${storeProductAdLinks} f
     WHERE t.account_id = ${acct} AND t.store_product_id = ${intoId}
       AND f.account_id = ${acct} AND f.store_product_id = ${fromId}
       AND f.library_product_id = t.library_product_id`);
  await exec.execute(sql`
    UPDATE ${storeProductAdLinks} f SET store_product_id = ${intoId}
     WHERE f.account_id = ${acct} AND f.store_product_id = ${fromId}
       AND NOT EXISTS (SELECT 1 FROM ${storeProductAdLinks} t
                        WHERE t.account_id = ${acct} AND t.store_product_id = ${intoId}
                          AND t.library_product_id = f.library_product_id)`);
  const lib = await libraryProductOf(exec, acct, fromId);
  if (lib && !(await libraryProductOf(exec, acct, intoId))) {
    const into = await storeProductInAccount(exec, acct, intoId);
    const named = into !== null && (await nameLibraryProduct(exec, acct, lib.id, into.name)) !== "taken";
    if (named) await exec.update(libraryProducts).set({ storeProductId: intoId }).where(eq(libraryProducts.id, lib.id));
  }
  await exec.execute(sql`
    UPDATE ${storeProducts} t SET plan_product_id = COALESCE(${heirPlanProductId}::varchar, f.plan_product_id)
      FROM ${storeProducts} f
     WHERE t.account_id = ${acct} AND t.id = ${intoId} AND f.account_id = ${acct} AND f.id = ${fromId}
       AND t.plan_product_id IS NULL`);
  await exec.delete(storeProducts).where(and(eq(storeProducts.accountId, acct), eq(storeProducts.id, fromId)));
}

/** Delete a product that holds no SKU (its costs go with it). False when it still holds SKUs. */
export async function deleteEmptyStoreProduct(exec: Exec, acct: string, id: string): Promise<boolean> {
  const [held] = await exec
    .select({ n: sql<number>`count(*)::int` })
    .from(storeProductSkus)
    .where(and(eq(storeProductSkus.accountId, acct), eq(storeProductSkus.storeProductId, id)));
  if ((held?.n ?? 0) > 0) return false;
  await exec.delete(storeProducts).where(and(eq(storeProducts.accountId, acct), eq(storeProducts.id, id)));
  return true;
}

/**
 * SKUs the feed just wrote FOR THE FIRST TIME: each joins the product whose
 * SKUs carry the same Salla name (normalised — `normalizeName`), marked
 * `is_new`; a name nothing matches stays Unassigned. Runs inside the feed's
 * own transaction (`exec`) for the orders it just wrote.
 *
 * "First time" is what keeps the user's list theirs: a SKU that already had a
 * line — in another order (`seenElsewhere`) or in these orders before this
 * write replaced their lines (`priorKeys`, read by the caller BEFORE the
 * delete) — was seen before, so wherever it is now (Unassigned included) is
 * where the user left it. Without this, "Move to Unassigned" was undone by
 * the next feed write of a matching name.
 */
export async function attachNewSkus(
  exec: Exec,
  written: { accountIds: readonly string[]; orderIds: readonly string[]; priorKeys: ReadonlySet<string> },
): Promise<number> {
  const { accountIds, orderIds, priorKeys } = written;
  if (accountIds.length === 0 || orderIds.length === 0) return 0;
  // The written orders' unattached keys — read by order id, never the brand's
  // whole history of unassigned lines (audit, 2026-12-05: every webhook
  // regrouped all of them).
  const writtenKeys = await exec
    .select({
      accountId: storeOrderItems.accountId,
      sku: sql<string>`${lineProductKey}`,
      name: sql<string | null>`MAX(${storeOrderItems.name})`,
    })
    .from(storeOrderItems)
    .leftJoin(
      storeProductSkus,
      and(eq(storeProductSkus.accountId, storeOrderItems.accountId), eq(storeProductSkus.sku, lineProductKey)),
    )
    .where(
      and(
        inArray(storeOrderItems.storeOrderId, [...orderIds]),
        isNull(storeProductSkus.id),
        sql`${lineProductKey} IS NOT NULL`,
      ),
    )
    .groupBy(storeOrderItems.accountId, lineProductKey);
  const candidates = writtenKeys.filter((w) => !priorKeys.has(skuSightingKey(w.accountId, w.sku)));
  if (candidates.length === 0) return 0;
  // A first sighting only: which of those keys another order already carries.
  // Both arms probe `store_order_items_account_sku_idx` (a key is its SKU, or
  // its name when the SKU is NULL).
  const keys = [...new Set(candidates.map((c) => c.sku))];
  const elsewhere = await exec
    .selectDistinct({ accountId: storeOrderItems.accountId, key: sql<string>`${lineProductKey}` })
    .from(storeOrderItems)
    .where(
      and(
        inArray(storeOrderItems.accountId, [...accountIds]),
        not(inArray(storeOrderItems.storeOrderId, [...orderIds])),
        or(
          inArray(storeOrderItems.sku, keys),
          and(isNull(storeOrderItems.sku), inArray(storeOrderItems.name, keys)),
        ),
      ),
    );
  const seenBefore = new Set(elsewhere.map((e) => skuSightingKey(e.accountId, e.key)));
  const fresh = candidates.filter((c) => !seenBefore.has(skuSightingKey(c.accountId, c.sku)));
  if (fresh.length === 0) return 0;
  const known = await exec
    .select({
      accountId: storeProductSkus.accountId,
      productId: storeProductSkus.storeProductId,
      sallaName: storeProductSkus.sallaName,
      productName: storeProducts.name,
    })
    .from(storeProductSkus)
    .innerJoin(storeProducts, eq(storeProducts.id, storeProductSkus.storeProductId))
    .where(inArray(storeProductSkus.accountId, [...accountIds]));
  const productOf = new Map<string, string>();
  for (const k of known) {
    for (const n of [k.sallaName, k.productName]) {
      const key = `${k.accountId}\u0001${normalizeName(n)}`;
      if (normalizeName(n) && !productOf.has(key)) productOf.set(key, k.productId);
    }
  }
  const rows = fresh.flatMap((f) => {
    const productId = productOf.get(`${f.accountId}\u0001${normalizeName(f.name ?? f.sku)}`);
    return productId ? [{ accountId: f.accountId, sku: f.sku, storeProductId: productId, sallaName: f.name, isNew: true }] : [];
  });
  if (rows.length === 0) return 0;
  await exec.insert(storeProductSkus).values(rows).onConflictDoNothing();
  return rows.length;
}

/** One (brand, line key) — how the feed names a SKU it has seen before. */
export function skuSightingKey(accountId: string, key: string): string {
  return `${accountId}\u0001${key}`;
}

/** The line keys these orders carry right now — read before their lines are replaced. */
export async function lineKeysOfOrders(exec: Exec, orderIds: readonly string[]): Promise<Set<string>> {
  if (orderIds.length === 0) return new Set();
  const rows = await exec
    .selectDistinct({ accountId: storeOrderItems.accountId, key: sql<string | null>`${lineProductKey}` })
    .from(storeOrderItems)
    .where(inArray(storeOrderItems.storeOrderId, [...orderIds]));
  return new Set(rows.flatMap((r) => (r.key === null ? [] : [skuSightingKey(r.accountId, r.key)])));
}

/** Set (or clear) the Pricing product a store product counts toward in the plan. */
export async function setPlanProduct(exec: Exec, acct: string, storeProductId: string, planProductId: string | null): Promise<void> {
  await exec
    .update(storeProducts)
    .set({ planProductId, updatedAt: sql`now()` })
    .where(and(eq(storeProducts.accountId, acct), eq(storeProducts.id, storeProductId)));
}

/**
 * Replace a store product's "Ads from" list. A Library product whose set of
 * store products changes here goes back to sharing by revenue: its typed
 * percentages no longer add to 100. The ones left alone keep theirs.
 */
export async function setAdLinks(exec: Exec, acct: string, storeProductId: string, libraryProductIds: readonly string[]): Promise<void> {
  const before = await exec
    .select({ lib: storeProductAdLinks.libraryProductId })
    .from(storeProductAdLinks)
    .where(and(eq(storeProductAdLinks.accountId, acct), eq(storeProductAdLinks.storeProductId, storeProductId)));
  const had = new Set(before.map((b) => b.lib));
  const want = new Set(libraryProductIds);
  const gone = [...had].filter((id) => !want.has(id));
  const added = [...want].filter((id) => !had.has(id));
  if (gone.length > 0) {
    await exec
      .delete(storeProductAdLinks)
      .where(
        and(
          eq(storeProductAdLinks.accountId, acct),
          eq(storeProductAdLinks.storeProductId, storeProductId),
          inArray(storeProductAdLinks.libraryProductId, gone),
        ),
      );
  }
  if (added.length > 0) {
    await exec
      .insert(storeProductAdLinks)
      .values(added.map((libraryProductId) => ({ accountId: acct, storeProductId, libraryProductId })))
      .onConflictDoNothing();
  }
  const changed = [...gone, ...added];
  if (changed.length === 0) return;
  await exec
    .update(storeProductAdLinks)
    .set({ sharePct: null })
    .where(
      and(
        eq(storeProductAdLinks.accountId, acct),
        inArray(storeProductAdLinks.libraryProductId, changed),
        isNotNull(storeProductAdLinks.sharePct),
      ),
    );
}

/**
 * Replace who shares ONE advertised (Library) product's spend (2026-12-24, the
 * Ad costs view): its store products, each with a typed percentage, or all
 * null = by revenue. No parts = its spend belongs to no product.
 */
export async function setAdSharing(
  exec: Exec,
  acct: string,
  libraryProductId: string,
  parts: ReadonlyArray<{ storeProductId: string; pct: number | null }>,
): Promise<void> {
  await exec
    .delete(storeProductAdLinks)
    .where(and(eq(storeProductAdLinks.accountId, acct), eq(storeProductAdLinks.libraryProductId, libraryProductId)));
  if (parts.length === 0) return;
  await exec.insert(storeProductAdLinks).values(
    parts.map((p) => ({
      accountId: acct,
      libraryProductId,
      storeProductId: p.storeProductId,
      sharePct: p.pct === null ? null : p.pct.toFixed(2),
    })),
  );
}

/** The brand's store products among `ids` (tenancy rule 4: re-validate a caller's ids). */
export async function storeProductsInAccount(acct: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: storeProducts.id, name: storeProducts.name })
    .from(storeProducts)
    .where(and(eq(storeProducts.accountId, acct), inArray(storeProducts.id, [...ids])));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Every store product's id and name, by name: what the Library and Pricing pick from. */
export async function storeProductOptions(): Promise<Array<{ id: string; name: string }>> {
  const acct = await getActiveAccountId();
  return db
    .select({ id: storeProducts.id, name: storeProducts.name })
    .from(storeProducts)
    .where(eq(storeProducts.accountId, acct))
    .orderBy(storeProducts.name);
}

/** The brand's Library products among `ids` (tenancy rule 4: re-validate a caller's ids). */
export async function libraryProductsInAccount(acct: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: libraryProducts.id, name: libraryProducts.name })
    .from(libraryProducts)
    .where(and(eq(libraryProducts.accountId, acct), inArray(libraryProducts.id, [...ids])));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** Every SKU the brand KNOWS: on an order line, or held by a product (the cost file: these apply now, the rest wait). */
export async function brandKnownSkus(acct: string): Promise<Set<string>> {
  const held = await db.select({ sku: storeProductSkus.sku }).from(storeProductSkus).where(eq(storeProductSkus.accountId, acct));
  const known = await brandSkuKeys(acct);
  for (const h of held) known.add(h.sku);
  return known;
}

/** Every SKU key the brand's lines carry (for validating an import). */
export async function brandSkuKeys(acct: string): Promise<Set<string>> {
  const rows = await db
    .selectDistinct({ sku: sql<string>`${lineProductKey}` })
    .from(storeOrderItems)
    .where(and(eq(storeOrderItems.accountId, acct), sql`${lineProductKey} IS NOT NULL`));
  return new Set(rows.map((r) => r.sku));
}
