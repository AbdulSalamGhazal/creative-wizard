"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { db } from "@/lib/db";
import { MAX_FILE_BYTES, FILE_TOO_LARGE_MESSAGE } from "@/csv/limits";
import { parseFile } from "@/csv/parse";
import { todayIso } from "@/lib/date-presets";
import { isolate } from "@/lib/bidi";
import {
  storeAdLinksSchema,
  storeAdSharingSchema,
  storePlanProductSchema,
  storeCostsSchema,
  storeProductCreateSchema,
  storeProductDeleteSchema,
  storeProductMergeSchema,
  storeProductRenameSchema,
  storeProductSheetTextSchema,
  storeSkuConfirmSchema,
  storeSkuMoveSchema,
} from "@/validators/store";
import {
  attachSkus,
  brandSkuKeys,
  confirmSkus,
  deleteEmptyStoreProduct,
  detachSkus,
  ensureStoreProduct,
  listStoreProducts,
  mergeStoreProducts,
  renameStoreProduct,
  storeProductInAccount,
  libraryProductsInAccount,
  replaceStoreCost,
  setAdLinks,
  setAdSharing,
  storeProductsInAccount,
  setPlanProduct,
  type StoreProductList,
} from "@/db/queries/store-costs";
import { readProductSheet, type SheetChanges } from "@/store/product-sheet";
import { brandPricingProducts } from "@/db/queries/price-structure";
import { libraryProductOf } from "@/db/queries/products";
import type { StoreValidationError } from "@/store/errors";

/**
 * Store → Products: the brand's products (2026-12-02) and their costs —
 * permission `config.store`, like Order fields. A cost is per unit, SAR, from
 * a day, on a product (every SKU of it) or on one SKU (its own, which wins);
 * a cost typed on the page replaces the target's history and applies to
 * every order (2026-12-04). The list's
 * own edits (create, rename, move SKUs, confirm new ones, merge, delete an
 * empty product) and the Products sheet (pasted or uploaded) are audited as
 * `store.products_update`; costs as `store.cost_set` / `store.cost_delete`.
 */

export interface StoreCostResult {
  ok: boolean;
  error?: string;
}

const STALE = "That product no longer exists. Reload to see the latest.";

function revalidateSafe() {
  try {
    revalidatePath("/store/products");
    revalidatePath("/price-structure/lab");
    revalidatePath("/price-structure/results");
    revalidatePath("/price-structure/plan");
    // Its products carry these names (2026-12-24).
    revalidatePath("/library");
  } catch (err) {
    console.warn("revalidatePath after a product change failed:", err);
  }
}

async function auditProducts(userId: string, what: string, meta: Record<string, unknown> = {}) {
  await logAudit({ action: AUDIT_ACTIONS.STORE_PRODUCTS_UPDATE, entityType: "store", actorUserId: userId, meta: { what, ...meta } });
}

/**
 * Save typed costs (one cell, or a pasted column): each REPLACES its target's
 * history and applies to every order (2026-12-04); null clears it. One
 * transaction, one audit row.
 */
export async function setStoreCosts(input: unknown): Promise<StoreCostResult & { saved?: number }> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeCostsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { items } = parsed.data;
    // Re-validate every product id against the brand BEFORE the transaction.
    const names = new Map<string, string>();
    for (const it of items) {
      if (!("productId" in it.target) || names.has(it.target.productId)) continue;
      const p = await storeProductInAccount(db, acct, it.target.productId);
      if (!p) return { ok: false, error: STALE };
      names.set(p.id, p.name);
    }
    await db.transaction(async (tx) => {
      for (const it of items) await replaceStoreCost(tx, acct, it.target, it.unitCost, me.id);
    });
    revalidateSafe();
    const label = (t: (typeof items)[number]["target"]) => ("productId" in t ? (names.get(t.productId) ?? t.productId) : t.sku);
    await logAudit({
      action: AUDIT_ACTIONS.STORE_COST_SET,
      entityType: "store",
      actorUserId: me.id,
      meta:
        items.length === 1
          ? { productKey: label(items[0]!.target), unitCost: items[0]!.unitCost, scope: "all orders" }
          : { count: items.length, changes: items.slice(0, 50).map((it) => `${label(it.target)}: ${it.unitCost ?? "cleared"}`) },
    });
    return { ok: true, saved: items.length };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_cost") };
  }
}

/**
 * Set a store product's "Ads from" (2026-12-04): the Library products whose
 * ad spend belongs to it. A Library product on several store products splits
 * its spend between them by net revenue, or by the percentages typed on the
 * Ad costs view (which a change of its list here clears).
 */
