import { neutralizeFormula } from "@/lib/csv-export";
import { err, type StoreValidationError } from "./errors";

/**
 * The cost file (2026-12-28, user: "column 1 the SKU, column 2 the cost, and
 * that's it"). Two columns, CSV or Excel through `csv/parse.ts`. Pure: the
 * action passes the rows and the SKUs the brand knows; the result is one cost
 * per SKU and the rows that block the file.
 *
 * Unlike the Products sheet, a SKU nobody ordered yet is NOT refused: its
 * cost is kept and applies by itself with the SKU's first order (the caller
 * sorts known from waiting). A header row is optional — it is one when a cell
 * names the SKU column; then the cost column is the one named cost, else the
 * one right after the SKU. Without a header: column 1, column 2.
 *
 * A blank cost cell changes nothing. The same SKU twice is read once when the
 * costs agree and refused (S072) when they differ. A cost covers every order,
 * past and future, like a typed one.
 */

const SKU_HEADERS = new Set(["sku", "sku code", "sku_code", "رمز المنتج", "الرمز"]);
const COST_HEADERS = new Set(["cost", "unit cost", "unit_cost", "sku cost", "sku_cost", "cost (sar)", "cost sar", "التكلفة", "تكلفة"]);

const COST = /^\d{1,9}(\.\d{1,2})?$/;

/** A cost cell as typed: commas and a trailing "SAR" tolerated. */
function costOf(raw: string): string | null {
  const v = raw.trim().replace(/,/g, "").replace(/\s*(sar|ر\.?س\.?)$/i, "");
  return COST.test(v) ? Number(v).toFixed(2) : null;
}

/** How two SKUs are compared for "looks like": capitals and spaces dropped. */
export function looseSku(sku: string): string {
  return sku.toLowerCase().replace(/\s+/g, "");
}

export interface CostFileResult {
  /** SKU → its cost (two decimals) and the file row it came from. */
  costs: Map<string, { cost: string; row: number }>;
  /** Data rows read (blank rows skipped). */
  rows: number;
  /** Rows with a SKU and an empty cost cell: they change nothing. */
  blank: number;
  errors: StoreValidationError[];
}

/**
 * `fileRows` = each table row's number in the FILE (the parser drops blank
 * lines, so a position is not a row number); without it, the position.
 */
export function readCostFile(table: readonly (readonly string[])[], fileRows?: readonly number[]): CostFileResult {
  const out: CostFileResult = { costs: new Map(), rows: 0, blank: 0, errors: [] };
  const numbered = table.map((r, i) => ({ r, n: fileRows?.[i] ?? i + 1 })).filter(({ r }) => r.some((c) => c.trim() !== ""));
  const rows = numbered.map((x) => x.r);
  if (rows.length === 0) return out;

  const head = rows[0]!.map((c) => c.trim().toLowerCase());
  const skuAt = head.findIndex((c) => SKU_HEADERS.has(c));
  const namedCostAt = head.findIndex((c) => COST_HEADERS.has(c));
  const hasHeader = skuAt !== -1 || namedCostAt !== -1;
  if (hasHeader && skuAt === -1) {
    out.errors.push(err("S070", "The file has no SKU column. Put the SKU in column 1 and the cost in column 2."));
    return out;
  }
  const skuCol = hasHeader ? skuAt : 0;
  const costCol = hasHeader ? (namedCostAt !== -1 ? namedCostAt : skuAt + 1) : 1;
  const body = hasHeader ? numbered.slice(1) : numbered;
  if (!rows.some((r) => r.length > costCol)) {
    out.errors.push(err("S077", "The file has no cost column. Put the SKU in column 1 and the cost in SAR in column 2."));
    return out;
  }
  const cell = (r: readonly string[], i: number) => {
    const v = (r[i] ?? "").trim();
    // Undo the download's formula guard: "'=X" was written for "=X".
    return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
  };

  body.forEach(({ r, n: row }) => {
    out.rows += 1;
    const sku = cell(r, skuCol);
    const raw = cell(r, costCol);
    if (!sku) {
      if (raw) out.errors.push(err("S078", `Row ${row}: the cost “${raw}” has no SKU beside it.`, { row, field: "sku", value: raw }));
      return;
    }
    if (!raw) {
      out.blank += 1;
      return;
    }
    const cost = costOf(raw);
    if (cost === null) {
      out.errors.push(err("S073", `Row ${row}: “${raw}” is not a cost in SAR, like 84 or 84.50.`, { row, field: "cost", value: raw }));
      return;
    }
    const first = out.costs.get(sku);
    if (first && first.cost !== cost) {
      out.errors.push(
        err("S072", `Row ${row}: “${sku}” is already on row ${first.row} with another cost (${first.cost}). One cost per SKU.`, { row, field: "sku", value: sku }),
      );
      return;
    }
    if (!first) out.costs.set(sku, { cost, row });
  });
  return out;
}

function csvCell(v: string): string {
  const s = String(neutralizeFormula(v));
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The download: every SKU with the cost it has today (blank = none), ready to fill in and upload back. */
export function costFileCsv(rows: readonly { sku: string; cost: number | null }[]): string {
  const lines = ["sku,cost"];
  for (const r of rows) lines.push(`${csvCell(r.sku)},${r.cost === null ? "" : r.cost.toFixed(2)}`);
  // BOM: Excel opens UTF-8 correctly only with it.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
