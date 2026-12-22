import { and, asc, count, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { creatives, landingPages, products } from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";

/** Minimal product list for filter dropdowns. Full CRUD is a separate slice. */
export async function listProducts(): Promise<
  Array<{ id: string; name: string }>
> {
  const acct = await getActiveAccountId();
  return db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.accountId, acct), eq(products.status, "active")))
    .orderBy(asc(products.name));
}

/**
 * EVERY product of the active brand, archived ones included — for a picker
 * that filters existing records (the cleanup tool), where an archived
 * product's records are still there to find.
 */
export async function listAllProductOptions(): Promise<
  Array<{ id: string; name: string }>
> {
  const acct = await getActiveAccountId();
  return db
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(eq(products.accountId, acct))
    .orderBy(asc(products.name));
}

/**
 * Creative count per product for the Catalog admin table. Lives in the query
 * layer (not app/actions) on purpose: it used to be an export of a
 * `"use server"` module, which made it a publicly invokable endpoint with no
 * auth check — server actions are for mutations, reads belong here where only
 * server components (already behind auth) can reach them.
 */
export async function countCreativesPerProduct(): Promise<Map<string, number>> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({ productId: creatives.productId, c: count() })
    .from(creatives)
    .where(eq(creatives.accountId, acct))
    .groupBy(creatives.productId);
  return new Map(rows.map((r) => [r.productId, Number(r.c)]));
}

/** Landing pages registered under each product (2026-12, list 2.29: a
 *  product can't be deleted while any are). */
export async function countLandingPagesPerProduct(): Promise<Map<string, number>> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({ productId: landingPages.productId, c: count() })
    .from(landingPages)
    .where(and(eq(landingPages.accountId, acct), isNotNull(landingPages.productId)))
    .groupBy(landingPages.productId);
  return new Map(rows.map((r) => [String(r.productId), Number(r.c)]));
}

/**
 * What still uses a product — the delete guard (2026-12, list 2.29): a
 * product is deleted only when no creative and no landing page names it.
 * Takes the executor so the delete can ask inside its own transaction.
 */
export async function productUsage(
  exec: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  accountId: string,
  productId: string,
): Promise<{ creatives: number; landingPages: number }> {
  const [c] = await exec
    .select({ n: count() })
    .from(creatives)
    .where(and(eq(creatives.accountId, accountId), eq(creatives.productId, productId)));
  const [l] = await exec
    .select({ n: count() })
    .from(landingPages)
    .where(and(eq(landingPages.accountId, accountId), eq(landingPages.productId, productId)));
  return { creatives: Number(c?.n ?? 0), landingPages: Number(l?.n ?? 0) };
}

/** One row of the Catalog admin's product table. */
export interface ProductAdminRow {
  id: string;
  name: string;
  slug: string;
  status: "active" | "archived";
  createdAt: Date;
}

/**
 * Every product in the brand, active and archived, for the Catalog admin.
 *
 * `listProducts` above is deliberately not this: that one feeds filter
 * dropdowns and is scoped to ACTIVE products. The admin table has to show the
 * archived ones too, which is a different question and gets its own function
 * rather than a boolean argument.
 */
export async function listProductsForAdmin(): Promise<ProductAdminRow[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      status: products.status,
      createdAt: products.createdAt,
    })
    .from(products)
    .where(eq(products.accountId, acct))
    .orderBy(asc(products.name));
  return rows as ProductAdminRow[];
}
