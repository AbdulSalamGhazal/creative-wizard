import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * Store → Products as the ONE place products are named, and who carries each
 * advertised product's spend (2026-12-24), through the real actions.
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

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { products, storeProductAdLinks, storeProducts } from "@/db/schema";
import { createProduct, pickStoreProduct } from "@/app/actions/product";
import {
  deleteStoreProductAction,
  mergeStoreProductsAction,
  renameStoreProductAction,
  saveAdSharing,
  setStoreProductAdLinks,
} from "@/app/actions/store-costs";
import { adCosts } from "@/db/queries/price-structure-actual";
import { getVersion, insertVersion, storeFacts, withStoreFacts } from "@/db/queries/price-structure";
import { listAdSources } from "@/db/queries/store-costs";
import { blankVersionData, newProduct } from "@/price-structure/engine/sample";
import { PRODUCT_A, PRODUCT_B, resetAndSeed } from "./fixtures";

const store = async (name: string, accountId = ACCOUNT_A) =>
  (await db.insert(storeProducts).values({ accountId, name }).returning({ id: storeProducts.id }))[0]!.id;
const lib = async (id: string) =>
  (await db.select({ name: products.name, slug: products.slug, store: products.storeProductId }).from(products).where(eq(products.id, id)))[0]!;
const shares = async (libraryProductId = PRODUCT_A) =>
  Object.fromEntries(
    (
      await db
        .select({ s: storeProductAdLinks.storeProductId, pct: storeProductAdLinks.sharePct })
        .from(storeProductAdLinks)
        .where(and(eq(storeProductAdLinks.accountId, ACCOUNT_A), eq(storeProductAdLinks.libraryProductId, libraryProductId)))
    ).map((r) => [r.s, r.pct === null ? null : Number(r.pct)]),
  );

beforeEach(async () => {
  await resetAndSeed();
  await db.delete(storeProducts);
  vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_A);
});

describe("products are named in the Store only", () => {
  it("a rename reaches the Library product picked from it, and the Pricing product", async () => {
    const s = await store("Ultra");
    expect(await pickStoreProduct({ productId: PRODUCT_A, storeProductId: s })).toEqual({ ok: true });
    const data = { ...blankVersionData(), products: [newProduct(0, { id: s, name: "Ultra", unitCost: null })] };
    const v = await insertVersion(db, ACCOUNT_A, USER, { name: "Main", notes: "", data });

    expect(await renameStoreProductAction({ id: s, name: "Ultra 3" })).toEqual({ ok: true });
    expect(await lib(PRODUCT_A)).toEqual({ name: "Ultra 3", slug: "ultra-3", store: s });
    expect((await getVersion(ACCOUNT_A, v.id))!.data.products[0]!.name).toBe("Ultra 3");
    // A tab opened before the rename saves the new name, not its old one.
    expect(withStoreFacts(data, await storeFacts(ACCOUNT_A)).products[0]!.name).toBe("Ultra 3");
  });

  it("a name another Library product has refuses the rename, and nothing moves", async () => {
    const s = await store("Ultra");
    await pickStoreProduct({ productId: PRODUCT_A, storeProductId: s });
    await db.insert(products).values({ accountId: ACCOUNT_A, name: "Own name", slug: "own-name", createdByUserId: USER });
    expect((await renameStoreProductAction({ id: s, name: "Own name" })).ok).toBe(false);
    expect((await db.select({ n: storeProducts.name }).from(storeProducts).where(eq(storeProducts.id, s)))[0]!.n).toBe("Ultra");
    expect((await lib(PRODUCT_A)).name).toBe("Ultra");
  });

  it("a product the Library uses can't be deleted; merging hands its Library product over", async () => {
    const [a, b] = [await store("Ultra"), await store("Ultra 3")];
    await createProduct({ storeProductId: a });
    expect((await deleteStoreProductAction({ id: a })).ok).toBe(false);
    expect(await mergeStoreProductsAction({ fromId: a, intoId: b })).toEqual({ ok: true });
    const [moved] = await db.select().from(products).where(eq(products.storeProductId, b));
    expect(moved!.name).toBe("Ultra 3");
    expect(await shares(moved!.id)).toEqual({ [b]: null }); // its ads came along
  });

  it("the Pricing product picked from a merged-away product keeps what it sold", async () => {
    const [a, b] = [await store("Ultra"), await store("Ultra 3")];
    const p = newProduct(0, { id: a, name: "Ultra", unitCost: null });
    await insertVersion(db, ACCOUNT_A, USER, { name: "Main", notes: "", data: { ...blankVersionData(), products: [p] } });
    expect(await mergeStoreProductsAction({ fromId: a, intoId: b })).toEqual({ ok: true });
    expect((await db.select({ p: storeProducts.planProductId }).from(storeProducts).where(eq(storeProducts.id, b)))[0]!.p).toBe(p.id);
  });
});

