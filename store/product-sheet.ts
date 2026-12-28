import { neutralizeFormula } from "@/lib/csv-export";
import { err, type StoreValidationError } from "./errors";

/**
 * The Products sheet (2026-12-02, user: "copy and paste multiple cells… and a
 * template to download and fill"). ONE reader for both ways in — rows pasted
 * from a spreadsheet and an uploaded template (CSV or Excel, through
 * `csv/parse.ts`) — so they can never disagree. Pure: the action passes the
 * rows, the brand's SKUs and today; the result is the changes to preview and
 * the errors that block them.
 *
 * Columns, by header (any order, any case) — or, with no header row, in the
 * template's order (so rows copied from the template paste as they are):
 *   sku · salla_name (read-only, ignored) · product · product_cost · sku_cost
 * A blank cell changes nothing. A cost applies to every order, past and
 * future (2026-12-04, user decision): it replaces the target's history. Any
 * other column (an old template's `from`) is ignored.
 *
 * A SKU no order carries is NEVER refused (2026-12-28, user: "it should
 * accept every SKU, even if there is no order of it"): its cost is kept on
 * the SKU and waits for the first order, exactly like the cost file. A
 * waiting SKU cannot join a product yet, so a product name on its row is
 * skipped and said so (S080); a cost on its row — `sku_cost`, else
 * `product_cost` — is the SKU's own.
 *
 * TWO COLUMNS — SKU and cost, under the headers `sku, cost` or with no header
 * at all — are read as the cost file reads them: the cost is the SKU's own.
 * (Pasting those two columns is what a person does first; under the template's
 * order the second column is the ignored Salla name, so the paste did nothing.)
 */

export const SHEET_COLUMNS = ["sku", "salla_name", "product", "product_cost", "sku_cost"] as const;
type Column = (typeof SHEET_COLUMNS)[number];

const ALIASES: Record<string, Column> = {
  sku: "sku",
  salla_name: "salla_name",
  "salla name": "salla_name",
  product: "product",
  product_cost: "product_cost",
  "product cost": "product_cost",
  cost: "product_cost",
  sku_cost: "sku_cost",
  "sku cost": "sku_cost",
  own_cost: "sku_cost",
  "own cost": "sku_cost",
};

const COST = /^\d{1,9}(\.\d{1,2})?$/;

/** A cost header that names no target: beside a lone SKU column it is the SKU's own cost. */
const PLAIN_COST = new Set(["cost", "unit cost", "unit_cost", "cost (sar)", "cost sar", "التكلفة", "تكلفة"]);

export interface SheetCost {
  cost: string;
}

export interface SheetChanges {
  /** SKU → the product name it should be in. */
  assign: Map<string, string>;
  /** Product name → its cost from a day. */
  productCosts: Map<string, SheetCost & { row: number }>;
  /** SKU → its own cost from a day. */
  skuCosts: Map<string, SheetCost>;
  /** Data rows read (blank rows skipped). */
  rows: number;
}

export interface SheetResult {
  changes: SheetChanges;
  errors: StoreValidationError[];
  /** What was read but could not be placed yet (S080). Never blocks. */
  warnings: StoreValidationError[];
}

/** A cost cell as typed: commas and a trailing "SAR" tolerated. */
function costOf(raw: string): string | null {
  const v = raw.trim().replace(/,/g, "").replace(/\s*(sar|ر\.?س\.?)$/i, "");
  return COST.test(v) ? v : null;
}

/**
 * Read the sheet. `currentProductOf` says which product a SKU is in today
 * (for a product cost on a row whose product cell is blank).
 */
