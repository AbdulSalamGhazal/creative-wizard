"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { products } from "@/db/schema";
import { AUDIT_ACTIONS, logAudit, writeAudit } from "@/lib/audit";
import { freeProductSlug, libraryProductOf, linkOwnAds, nameLibraryProduct, productUsage } from "@/db/queries/products";
import { storeProductInAccount } from "@/db/queries/store-costs";
import { getActiveAccountId } from "@/lib/tenant";
import { actionError } from "@/lib/action-error";
import { productAddSchema, productPickSchema } from "@/validators/product";

export interface ProductMutationResult {
  ok: boolean;
  error?: string;
}

const inLibrary = (name: string): ProductMutationResult => ({
  ok: false,
  error: `The Library already has another product called “${name}”.`,
});

/**
 * Add a product to the Library: a Store product, by its name (2026-12-24 —
 * products are created and named on Store → Products). Its ads go to that
 * Store product unless somebody already said whose they are.
 */
export async function createProduct(input: unknown): Promise<ProductMutationResult> {
  try {
    const user = await requirePermission("catalog.products");
    const parsed = productAddSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Choose a product first." };
    const acct = await getActiveAccountId();
    const store = await storeProductInAccount(db, acct, parsed.data.storeProductId);
    if (!store) return { ok: false, error: "That product is no longer on Store → Products. Reload to see the latest." };
    if (await libraryProductOf(db, acct, store.id)) return { ok: false, error: `“${store.name}” is already in the Library.` };
    const [taken] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.name, store.name)))
      .limit(1);
    if (taken) {
      return { ok: false, error: `The Library has its own “${store.name}”. Use “Pick from Store” on it instead.` };
    }
    const slug = await freeProductSlug(db, acct, store.name);
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(products)
        .values({ accountId: acct, name: store.name, slug, storeProductId: store.id, createdByUserId: user.id })
        .returning({ id: products.id });
      await linkOwnAds(tx, acct, row!.id, store.id);
      return row!.id;
    });
    revalidateNames();
    await logAudit({
      action: AUDIT_ACTIONS.PRODUCT_CREATE,
      entityType: "product",
      entityId: id,
      entityLabel: store.name,
      actorUserId: user.id,
      meta: { slug },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
  }
}

/**
 * Say which Store product a Library product is (2026-12-24) — the ones from
 * before kept their own names. It takes the Store name and follows it from
 * then on; its creatives and landing pages keep pointing at the same row.
 */
export async function pickStoreProduct(input: unknown): Promise<ProductMutationResult> {
  try {
    const me = await requirePermission("catalog.products");
    const parsed = productPickSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Choose a product first." };
    const acct = await getActiveAccountId();
    const [existing] = await db
      .select({ name: products.name })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.id, parsed.data.productId)))
      .limit(1);
    if (!existing) return { ok: false, error: "Product not found." };
    const store = await storeProductInAccount(db, acct, parsed.data.storeProductId);
    if (!store) return { ok: false, error: "That product is no longer on Store → Products. Reload to see the latest." };
    const holder = await libraryProductOf(db, acct, store.id);
    if (holder && holder.id !== parsed.data.productId) return inLibrary(store.name);
    const named = await db.transaction(async (tx) => {
      const r = await nameLibraryProduct(tx, acct, parsed.data.productId, store.name);
      if (r === "taken") return r;
      await tx
        .update(products)
        .set({ storeProductId: store.id })
        .where(and(eq(products.accountId, acct), eq(products.id, parsed.data.productId)));
      await linkOwnAds(tx, acct, parsed.data.productId, store.id);
      return r;
    });
    if (named === "taken") return inLibrary(store.name);
    revalidateNames();
    await logAudit({
      action: AUDIT_ACTIONS.PRODUCT_RENAME,
      entityType: "product",
      entityId: parsed.data.productId,
      entityLabel: store.name,
      actorUserId: me.id,
      meta: { from: existing.name, to: store.name, slug: named.slug, pickedFrom: "Store" },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
  }
}

