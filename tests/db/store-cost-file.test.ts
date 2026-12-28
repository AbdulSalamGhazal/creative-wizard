import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * The cost file (2026-12-28): SKU + cost. A SKU the brand knows takes its
 * cost now; one nobody ordered yet WAITS — and its cost is in force the
 * moment its first line arrives, with no refill step.
 */
const USER = "11111111-1111-1111-1111-111111111111"; // seeded by the fixtures

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({ id: USER, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER, role: "admin" })),
  can: vi.fn(() => true),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { storeOrderItems, storeOrders, storeProductCosts, storeProductSkus, storeProducts } from "@/db/schema";
import { applyCostFile, applyProductSheet, previewCostFile, previewProductSheet, setStoreCosts } from "@/app/actions/store-costs";
import { lineUnitCost, listWaitingCosts } from "@/db/queries/store-costs";
import { resetAndSeed } from "./fixtures";

const TODAY = "2026-12-28";
let seq = 0;
async function line(accountId: string, sku: string | null, name: string) {
  seq += 1;
  const [o] = await db
    .insert(storeOrders)
    .values({ accountId, orderId: `CF${seq}`, orderDate: "2026-12-10", totalAmount: "100", attributes: {}, connectorUpdatedAt: new Date() })
    .returning({ id: storeOrders.id });
  await db.insert(storeOrderItems).values({ accountId, storeOrderId: o!.id, position: 0, sku, name, quantity: 1, lineTotalSar: "100" });
}
const file = (text: string, name = "costs.csv") => {
  const fd = new FormData();
  fd.append("file", new File([text], name, { type: "text/csv" }));
  return fd;
};
const costOfLine = async (sku: string) =>
  (
    await db
      .select({ cost: sql<string | null>`${lineUnitCost}` })
      .from(storeOrderItems)
      .innerJoin(storeOrders, eq(storeOrders.id, storeOrderItems.storeOrderId))
      .where(and(eq(storeOrderItems.accountId, ACCOUNT_A), eq(storeOrderItems.sku, sku)))
  )[0]?.cost ?? null;
const waiting = async () => Object.fromEntries((await listWaitingCosts(TODAY)).map((w) => [w.sku, w.unitCost]));

beforeEach(async () => {
  await resetAndSeed();
  await db.delete(storeProductCosts);
  await db.delete(storeProducts);
  await db.delete(storeOrders);
  vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_A);
  // "Night Musk" holds NM-30 (product cost 20) and NM-50; LM-250 is unassigned; another brand sells RA-KIT.
  const [p] = await db.insert(storeProducts).values({ accountId: ACCOUNT_A, name: "Night Musk" }).returning({ id: storeProducts.id });
  await db.insert(storeProductSkus).values([
    { accountId: ACCOUNT_A, sku: "NM-30", storeProductId: p!.id },
    { accountId: ACCOUNT_A, sku: "NM-50", storeProductId: p!.id },
  ]);
  await db.insert(storeProductCosts).values({ accountId: ACCOUNT_A, storeProductId: p!.id, unitCostSar: "20.00", effectiveFrom: "2000-01-01" });
  await line(ACCOUNT_A, "NM-30", "Night Musk 30");
  await line(ACCOUNT_A, "NM-50", "Night Musk 50");
  await line(ACCOUNT_A, "LM-250", "Linen Mist");
  await line(ACCOUNT_B, "RA-KIT", "Other brand's kit");
});