export function readProductSheet(
  table: readonly (readonly string[])[],
  knownSkus: ReadonlySet<string>,
  currentProductOf: (sku: string) => string | null,
): SheetResult {
  const changes: SheetChanges = { assign: new Map(), productCosts: new Map(), skuCosts: new Map(), rows: 0 };
  const errors: StoreValidationError[] = [];
  const warnings: StoreValidationError[] = [];
  const rows = table.filter((r) => r.some((c) => c.trim() !== ""));
  if (rows.length === 0) return { changes, errors, warnings };

  // A header row names its columns; without one, the template's order.
  const head = rows[0]!.map((c) => ALIASES[c.trim().toLowerCase()]);
  const hasHeader = head.includes("sku");
  const colOf = new Map<Column, number>();
  if (hasHeader) head.forEach((c, i) => c && !colOf.has(c) && colOf.set(c, i));
  else SHEET_COLUMNS.forEach((c, i) => colOf.set(c, i));
  // Two columns, SKU and cost: the cost is the SKU's own (see the header comment).
  const titles = rows[0]!.map((c) => c.trim().toLowerCase());
  const lone = titles.findIndex((c) => PLAIN_COST.has(c));
  if (hasHeader && titles.filter(Boolean).length === 2 && lone >= 0) {
    colOf.delete("product_cost");
    colOf.set("sku_cost", lone);
  } else if (!hasHeader && rows.every((r) => r.slice(2).every((c) => c.trim() === "")) && rows.some((r) => costOf(r[1] ?? "") !== null)) {
    colOf.clear();
    colOf.set("sku", 0).set("sku_cost", 1);
  }
  // A row of column names without a SKU among them is a header missing its key column.
  if (!colOf.has("sku") || (!hasHeader && head.filter(Boolean).length >= 2)) {
    errors.push(err("S070", "The sheet has no SKU column. Download the template, or paste rows that start with the SKU."));
    return { changes, errors, warnings };
  }
  const body = hasHeader ? rows.slice(1) : rows;
  const cell = (r: readonly string[], c: Column) => {
    const i = colOf.get(c);
    const v = i === undefined ? "" : (r[i] ?? "").trim();
    // Undo the template's formula guard (`csvCell`): "'=X" was written for "=X".
    return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
  };

  const seen = new Map<string, number>();
  body.forEach((r, i) => {
    const row = i + (hasHeader ? 2 : 1);
    changes.rows += 1;
    const sku = cell(r, "sku");
    if (!sku) return;
    const first = seen.get(sku);
    if (first !== undefined) {
      errors.push(err("S072", `Row ${row}: “${sku}” is already on row ${first}.`, { row, field: "sku", value: sku }));
      return;
    }
    seen.set(sku, row);

    if (!knownSkus.has(sku)) {
      // No order carries it yet: its cost waits on the SKU; a product has to wait for the SKU itself.
      const joins = cell(r, "product");
      const own = cell(r, "sku_cost");
      const raw = own || cell(r, "product_cost");
      if (raw) {
        const cost = costOf(raw);
        if (cost === null) {
          errors.push(err("S073", `Row ${row}: “${raw}” is not a cost in SAR, like 84 or 84.50.`, { row, field: own ? "sku_cost" : "product_cost", value: raw }));
          return;
        }
        changes.skuCosts.set(sku, { cost });
      }
      if (joins || (own && cell(r, "product_cost"))) {
        warnings.push(
          err(
            "S080",
            raw
              ? `Row ${row}: no order carries “${sku}” yet. Its cost waits for the first order; ${joins ? "its product was" : "its product cost was"} skipped, so set that once it has sold.`
              : `Row ${row}: no order carries “${sku}” yet, so it can't join “${joins}”. Set its product once it has sold.`,
            { row, field: "product", value: sku },
          ),
        );
      }
      return;
    }

    const product = cell(r, "product");
    if (product) changes.assign.set(sku, product);

    const rawP = cell(r, "product_cost");
    if (rawP) {
      const cost = costOf(rawP);
      const target = product || currentProductOf(sku);
      if (cost === null) {
        errors.push(err("S073", `Row ${row}: “${rawP}” is not a cost in SAR, like 84 or 84.50.`, { row, field: "product_cost", value: rawP }));
      } else if (!target) {
        errors.push(err("S076", `Row ${row}: “${sku}” has no product, so its product cost has nowhere to go. Fill in the product.`, { row, field: "product", value: sku }));
      } else {
        const prev = changes.productCosts.get(target);
        if (prev && prev.cost !== cost) {
          errors.push(
            err("S075", `Row ${row}: “${target}” costs ${prev.cost} on row ${prev.row}, and ${cost} here. One cost per product.`, {
              row,
              field: "product_cost",
              value: rawP,
            }),
          );
        } else if (!prev) changes.productCosts.set(target, { cost, row });
      }
    }

    const rawS = cell(r, "sku_cost");
    if (rawS) {
      const cost = costOf(rawS);
      if (cost === null) errors.push(err("S073", `Row ${row}: “${rawS}” is not a cost in SAR, like 84 or 84.50.`, { row, field: "sku_cost", value: rawS }));
      else changes.skuCosts.set(sku, { cost });
    }
  });
  return { changes, errors, warnings };
}

/**
 * A cell for the template file: formula-neutralized like every other export
 * (a SKU or Salla name starting with = + - @ gains a leading apostrophe, so a
 * spreadsheet shows it instead of running it), then quoted when it holds a
 * comma, quote or line break. The reader strips that apostrophe back off, so
 * the template still round-trips.
 */
function csvCell(v: string): string {
  const s = String(neutralizeFormula(v));
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The template: every SKU with its product and today's costs, ready to edit. */
export function productSheetCsv(
  rows: readonly { sku: string; sallaName: string | null; product: string | null; productCost: number | null; skuCost: number | null }[],
): string {
  const lines = [SHEET_COLUMNS.join(",")];
  for (const r of rows) {
    lines.push(
      [r.sku, r.sallaName ?? "", r.product ?? "", r.productCost === null ? "" : r.productCost.toFixed(2), r.skuCost === null ? "" : r.skuCost.toFixed(2)]
        .map(csvCell)
        .join(","),
    );
  }
  // BOM: Excel opens UTF-8 (Arabic names) correctly only with it.
  return `﻿${lines.join("\r\n")}\r\n`;
}
