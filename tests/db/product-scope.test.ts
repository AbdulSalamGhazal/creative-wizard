import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * "Every creative has a product_id" and "re-validate a caller-supplied FK
 * against the active account before writing" (tenancy-auth.md), through the
 * real actions: a creative can't be created on — or moved to — another
 * brand's product, and archive/restore can't reach another brand's product.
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

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditEvents, creatives, landingPages, products, storeProductAdLinks, storeProducts } from "@/db/schema";
import { createCreative, patchCreative } from "@/app/actions/creative";
import { productUsage } from "@/db/queries/products";
import {
  archiveProduct,
  deleteProduct,
  createProduct,
  pickStoreProduct,
  restoreProduct,
} from "@/app/actions/product";
import { CREATIVE_1, PRODUCT_A, PRODUCT_B, resetAndSeed } from "./fixtures";

const productOf = async (creativeId: string) =>
  (await db.select({ p: creatives.productId }).from(creatives).where(eq(creatives.id, creativeId)))[0]!.p;
const statusOf = async (productId: string) =>
  (await db.select({ s: products.status }).from(products).where(eq(products.id, productId)))[0]!.s;

beforeEach(async () => {
  await resetAndSeed();
});

describe("a creative's product is always the active brand's", () => {
  it("createCreative refuses another brand's product and writes nothing", async () => {
    const res = await createCreative({ name: "zz-a06 Foreign", productId: PRODUCT_B, type: "image" });
    expect(res).toMatchObject({ ok: false, fieldErrors: { productId: "Invalid product" } });
    expect(await db.select().from(creatives).where(eq(creatives.name, "zz-a06 Foreign"))).toEqual([]);
  });

  it("patchCreative refuses moving a creative onto another brand's product", async () => {
    const res = await patchCreative({ id: CREATIVE_1, productId: PRODUCT_B });
    expect(res).toMatchObject({ ok: false, fieldErrors: { productId: "Invalid product" } });
    expect(await productOf(CREATIVE_1)).toBe(PRODUCT_A);
  });
});

describe("archive / restore stay inside the active brand", () => {
  it("archiving another brand's product is not found — B's product stays active", async () => {
    expect(await archiveProduct(PRODUCT_B)).toEqual({ ok: false, error: "Product not found." });
    expect(await statusOf(PRODUCT_B)).toBe("active");
  });

  it("restoring another brand's archived product changes nothing in B", async () => {
    await db.update(products).set({ status: "archived" }).where(eq(products.id, PRODUCT_B));
    await restoreProduct(PRODUCT_B);
    expect(await statusOf(PRODUCT_B)).toBe("archived");
  });

  it("archive then restore round-trips the brand's own product", async () => {
    expect(await archiveProduct(PRODUCT_A)).toEqual({ ok: true });
    expect(await statusOf(PRODUCT_A)).toBe("archived");
    expect(await restoreProduct(PRODUCT_A)).toEqual({ ok: true });
    expect(await statusOf(PRODUCT_A)).toBe("active");
  });

  // Was a bug until 1552427: restoreProduct answered { ok: true } and wrote a
  // `product.restore` audit row with a null label for an id the brand doesn't
  // have, so brand A's audit feed claimed a restore that never happened.
  it("restoring an id the brand doesn't have says so, and audits nothing", async () => {
    await db.update(products).set({ status: "archived" }).where(eq(products.id, PRODUCT_B));
    expect(await restoreProduct(PRODUCT_B)).toEqual({ ok: false, error: "Product not found." });
    expect(await db.select().from(auditEvents).where(eq(auditEvents.action, "product.restore"))).toEqual([]);
  });
});

describe("priority at creation (2026-12, Ads list 2.22)", () => {
  it("stores the priority picked on the add form; none = unrated", async () => {
    const a = await createCreative({ name: "zz-p3", productId: PRODUCT_A, type: "image", priority: 3 });
    const b = await createCreative({ name: "zz-p0", productId: PRODUCT_A, type: "image" });
    expect(a.ok && b.ok).toBe(true);
    const pr = async (n: string) =>
      (await db.select({ p: creatives.priority }).from(creatives).where(eq(creatives.name, n)))[0]!.p;
    expect(await pr("zz-p3")).toBe(3);
    expect(await pr("zz-p0")).toBeNull();
  });
});

