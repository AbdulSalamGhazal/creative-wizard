import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { storeOrderItems, storeOrders, storeProductCosts, storeProducts, storeProductSkus } from "@/db/schema";
import { listStoreProducts } from "@/db/queries/store-costs";
import { resetAndSeed } from "./fixtures";

// The data migration that pre-fills Store → Product costs' products list
// (2026-12-02, "pre-filled, you correct"), run here on real rows: one product
// per Salla name (normalised, no word dropped), every SKU attached, and costs
// moved so that no line's cost changes.

const MIGRATIONS = path.resolve(__dirname, "../../db/migrations");
const prefillSql = () => {
  const file = readdirSync(MIGRATIONS).find((f) => f.endsWith("_store_products_prefill.sql"))!;
  return readFileSync(path.join(MIGRATIONS, file), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);
};

let seq = 0;
async function line(accountId: string, sku: string | null, name: string | null) {
  seq += 1;
  const [o] = await db
    .insert(storeOrders)
    .values({ accountId, orderId: `PF${seq}`, orderDate: "2026-11-10", totalAmount: "100", attributes: {}, connectorUpdatedAt: new Date() })
    .returning({ id: storeOrders.id });
  await db.insert(storeOrderItems).values({ accountId, storeOrderId: o!.id, position: 0, sku, name, quantity: 1, lineTotalSar: "100" });
}

beforeAll(async () => {
  await resetAndSeed();
  await db.execute(sql`DELETE FROM store_products`);
  await db.execute(sql`DELETE FROM store_product_costs`);
  // Three colours of one product, one spelled differently; a "Pro" that must stay apart; a no-SKU line; another brand.
  await line(ACCOUNT_A, "S005-Black", "ساعة أرجوان ألترا 3");
  await line(ACCOUNT_A, "S005-Black", "ساعة أرجوان ألترا 3");
  await line(ACCOUNT_A, "S005-Silver", "ساعة  ارجوان الترا ٣");
  await line(ACCOUNT_A, "S005-Gold", "ساعة أرجوان ألترا 3");
  await line(ACCOUNT_A, "S007-Black", "ساعة أرجوان ألترا 3 برو");
  await line(ACCOUNT_A, null, "Strap");
  await line(ACCOUNT_B, "S005-Black", "Other brand watch");
  // Costs: the three colours share one history → promoted; Pro keeps its own; the Strap's name-keyed cost stays.
  const c = (accountId: string, productKey: string, unitCostSar: string, effectiveFrom: string) => ({ accountId, productKey, unitCostSar, effectiveFrom });
  await db.insert(storeProductCosts).values([
    c(ACCOUNT_A, "S005-Black", "80.00", "2026-11-01"),
    c(ACCOUNT_A, "S005-Silver", "80.00", "2026-11-01"),
    c(ACCOUNT_A, "S005-Gold", "80.00", "2026-11-01"),
    c(ACCOUNT_A, "S007-Black", "120.00", "2026-11-01"),
    c(ACCOUNT_A, "Strap", "5.00", "2026-11-01"),
  ]);
  await db.transaction(async (tx) => {
    for (const stmt of prefillSql()) await tx.execute(sql.raw(stmt));
  });
});

describe("the products pre-fill", () => {
  it("makes one product per Salla name — spelling folded, no word dropped — per brand", async () => {
    const a = await db.select({ name: storeProducts.name }).from(storeProducts).where(eq(storeProducts.accountId, ACCOUNT_A));
    expect(a.map((p) => p.name).sort()).toEqual(["Strap", "ساعة أرجوان ألترا 3", "ساعة أرجوان ألترا 3 برو"]);
    const b = await db.select({ name: storeProducts.name }).from(storeProducts).where(eq(storeProducts.accountId, ACCOUNT_B));
    expect(b.map((p) => p.name)).toEqual(["Other brand watch"]);
    const skus = await db.select().from(storeProductSkus).where(eq(storeProductSkus.accountId, ACCOUNT_A));
    expect(skus).toHaveLength(5);
    expect(skus.every((s) => !s.isNew)).toBe(true);
  });

  it("moves costs so no line's cost changes: a shared history goes to the product", async () => {
    const list = await listStoreProducts("2026-11-23");
    const by = (n: string) => list.products.find((p) => p.name === n)!;
    const ultra = by("ساعة أرجوان ألترا 3");
    expect(ultra.skus.map((s) => s.sku).sort()).toEqual(["S005-Black", "S005-Gold", "S005-Silver"]);
    expect(ultra.currentCost).toBe(80);
    expect(ultra.skus.every((s) => s.ownCost === null)).toBe(true);
    expect(by("ساعة أرجوان ألترا 3 برو").currentCost).toBe(120);
    expect(by("Strap").currentCost).toBe(5);
    expect(list.unassigned).toEqual([]);
    // Every line still costs what it did.
    const rows = await db.execute<{ c: string | null }>(sql`
      SELECT (SELECT COALESCE(
        (SELECT unit_cost_sar FROM store_product_costs c WHERE c.account_id = i.account_id AND c.product_key = COALESCE(i.sku, i.name) ORDER BY effective_from DESC LIMIT 1),
        (SELECT c.unit_cost_sar FROM store_product_costs c JOIN store_product_skus s ON s.store_product_id = c.store_product_id
          WHERE s.account_id = i.account_id AND s.sku = COALESCE(i.sku, i.name) ORDER BY effective_from DESC LIMIT 1))) AS c
        FROM store_order_items i WHERE i.account_id = ${ACCOUNT_A}`);
    expect(rows.map((r) => Number(r.c)).sort((x, y) => x - y)).toEqual([5, 80, 80, 80, 80, 120]);
  });
});