describe("the cost file", () => {
  it("sorts the rows: applies now, waits, same as saved — and writes nothing on preview", async () => {
    const p = await previewCostFile(file("sku,cost\nNM-30,20\nNM-50,31.5\nLM-250,17.25\nRA-KIT,44\nnm-30,9\nBLANK,\n"));
    expect(p.ok).toBe(true);
    expect(p.errors).toEqual([]);
    expect(p.same).toBe(1); // NM-30 already costs 20 through its product
    expect(p.blank).toBe(1);
    expect(p.apply.map((l) => [l.sku, l.cost, l.was, l.product])).toEqual([
      ["NM-50", "31.50", 20, "Night Musk"],
      ["LM-250", "17.25", null, null],
    ]);
    // RA-KIT is another brand's SKU: here nobody ordered it, so it waits. "nm-30" is not NM-30.
    expect(p.wait.map((l) => l.sku)).toEqual(["RA-KIT", "nm-30"]);
    expect(p.warnings.map((w) => [w.code, w.row])).toEqual([["S079", 6]]);
    expect(p.canApply).toBe(true);
    expect(await db.select().from(storeProductCosts).where(sql`${storeProductCosts.productKey} IS NOT NULL`)).toEqual([]);
  });

  it("saves each cost on the SKU itself; a waiting cost is in force with the SKU's first line and leaves the list", async () => {
    const res = await applyCostFile(file("NM-50,31.5\n\nLM-250,17.25\nRA-KIT,44\n"));
    expect(res).toMatchObject({ ok: true, applied: 2, waiting: 1 });
    expect(Number(await costOfLine("NM-50"))).toBe(31.5); // its own cost wins over the product's 20
    expect(Number(await costOfLine("NM-30"))).toBe(20);
    expect(Number(await costOfLine("LM-250"))).toBe(17.25);
    expect(await waiting()).toEqual({ "RA-KIT": 44 });

    // The other brand never sees it, and its own RA-KIT line stays without a cost.
    vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_B);
    expect(await waiting()).toEqual({});
    vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_A);

    await line(ACCOUNT_A, "RA-KIT", "Travel kit");
    expect(Number(await costOfLine("RA-KIT"))).toBe(44);
    expect(await waiting()).toEqual({});
  });

  it("a second file replaces a waiting cost, restating it changes nothing, and it can be removed by hand", async () => {
    await applyCostFile(file("sku,cost\nRA-KIT,44\n"));
    const again = await previewCostFile(file("sku,cost\nRA-KIT,44.00\n"));
    expect(again).toMatchObject({ same: 1, canApply: false });
    const changed = await previewCostFile(file("sku,cost\n\nRA-KIT,50\n"));
    expect(changed.wait).toEqual([{ row: 3, sku: "RA-KIT", cost: "50.00", was: 44, product: null }]);
    await applyCostFile(file("sku,cost\n\nRA-KIT,50\n"));
    expect(await waiting()).toEqual({ "RA-KIT": 50 });
    expect(await db.select().from(storeProductCosts).where(eq(storeProductCosts.productKey, "RA-KIT"))).toHaveLength(1);
    await setStoreCosts({ items: [{ target: { sku: "RA-KIT" }, unitCost: null }] });
    expect(await waiting()).toEqual({});
  });

  it("a refused row saves nothing", async () => {
    const text = "NM-50,31.5\nNM-50,33\nLM-250,12O\n,55\n";
    const p = await previewCostFile(file(text));
    expect(p.errors.map((e) => e.code)).toEqual(["S072", "S073", "S078"]);
    expect(p.canApply).toBe(false);
    const res = await applyCostFile(file(text));
    expect(res).toEqual({ ok: false, error: "3 rows need fixing first." });
    expect(await db.select().from(storeProductCosts).where(sql`${storeProductCosts.productKey} IS NOT NULL`)).toEqual([]);
  });

  it("a lone row with no header is told what to add, not that the file is empty", async () => {
    const p = await previewCostFile(file("RA-KIT,44\n"));
    expect(p).toMatchObject({ ok: false, error: "The file has one row or none. Put sku and cost in the first row, then one row per SKU." });
  });

  it("a SKU a product holds applies now even before its first order", async () => {
    const [p] = await db.select({ id: storeProducts.id }).from(storeProducts);
    await db.insert(storeProductSkus).values({ accountId: ACCOUNT_A, sku: "NM-100", storeProductId: p!.id });
    const prev = await previewCostFile(file("sku,cost\nNM-100,40\n"));
    expect(prev.apply.map((l) => [l.sku, l.was, l.product])).toEqual([["NM-100", 20, "Night Musk"]]);
    await applyCostFile(file("sku,cost\nNM-100,40\n"));
    expect(await waiting()).toEqual({});
  });

  // The OTHER door on the page (the ⋯ menu's "Paste or upload a sheet"): it refused
  // every SKU with no order (S071) while the cost file kept them — the user hit it.
  it("the Products sheet keeps an unsold SKU's cost waiting too: pasted or uploaded", async () => {
    const text = "sku\tcost\nNM-30\t21\nRA-KIT\t44\nnm-50\t9\nLM-250\t\n";
    const pv = await previewProductSheet({ text });
    expect(pv.errors).toEqual([]);
    expect(pv.lines.map((l) => l.kind)).toEqual(["sku-cost", "waiting", "waiting"]);
    expect(pv.warnings.map((w) => w.code)).toEqual(["S079"]); // nm-50 looks like NM-50
    expect(pv.canApply).toBe(true);
    expect(await applyProductSheet({ text })).toEqual({ ok: true, applied: 3, waiting: 2 });
    expect(await waiting()).toEqual({ "RA-KIT": 44, "nm-50": 9 });
    expect(Number(await costOfLine("NM-30"))).toBe(21);

    // The same rows as a file with no header, and nothing left to change.
    expect((await previewProductSheet(file("NM-30,21\nRA-KIT,44\nnm-50,9\n"))).lines).toEqual([]);

    // The full sheet: the waiting SKU's own cost is kept; its product has to wait for the SKU.
    const full = "sku,product,product_cost,sku_cost\nNEW-9,Later,,15\nRA-KIT,,,45";
    const pv2 = await previewProductSheet({ text: full });
    expect(pv2.errors).toEqual([]);
    expect(pv2.warnings.map((w) => w.code)).toEqual(["S080"]);
    expect(await applyProductSheet({ text: full })).toEqual({ ok: true, applied: 2, waiting: 2 });
    expect(await waiting()).toEqual({ "NEW-9": 15, "RA-KIT": 45, "nm-50": 9 });
    expect((await db.select().from(storeProducts).where(eq(storeProducts.name, "Later"))).length).toBe(0);

    // The first order arrives: the cost is in force, and the SKU has left the waiting list.
    await line(ACCOUNT_A, "NEW-9", "New thing");
    expect(Number(await costOfLine("NEW-9"))).toBe(15);
    expect(Object.keys(await waiting())).toEqual(["RA-KIT", "nm-50"]);
  });
});