describe("pick from Store (2026-12-24) and delete (Ads list 2.29)", () => {
  const nameOf = async (id: string) =>
    (await db.select({ n: products.name, s: products.slug }).from(products).where(eq(products.id, id)))[0];

  it("picking its Store product gives it that name, its slug following, its creatives untouched", async () => {
    const store = await storeProductRow("Argan Oil");
    expect(await pickStoreProduct({ productId: PRODUCT_A, storeProductId: store })).toEqual({ ok: true });
    expect(await nameOf(PRODUCT_A)).toEqual({ n: "Argan Oil", s: "argan-oil" });
    expect(await productOf(CREATIVE_1)).toBe(PRODUCT_A);
    // Its ads are that product's now: nobody had said whose they were.
    const links = await db.select().from(storeProductAdLinks).where(eq(storeProductAdLinks.libraryProductId, PRODUCT_A));
    expect(links.map((l) => [l.storeProductId, l.sharePct])).toEqual([[store, null]]);
  });

  it("refuses a name another product of the brand has, a taken Store product, and another brand's", async () => {
    await createProductRow("Taken");
    const taken = await storeProductRow("Taken");
    expect((await pickStoreProduct({ productId: PRODUCT_A, storeProductId: taken })).ok).toBe(false);
    const mine = await storeProductRow("Serum");
    expect(await createProduct({ storeProductId: mine })).toEqual({ ok: true });
    expect((await createProduct({ storeProductId: mine })).ok).toBe(false);
    expect((await pickStoreProduct({ productId: PRODUCT_A, storeProductId: mine })).ok).toBe(false);
    expect(await pickStoreProduct({ productId: PRODUCT_B, storeProductId: mine })).toEqual({ ok: false, error: "Product not found." });
    expect((await nameOf(PRODUCT_B))!.n).toBe("Product B");
    const foreign = await storeProductRow("Theirs", ACCOUNT_B);
    expect((await createProduct({ storeProductId: foreign })).ok).toBe(false);
    expect(await db.select().from(products).where(eq(products.name, "Theirs"))).toEqual([]);
  });

  it("refuses to delete a product a creative uses", async () => {
    const res = await deleteProduct(PRODUCT_A);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/creatives? uses?/);
    expect(await nameOf(PRODUCT_A)).toBeDefined();
  });

  it("refuses to delete a product a landing page is registered under", async () => {
    const id = await createProductRow("Pages only");
    await db.insert(landingPages).values({
      accountId: ACCOUNT_A,
      name: "LP",
      code: "lp1",
      url: "https://example.com/lp",
      productId: id,
      createdByUserId: USER,
    });
    expect(await productUsage(db, ACCOUNT_A, id)).toEqual({ creatives: 0, landingPages: 1 });
    const res = await deleteProduct(id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/landing page/);
  });

  it("deletes an unused product and audits it", async () => {
    const id = await createProductRow("Unused");
    expect(await deleteProduct(id)).toEqual({ ok: true });
    expect(await nameOf(id)).toBeUndefined();
    const audit = await db.select().from(auditEvents).where(eq(auditEvents.entityId, id));
    expect(audit.map((a) => a.action)).toContain("product.delete");
  });

  it("can't delete another brand's product", async () => {
    expect(await deleteProduct(PRODUCT_B)).toEqual({ ok: false, error: "Product not found." });
  });
});

async function createProductRow(name: string): Promise<string> {
  const [row] = await db
    .insert(products)
    .values({ accountId: ACCOUNT_A, name, slug: name.toLowerCase().replace(/\s+/g, "-"), createdByUserId: USER })
    .returning({ id: products.id });
  return row!.id;
}

async function storeProductRow(name: string, accountId = ACCOUNT_A): Promise<string> {
  const [row] = await db.insert(storeProducts).values({ accountId, name }).returning({ id: storeProducts.id });
  return row!.id;
}