export async function setStoreProductAdLinks(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeAdLinksSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { storeProductId, libraryProductIds } = parsed.data;
    const p = await storeProductInAccount(db, acct, storeProductId);
    if (!p) return { ok: false, error: STALE };
    const ids = [...new Set(libraryProductIds)];
    const names = await libraryProductsInAccount(acct, ids);
    if (names.size !== ids.length) return { ok: false, error: "A Library product in that list isn't in this brand. Reload to see the latest." };
    await db.transaction((tx) => setAdLinks(tx, acct, p.id, ids));
    revalidateSafe();
    await auditProducts(me.id, `ads of “${p.name}” come from ${ids.length === 0 ? "nothing" : ids.map((i) => names.get(i)).join(", ")}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

/**
 * Who shares one advertised (Library) product's spend, by revenue or by typed
 * percentages (2026-12-24, Store → Products → Ad costs). What Pricing's CML
 * charges each product from the next render on, for every range.
 */
export async function saveAdSharing(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeAdSharingSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { libraryProductId, by, parts } = parsed.data;
    const lib = (await libraryProductsInAccount(acct, [libraryProductId])).get(libraryProductId);
    if (lib === undefined) return { ok: false, error: STALE };
    const names = await storeProductsInAccount(acct, parts.map((p) => p.storeProductId));
    if (names.size !== parts.length) return { ok: false, error: STALE };
    // One product takes it all either way, so it needs no typed 100%.
    const typed = by === "percent" && parts.length > 1;
    const rows = parts.map((p) => ({ storeProductId: p.storeProductId, pct: typed ? p.pct : null }));
    await db.transaction((tx) => setAdSharing(tx, acct, libraryProductId, rows));
    revalidateSafe();
    const to = rows.map((r) => `“${names.get(r.storeProductId)}”${r.pct === null ? "" : ` ${r.pct}%`}`).join(", ");
    await auditProducts(me.id, `ad costs of “${lib}” go to ${to || "no product"}${!typed && rows.length > 1 ? ", by revenue" : ""}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

/**
 * Set a store product's "Plan product" (2026-12-04): the Pricing product it
 * counts toward when Pricing · Plan compares the plan with what sold. The id
 * must be a product of one of the brand's versions.
 */
export async function setStoreProductPlanProduct(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storePlanProductSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { storeProductId, planProductId } = parsed.data;
    const p = await storeProductInAccount(db, acct, storeProductId);
    if (!p) return { ok: false, error: STALE };
    let label = "nothing";
    if (planProductId !== null) {
      const known = (await brandPricingProducts(acct)).find((x) => x.id === planProductId);
      if (!known) return { ok: false, error: "That Pricing product no longer exists. Reload to see the latest." };
      label = `“${known.name}”`;
    }
    await setPlanProduct(db, acct, p.id, planProductId);
    revalidateSafe();
    await auditProducts(me.id, `“${p.name}” counts toward ${label} in the plan`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function createStoreProduct(input: unknown): Promise<StoreCostResult & { id?: string }> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductCreateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { name, skus } = parsed.data;
    const p = await db.transaction(async (tx) => {
      const made = await ensureStoreProduct(tx, acct, name);
      await attachSkus(tx, acct, made.id, skus);
      return made;
    });
    revalidateSafe();
    await auditProducts(me.id, p.created ? `created “${name}”` : `added SKUs to “${name}”`, { skus: skus.slice(0, 50) });
    return { ok: true, id: p.id };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function renameStoreProductAction(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductRenameSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const before = await storeProductInAccount(db, acct, parsed.data.id);
    if (!before) return { ok: false, error: STALE };
    const done = await db.transaction((tx) => renameStoreProduct(tx, acct, parsed.data.id, parsed.data.name));
    if (done === "store") return { ok: false, error: `“${parsed.data.name}” is already a product. Merge into it instead.` };
    if (done === "library") return { ok: false, error: `The Library already has another product called “${parsed.data.name}”. Choose another name.` };
    revalidateSafe();
    await auditProducts(me.id, `renamed “${before.name}” to “${parsed.data.name}”`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function moveStoreSkus(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeSkuMoveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { skus, to } = parsed.data;
    let dest: string;
    if (to === null) dest = "Unassigned";
    else if ("productId" in to) {
      const p = await storeProductInAccount(db, acct, to.productId);
      if (!p) return { ok: false, error: STALE };
      dest = `“${p.name}”`;
    } else dest = `new “${to.newName}”`;
    await db.transaction(async (tx) => {
      if (to === null) await detachSkus(tx, acct, skus);
      else if ("productId" in to) await attachSkus(tx, acct, to.productId, skus);
      else await attachSkus(tx, acct, (await ensureStoreProduct(tx, acct, to.newName)).id, skus);
    });
    revalidateSafe();
    await auditProducts(me.id, `moved ${skus.length === 1 ? skus[0] : `${skus.length} SKUs`} to ${dest}`, { skus: skus.slice(0, 50) });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function confirmStoreSkus(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeSkuConfirmSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    await confirmSkus(db, acct, parsed.data.skus);
    revalidateSafe();
    await auditProducts(me.id, `confirmed ${parsed.data.skus.length === 1 ? parsed.data.skus[0] : `${parsed.data.skus.length} SKUs`}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function mergeStoreProductsAction(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductMergeSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const [from, into] = [await storeProductInAccount(db, acct, parsed.data.fromId), await storeProductInAccount(db, acct, parsed.data.intoId)];
    if (!from || !into) return { ok: false, error: STALE };
    // Pricing's products are picked by id: the one picked from the product that
    // goes must keep what it sold (its document isn't rewritten from here).
    const pricing = await brandPricingProducts(acct);
    const heir = pricing.some((x) => x.storeProductId === into.id) ? undefined : pricing.find((x) => x.storeProductId === from.id);
    await db.transaction((tx) => mergeStoreProducts(tx, acct, from.id, into.id, heir?.id ?? null));
    revalidateSafe();
    await auditProducts(me.id, `merged “${from.name}” into “${into.name}”`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

export async function deleteStoreProductAction(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductDeleteSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const p = await storeProductInAccount(db, acct, parsed.data.id);
    if (!p) return { ok: false, error: STALE };
    const lib = await libraryProductOf(db, acct, p.id);
    if (lib) return { ok: false, error: `The Library uses “${p.name}”. Delete it there first, or merge this product into another.` };
    if (!(await deleteEmptyStoreProduct(db, acct, p.id))) {
      return { ok: false, error: "Move its SKUs to another product first." };
    }
    revalidateSafe();
    await auditProducts(me.id, `deleted the empty product “${p.name}”`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}

// ── The Products sheet: paste or upload → preview → apply ─────────────────

/** One line of the preview: what applying would do. */
export interface SheetPreviewLine {
  kind: "move" | "new-product" | "product-cost" | "sku-cost";
  text: string;
}

export interface SheetPreview {
  ok: boolean;
  error?: string;
  rows: number;
  errors: StoreValidationError[];
  lines: SheetPreviewLine[];
  /** True when there is something to apply and nothing blocks it. */
  canApply: boolean;
}

async function sheetTable(input: unknown): Promise<{ ok: true; table: string[][]; notices: string[] } | { ok: false; error: string }> {
  if (input instanceof FormData) {
    const file = input.get("file");
    if (!(file instanceof File)) return { ok: false, error: "No file received." };
    if (file.size > MAX_FILE_BYTES) return { ok: false, error: FILE_TOO_LARGE_MESSAGE };
    const content = await file.arrayBuffer();
    const parsed = parseFile({ content, fileName: file.name, byteLength: content.byteLength });
    if (!parsed.ok) return { ok: false, error: parsed.error.message };
    return { ok: true, table: [parsed.header, ...parsed.rows], notices: parsed.warnings.map((w) => w.message) };
  }
  const t = storeProductSheetTextSchema.safeParse(input);
  if (!t.success) return { ok: false, error: t.error.issues[0]?.message ?? "Paste some rows first" };
  const parsed = parseFile({ content: t.data.text, fileName: "pasted.csv", byteLength: t.data.text.length });
  if (!parsed.ok) return { ok: false, error: parsed.error.message };
  return { ok: true, table: [parsed.header, ...parsed.rows], notices: [] };
}

/**
 * Read the sheet against the brand's list; the lines say what would change.
 * `changes` comes back holding ONLY those lines' writes — a row that restates
 * today's value is dropped here, so Apply writes exactly what the preview
 * listed (an unchanged cost row used to replace that product's dated history).
 */
async function planSheet(
  acct: string,
  table: string[][],
): Promise<{ changes: SheetChanges; errors: StoreValidationError[]; lines: SheetPreviewLine[]; list: StoreProductList }> {
  const today = todayIso();
  const [known, list] = [await brandSkuKeys(acct), await listStoreProducts(today)];
  const productOfSku = new Map<string, string>();
  for (const p of list.products) for (const s of p.skus) productOfSku.set(s.sku, p.name);
  const { changes, errors } = readProductSheet(table, known, (sku) => productOfSku.get(sku) ?? null);
  const names = new Set(list.products.map((p) => p.name));
  const productCost = new Map(list.products.map((p) => [p.name, p]));
  const own = new Map([...list.products.flatMap((p) => p.skus), ...list.unassigned].map((s) => [s.sku, s]));

  const lines: SheetPreviewLine[] = [];
  const newNames = new Set<string>();
  for (const [sku, name] of changes.assign) {
    if (productOfSku.get(sku) === name) {
      changes.assign.delete(sku);
      continue;
    }
    if (!names.has(name) && !newNames.has(name)) {
      newNames.add(name);
      lines.push({ kind: "new-product", text: `New product “${isolate(name)}”` });
    }
    lines.push({ kind: "move", text: `${isolate(sku)} → “${isolate(name)}”${productOfSku.has(sku) ? ` (from “${isolate(productOfSku.get(sku) ?? "")}”)` : ""}` });
  }
  for (const [name, c] of changes.productCosts) {
    const cur = productCost.get(name);
    if (cur && cur.currentCost !== null && cur.currentCost.toFixed(2) === Number(c.cost).toFixed(2)) {
      changes.productCosts.delete(name);
      continue;
    }
    lines.push({ kind: "product-cost", text: `“${isolate(name)}” costs ${Number(c.cost).toFixed(2)} SAR` });
  }
  for (const [sku, c] of changes.skuCosts) {
    const cur = own.get(sku);
    if (cur && cur.ownCost !== null && cur.ownCost.toFixed(2) === Number(c.cost).toFixed(2)) {
      changes.skuCosts.delete(sku);
      continue;
    }
    lines.push({ kind: "sku-cost", text: `${isolate(sku)} costs ${Number(c.cost).toFixed(2)} SAR (its own)` });
  }
  return { changes, errors, lines, list };
}

/** Preview a pasted (`{ text }`) or uploaded (FormData `file`) Products sheet. Writes nothing. */
export async function previewProductSheet(input: unknown): Promise<SheetPreview> {
  try {
    await requirePermission("config.store");
    const t = await sheetTable(input);
    if (!t.ok) return { ok: false, error: t.error, rows: 0, errors: [], lines: [], canApply: false };
    const acct = await getActiveAccountId();
    const { changes, errors, lines } = await planSheet(acct, t.table);
    return { ok: true, rows: changes.rows, errors, lines, canApply: lines.length > 0 && errors.length === 0 };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products"), rows: 0, errors: [], lines: [], canApply: false };
  }
}

/** Apply the sheet: re-read and re-checked here, then every change in one transaction. */
export async function applyProductSheet(input: unknown): Promise<StoreCostResult & { applied?: number }> {
  try {
    const me = await requirePermission("config.store");
    const t = await sheetTable(input);
    if (!t.ok) return { ok: false, error: t.error };
    const acct = await getActiveAccountId();
    const { changes, errors, lines, list } = await planSheet(acct, t.table);
    if (errors.length > 0) return { ok: false, error: `${errors.length} ${errors.length === 1 ? "row needs" : "rows need"} fixing first.` };
    if (lines.length === 0) return { ok: true, applied: 0 };
    const idOf = new Map(list.products.map((p) => [p.name, p.id]));
    await db.transaction(async (tx) => {
      const ensure = async (name: string) => {
        const id = idOf.get(name) ?? (await ensureStoreProduct(tx, acct, name)).id;
        idOf.set(name, id);
        return id;
      };
      const bySku = new Map<string, string[]>();
      for (const [sku, name] of changes.assign) bySku.set(name, [...(bySku.get(name) ?? []), sku]);
      for (const [name, skus] of bySku) await attachSkus(tx, acct, await ensure(name), skus);
      for (const [name, c] of changes.productCosts) {
        await replaceStoreCost(tx, acct, { productId: await ensure(name) }, c.cost, me.id);
      }
      for (const [sku, c] of changes.skuCosts) {
        await replaceStoreCost(tx, acct, { sku }, c.cost, me.id);
      }
    });
    revalidateSafe();
    await auditProducts(me.id, `applied a Products sheet: ${lines.length} ${lines.length === 1 ? "change" : "changes"}`, {
      changes: lines.slice(0, 50).map((l) => l.text),
    });
    return { ok: true, applied: lines.length };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_products") };
  }
}
