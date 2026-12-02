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
  storeProductCostDeleteSchema,
  storeProductCostSchema,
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
  deleteStoreProductCost,
  detachSkus,
  ensureStoreProduct,
  listStoreProducts,
  mergeStoreProducts,
  renameStoreProduct,
  storeProductInAccount,
  upsertStoreProductCost,
  type StoreProductList,
} from "@/db/queries/store-costs";
import { readProductSheet, type SheetChanges } from "@/store/product-sheet";
import type { StoreValidationError } from "@/store/errors";

/**
 * Store → Product costs: the brand's products (2026-12-02) and their costs —
 * permission `config.store`, like Order fields. A cost is per unit, SAR, from
 * a day, on a product (every SKU of it) or on one SKU (its own, which wins);
 * saving the same target and day again replaces that day's cost. The list's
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
    revalidatePath("/store/costs");
    revalidatePath("/price-structure/actual");
  } catch (err) {
    console.warn("revalidatePath after a product change failed:", err);
  }
}

async function auditProducts(userId: string, what: string, meta: Record<string, unknown> = {}) {
  await logAudit({ action: AUDIT_ACTIONS.STORE_PRODUCTS_UPDATE, entityType: "store", actorUserId: userId, meta: { what, ...meta } });
}

export async function setStoreProductCost(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductCostSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { target, unitCost, effectiveFrom } = parsed.data;
    let label: string;
    if ("productId" in target) {
      const p = await storeProductInAccount(db, acct, target.productId);
      if (!p) return { ok: false, error: STALE };
      label = p.name;
    } else label = target.sku;
    await upsertStoreProductCost(db, { accountId: acct, target, unitCost, effectiveFrom, userId: me.id });
    revalidateSafe();
    await logAudit({
      action: AUDIT_ACTIONS.STORE_COST_SET,
      entityType: "store",
      actorUserId: me.id,
      meta: { productKey: label, scope: "productId" in target ? "product" : "sku", unitCost, effectiveFrom },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_cost") };
  }
}

export async function deleteStoreProductCostAction(input: unknown): Promise<StoreCostResult> {
  try {
    const me = await requirePermission("config.store");
    const parsed = storeProductCostDeleteSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const gone = await deleteStoreProductCost(acct, parsed.data.id);
    if (!gone) return { ok: false, error: "That cost was already removed. Reload to see the latest." };
    revalidateSafe();
    await logAudit({ action: AUDIT_ACTIONS.STORE_COST_DELETE, entityType: "store", actorUserId: me.id, meta: gone });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_cost") };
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
    if (!(await renameStoreProduct(db, acct, parsed.data.id, parsed.data.name))) {
      return { ok: false, error: `“${parsed.data.name}” is already a product. Merge into it instead.` };
    }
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
    await db.transaction((tx) => mergeStoreProducts(tx, acct, from.id, into.id));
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

/** Read the sheet against the brand's list; the lines say what would change. */
async function planSheet(
  acct: string,
  table: string[][],
): Promise<{ changes: SheetChanges; errors: StoreValidationError[]; lines: SheetPreviewLine[]; list: StoreProductList }> {
  const today = todayIso();
  const [known, list] = [await brandSkuKeys(acct), await listStoreProducts(today)];
  const productOfSku = new Map<string, string>();
  for (const p of list.products) for (const s of p.skus) productOfSku.set(s.sku, p.name);
  const { changes, errors } = readProductSheet(table, known, (sku) => productOfSku.get(sku) ?? null, today);
  const names = new Set(list.products.map((p) => p.name));
  const productCost = new Map(list.products.map((p) => [p.name, p]));
  const own = new Map([...list.products.flatMap((p) => p.skus), ...list.unassigned].map((s) => [s.sku, s]));

  const lines: SheetPreviewLine[] = [];
  const newNames = new Set<string>();
  for (const [sku, name] of changes.assign) {
    if (productOfSku.get(sku) === name) continue;
    if (!names.has(name) && !newNames.has(name)) {
      newNames.add(name);
      lines.push({ kind: "new-product", text: `New product “${isolate(name)}”` });
    }
    lines.push({ kind: "move", text: `${isolate(sku)} → “${isolate(name)}”${productOfSku.has(sku) ? ` (from “${isolate(productOfSku.get(sku) ?? "")}”)` : ""}` });
  }
  for (const [name, c] of changes.productCosts) {
    const cur = productCost.get(name);
    if (cur && cur.currentCost !== null && cur.currentCost.toFixed(2) === Number(c.cost).toFixed(2) && cur.currentFrom === c.from) continue;
    lines.push({ kind: "product-cost", text: `“${isolate(name)}” costs ${Number(c.cost).toFixed(2)} SAR from ${c.from}` });
  }
  for (const [sku, c] of changes.skuCosts) {
    const cur = own.get(sku);
    if (cur && cur.ownCost !== null && cur.ownCost.toFixed(2) === Number(c.cost).toFixed(2) && cur.ownFrom === c.from) continue;
    lines.push({ kind: "sku-cost", text: `${isolate(sku)} costs ${Number(c.cost).toFixed(2)} SAR from ${c.from} (its own)` });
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
        await upsertStoreProductCost(tx, { accountId: acct, target: { productId: await ensure(name) }, unitCost: c.cost, effectiveFrom: c.from, userId: me.id });
      }
      for (const [sku, c] of changes.skuCosts) {
        await upsertStoreProductCost(tx, { accountId: acct, target: { sku }, unitCost: c.cost, effectiveFrom: c.from, userId: me.id });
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