describe("who carries an advertised product's spend", () => {
  it("saves percentages that total 100, refuses the rest, and goes back to revenue", async () => {
    const [a, b] = [await store("Pack"), await store("Earbuds")];
    const pct = (x: number, y: number) => ({
      libraryProductId: PRODUCT_A,
      by: "percent",
      parts: [{ storeProductId: a, pct: x }, { storeProductId: b, pct: y }],
    });
    expect(await saveAdSharing(pct(80, 20))).toEqual({ ok: true });
    expect(await shares()).toEqual({ [a]: 80, [b]: 20 });
    expect((await saveAdSharing(pct(80, 10))).ok).toBe(false);
    expect((await saveAdSharing({ ...pct(80, 20), parts: [{ storeProductId: a, pct: 50 }, { storeProductId: a, pct: 50 }] })).ok).toBe(false);
    expect(await shares()).toEqual({ [a]: 80, [b]: 20 });
    expect(await saveAdSharing({ ...pct(80, 20), by: "revenue" })).toEqual({ ok: true });
    expect(await shares()).toEqual({ [a]: null, [b]: null });
  });

  it("another brand's products are refused on either side", async () => {
    const [a, foreign] = [await store("Pack"), await store("Theirs", ACCOUNT_B)];
    expect((await saveAdSharing({ libraryProductId: PRODUCT_B, by: "revenue", parts: [{ storeProductId: a, pct: null }] })).ok).toBe(false);
    expect((await saveAdSharing({ libraryProductId: PRODUCT_A, by: "revenue", parts: [{ storeProductId: foreign, pct: null }] })).ok).toBe(false);
    expect(await shares()).toEqual({});
  });

  it("changing a list from the product's side clears its percentages; leaving it alone keeps them", async () => {
    const [a, b, c] = [await store("Pack"), await store("Earbuds"), await store("Strap")];
    await saveAdSharing({ libraryProductId: PRODUCT_A, by: "percent", parts: [{ storeProductId: a, pct: 80 }, { storeProductId: b, pct: 20 }] });
    await setStoreProductAdLinks({ storeProductId: a, libraryProductIds: [PRODUCT_A] });
    expect(await shares()).toEqual({ [a]: 80, [b]: 20 });
    await setStoreProductAdLinks({ storeProductId: c, libraryProductIds: [PRODUCT_A] });
    expect(await shares()).toEqual({ [a]: null, [b]: null, [c]: null });
  });

  it("merging two products that share one keeps the total at 100", async () => {
    const [a, b, c] = [await store("Pack"), await store("Earbuds"), await store("Strap")];
    await saveAdSharing({
      libraryProductId: PRODUCT_A,
      by: "percent",
      parts: [{ storeProductId: a, pct: 50 }, { storeProductId: b, pct: 30 }, { storeProductId: c, pct: 20 }],
    });
    await mergeStoreProductsAction({ fromId: b, intoId: a });
    expect(await shares()).toEqual({ [a]: 80, [c]: 20 });
  });

  it("the view lists every advertised product with spend, its sharing, and the ones nobody carries", async () => {
    const [latest] = await db.query.performanceRecords.findMany({ orderBy: (t, { desc }) => desc(t.date), limit: 1 });
    const today = latest!.date;
    const read = async () => (await adCosts(await listAdSources(today), today)).rows.find((r) => r.id === PRODUCT_A)!;
    expect(await read()).toMatchObject({ by: "none", parts: [] });
    expect((await read()).spendUsd).toBeGreaterThan(0);
    const [a, b] = [await store("Pack"), await store("Earbuds")];
    await saveAdSharing({ libraryProductId: PRODUCT_A, by: "percent", parts: [{ storeProductId: a, pct: 80 }, { storeProductId: b, pct: 20 }] });
    const row = await read();
    expect(row.by).toBe("typed");
    expect(Object.fromEntries(row.parts.map((p) => [p.name, p.pct]))).toEqual({ Pack: 80, Earbuds: 20 });
  });
});
