import { and, asc, count, eq, isNotNull, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { creatives, landingPages, products, storeProductAdLinks, storeProducts } from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { slugify } from "@/lib/url";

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

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A product's name comes from Store → Products (2026-12-24). Give the Library
 * product `id` that name and the slug that follows it (unique in the brand).
 * "taken" when ANOTHER Library product already has the name.
 */
export async function nameLibraryProduct(exec: Exec, acct: string, id: string, name: string): Promise<{ slug: string } | "taken"> {
  const [clash] = await exec
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.accountId, acct), eq(products.name, name), ne(products.id, id)))
    .limit(1);
  if (clash) return "taken";
  const slug = await freeProductSlug(exec, acct, name, id);
  await exec
    .update(products)
    .set({ name, slug, updatedAt: new Date() })
    .where(and(eq(products.accountId, acct), eq(products.id, id)));
  return { slug };
}

/** The slug of a name, `-2`, `-3`… when another product of the brand has it. */
export async function freeProductSlug(exec: Exec, acct: string, name: string, exceptId?: string): Promise<string> {
  const base = slugify(name, "product", 255);
  const rows = await exec
    .select({ id: products.id, slug: products.slug })
    .from(products)
    .where(eq(products.accountId, acct));
  const taken = new Set(rows.filter((r) => r.id !== exceptId).map((r) => r.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base.slice(0, 250)}-${i}`;
  return slug;
}

/** The Library product picked from a Store product, or null. */
export async function libraryProductOf(exec: Exec, acct: string, storeProductId: string): Promise<{ id: string; name: string } | null> {
  const [row] = await exec
    .select({ id: products.id, name: products.name })
    .from(products)
    .where(and(eq(products.accountId, acct), eq(products.storeProductId, storeProductId)));
  return row ?? null;
}

/** Its ads are that Store product's, unless somebody already said whose they are. */
export async function linkOwnAds(exec: Exec, acct: string, libraryProductId: string, storeProductId: string): Promise<void> {
  const [any] = await exec
    .select({ id: storeProductAdLinks.id })
    .from(storeProductAdLinks)
    .where(and(eq(storeProductAdLinks.accountId, acct), eq(storeProductAdLinks.libraryProductId, libraryProductId)))
    .limit(1);
  if (!any) await exec.insert(storeProductAdLinks).values({ accountId: acct, storeProductId, libraryProductId });
}

/** The Store products no Library product is picked from yet — what "Add product" offers. */
export async function storeProductsNotInLibrary(): Promise<Array<{ id: string; name: string }>> {
  const acct = await getActiveAccountId();
  const picked = db
    .select({ id: products.storeProductId })
    .from(products)
    .where(and(eq(products.accountId, acct), isNotNull(products.storeProductId)));
  const [all, taken] = [
    await db
      .select({ id: storeProducts.id, name: storeProducts.name })
      .from(storeProducts)
      .where(eq(storeProducts.accountId, acct))
      .orderBy(asc(storeProducts.name)),
    new Set((await picked).map((r) => r.id)),
  ];
  return all.filter((p) => !taken.has(p.id));
}

/** One row of the Catalog admin's product table. */
export interface ProductAdminRow {
  id: string;
  name: string;
  status: "active" | "archived";
  /** The Store product it is named by, or null (from before, not picked yet). */
  storeProductId: string | null;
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
      status: products.status,
      storeProductId: products.storeProductId,
      createdAt: products.createdAt,
    })
    .from(products)
    .where(eq(products.accountId, acct))
    .orderBy(asc(products.name));
  return rows as ProductAdminRow[];
}
