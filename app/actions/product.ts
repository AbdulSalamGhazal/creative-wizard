"use server";

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { products } from "@/db/schema";
import { AUDIT_ACTIONS, logAudit, writeAudit } from "@/lib/audit";
import { productUsage } from "@/db/queries/products";
import { getActiveAccountId } from "@/lib/tenant";
import { actionError } from "@/lib/action-error";
import { slugify } from "@/lib/url";
import { productNameSchema } from "@/validators/product";

export interface ProductMutationResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}


const productSlug = (name: string): string => slugify(name, "product", 255);

export async function createProduct(input: unknown): Promise<ProductMutationResult> {
  try {
    const user = await requirePermission("catalog.products");
    const parsed = productNameSchema.safeParse(
      typeof input === "object" && input !== null
        ? (input as { name?: unknown }).name
        : undefined,
    );
    if (!parsed.success) {
      return {
        ok: false,
        error: "Invalid name",
        fieldErrors: { name: parsed.error.issues[0]?.message ?? "Invalid" },
      };
    }
    const name = parsed.data;
    let slug = productSlug(name);
    const acct = await getActiveAccountId();

    // Ensure slug uniqueness within this account (append -2, -3 …).
    const baseSlug = slug;
    for (let i = 2; ; i++) {
      const [existing] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.accountId, acct), eq(products.slug, slug)))
        .limit(1);
      if (!existing) break;
      slug = `${baseSlug}-${i}`;
      if (i > 50) {
        return { ok: false, error: "Couldn't derive a unique slug." };
      }
    }

    // Name uniqueness pre-check (scoped to this account).
    const [nameExists] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.name, name)))
      .limit(1);
    if (nameExists) {
      return {
        ok: false,
        error: "A product with that name already exists.",
        fieldErrors: { name: "Already in use" },
      };
    }

    const [inserted] = await db
      .insert(products)
      .values({
        accountId: acct,
        name,
        slug,
        createdByUserId: user.id,
      })
      .returning({ id: products.id });

    try {
      revalidatePath("/library");
    } catch (err) {
      console.warn("revalidatePath after product create failed:", err);
    }
    if (inserted) {
      await logAudit({
        action: AUDIT_ACTIONS.PRODUCT_CREATE,
        entityType: "product",
        entityId: inserted.id,
        entityLabel: name,
        actorUserId: user.id,
        meta: { slug },
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "product") };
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
 * Rename a product (2026-12, Ads list 2.29). The name is unique per brand;
 * the slug follows the new name (still unique). Creatives keep pointing at
 * the same product row, so nothing else changes.
 */
export async function renameProduct(
  productId: string,
  rawName: unknown,
): Promise<ProductMutationResult> {
  try {
    const me = await requirePermission("catalog.products");
    const parsed = productNameSchema.safeParse(rawName);
    if (!parsed.success) {
      return {
        ok: false,
        error: "Invalid name",
        fieldErrors: { name: parsed.error.issues[0]?.message ?? "Invalid" },
      };
    }
    const name = parsed.data;
    const acct = await getActiveAccountId();
    const [existing] = await db
      .select({ name: products.name })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.id, productId)))
      .limit(1);
    if (!existing) return { ok: false, error: "Product not found." };
    if (existing.name === name) return { ok: true };

    const [clash] = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.accountId, acct), eq(products.name, name), ne(products.id, productId)))
      .limit(1);
    if (clash) {
      return {
        ok: false,
        error: "A product with that name already exists.",
        fieldErrors: { name: "Already in use" },
      };
    }

    const baseSlug = productSlug(name);
    let slug = baseSlug;
    for (let i = 2; ; i++) {
      const [taken] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.accountId, acct), eq(products.slug, slug), ne(products.id, productId)))
        .limit(1);
      if (!taken) break;
      slug = `${baseSlug}-${i}`;
      if (i > 50) return { ok: false, error: "Couldn't derive a unique slug." };
    }

    await db
      .update(products)
      .set({ name, slug, updatedAt: new Date() })
      .where(and(eq(products.accountId, acct), eq(products.id, productId)));
    try {
      revalidatePath("/library");
    } catch (err) {
      console.warn("revalidatePath after product rename failed:", err);
    }
    await logAudit({
      action: AUDIT_ACTIONS.PRODUCT_RENAME,
      entityType: "product",
      entityId: productId,
      entityLabel: name,
      actorUserId: me.id,
      meta: { from: existing.name, to: name, slug },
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