function revalidateNames() {
  try {
    revalidatePath("/library");
    revalidatePath("/store/products");
  } catch (err) {
    console.warn("revalidatePath after a Library product change failed:", err);
  }
}

export async function archiveProduct(productId: string): Promise<ProductMutationResult> {
  try {
    const me = await requirePermission("catalog.products");
    const acct = await getActiveAccountId();
    const [existing] = await db
      .select({ id: products.id, status: products.status, name: products.name })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.id, productId)))
      .limit(1);
    if (!existing) return { ok: false, error: "Product not found." };
    if (existing.status === "archived") return { ok: true };

    await db
      .update(products)
      .set({ status: "archived", updatedAt: new Date() })
      .where(and(eq(products.accountId, acct), eq(products.id, productId)));

    try {
      revalidatePath("/library");
    } catch (err) {
      console.warn("revalidatePath after archive failed:", err);
    }
    await logAudit({
      action: AUDIT_ACTIONS.PRODUCT_ARCHIVE,
      entityType: "product",
      entityId: productId,
      entityLabel: existing.name,
      actorUserId: me.id,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
  }
}

export async function restoreProduct(productId: string): Promise<ProductMutationResult> {
  try {
    const me = await requirePermission("catalog.products");
    const acct = await getActiveAccountId();
    const [existing] = await db
      .select({ name: products.name })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.id, productId)))
      .limit(1);
    if (!existing) return { ok: false, error: "Product not found." };
    await db
      .update(products)
      .set({ status: "active", updatedAt: new Date() })
      .where(and(eq(products.accountId, acct), eq(products.id, productId)));
    try {
      revalidatePath("/library");
    } catch (err) {
      console.warn("revalidatePath after restore failed:", err);
    }
    await logAudit({
      action: AUDIT_ACTIONS.PRODUCT_RESTORE,
      entityType: "product",
      entityId: productId,
      entityLabel: existing?.name ?? null,
      actorUserId: me.id,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
  }
}

/**
 * Delete a product (2026-12, Ads list 2.29) — only while NOTHING uses it: no
 * creative (every creative needs its product) and no landing page registered
 * under it (user decision: refuse and say why, rather than orphan the pages).
 * The check and the delete share one transaction, so a creative added in
 * between can't be orphaned.
 */
export async function deleteProduct(productId: string): Promise<ProductMutationResult> {
  try {
    const me = await requirePermission("catalog.products");
    const acct = await getActiveAccountId();
    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ name: products.name })
        .from(products)
        .where(and(eq(products.accountId, acct), eq(products.id, productId)))
        .limit(1);
      if (!existing) return { ok: false as const, error: "Product not found." };
      const used = await productUsage(tx, acct, productId);
      if (used.creatives > 0) {
        return {
          ok: false as const,
          error: `${used.creatives} ${used.creatives === 1 ? "creative uses" : "creatives use"} this product. Archive it instead.`,
        };
      }
      if (used.landingPages > 0) {
        return {
          ok: false as const,
          error: `${used.landingPages} landing ${used.landingPages === 1 ? "page is" : "pages are"} registered under this product. Move or delete ${used.landingPages === 1 ? "it" : "them"} on Landing pages first.`,
        };
      }
      await tx
        .delete(products)
        .where(and(eq(products.accountId, acct), eq(products.id, productId)));
      await writeAudit(tx, {
        accountId: acct,
        action: AUDIT_ACTIONS.PRODUCT_DELETE,
        entityType: "product",
        entityId: productId,
        entityLabel: existing.name,
        actorUserId: me.id,
      });
      return { ok: true as const };
    });
    if (!outcome.ok) return outcome;
    try {
      revalidatePath("/library");
    } catch (err) {
      console.warn("revalidatePath after product delete failed:", err);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
  }
}
