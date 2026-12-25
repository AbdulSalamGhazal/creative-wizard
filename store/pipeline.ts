import { err, type StoreValidationError } from "./errors";
import { parseStoreFile, parseStoreDate, parseStoreNumber } from "./parse";
import type { StoreField } from "./fields";

/**
 * Store-order validation pipeline — the parallel of `csv/pipeline.ts`, but with
 * EXPLICIT config-driven mapping (accepted headers from `store_order_fields`),
 * the three core fields, and per-type custom-field rules. Stages 1-2 fail fast
 * (parse / header mapping); stage 3 collects EVERY row error. All-or-nothing:
 * a non-empty error list rejects the whole file (nothing is written).
 */

export interface StorePipelineInput {
  content: ArrayBuffer | Uint8Array | string;
  byteLength?: number;
  fileName?: string;
  /** Field config (core + custom), any order. */
  fields: StoreField[];
  /** order_ids already in the DB for this account (for strict-reject / upsert split). */
  existingOrderIds: Set<string>;
  /**
   * The subset of `existingOrderIds` the Salla connector feed already holds.
   * THE FEED WINS on these: they are never an S051, in either mode, and the
   * write keeps the feed's date, total, source, channel and status — the file
   * only fills the columns the feed doesn't carry.
   */
  connectorHeldIds?: Set<string>;
  /** false → strict insert (existing id = row error); true → update existing, insert new. */
  upsert: boolean;
}

export interface StoreParsedRow {
  rowNumber: number;
  orderId: string;
  orderDate: string; // YYYY-MM-DD
  totalAmount: string; // fixed(2) numeric string for numeric(12,2)
  /** Custom-field values keyed by field key (typed: number | string). */
  attributes: Record<string, string | number>;
  /** upsert: true = this order exists and will be UPDATED; false = INSERT. */
  isUpdate: boolean;
  /** The connector feed holds this order — see `connectorHeldIds`. */
  connectorHeld?: boolean;
}

export type StorePipelineResult =
  | {
      ok: true;
      rows: StoreParsedRow[];
      newCount: number;
      updatedCount: number;
      /** Rows whose order the Salla feed already holds (not in `updatedCount`). */
      syncedCount: number;
      /** File columns that no field maps to (ignored, reported as info). */
      ignoredColumns: string[];
      /**
       * Configured CUSTOM fields that DO have a mapped column in this file.
       * The commit path needs this to tell "blank cell = clear the value" from
       * "column absent = leave the existing value alone" — an absent column
       * carries no instruction, so it must not wipe data on an upsert.
       */
      presentFieldKeys: string[];
      /** Configured custom fields with NO column here (reported as info). */
      absentFieldLabels: string[];
      /**
       * Per SYSTEM-REQUIRED field, how many accepted rows had a BLANK cell.
       * Information, not a problem: plenty of orders genuinely have no UTM
       * source. The upload review states it plainly (neutral tone, no warning
       * styling); only fields with a non-zero count are listed.
       */
      blankCounts: Array<{ key: string; label: string; count: number }>;
      warnings: StoreValidationError[];
    }
  | { ok: false; errors: StoreValidationError[]; warnings: StoreValidationError[] };

const norm = (s: string) => s.trim().toLowerCase();

/**
 * What `store_orders` can hold (db/schema.ts): `order_id varchar(64)` and
 * `total_amount numeric(12,2)`. Checked HERE, in stage 3, because a value past
 * either used to validate and then fail the whole commit with "Something went
 * wrong" (D8, 2026-10-23).
 */
export const ORDER_ID_MAX_LENGTH = 64;
export const TOTAL_AMOUNT_LIMIT = 1e10; // exclusive: 12 digits, 2 after the point

export function runStorePipeline(input: StorePipelineInput): StorePipelineResult {
  const warnings: StoreValidationError[] = [];

  // ── Stage 1: parse (fail fast) ────────────────────────────────────────────
  const parsed = parseStoreFile({
    content: input.content,
    byteLength: input.byteLength,
    fileName: input.fileName,
  });
  if (!parsed.ok) return { ok: false, errors: [parsed.error], warnings };
  // Parse-level notices (a multi-sheet workbook) travel with the rest.
  warnings.push(...parsed.warnings);
  const { header, rows, rowNumbers } = parsed;

  // ── Stage 2: header mapping (fail fast) ───────────────────────────────────
  // A duplicate header some field MAPS → ambiguous mapping. A duplicate of a
  // column no field reads is just ignored, like any unmapped column — it used
  // to fail the whole file (W1-13).
  const acceptedHeaders = new Set(input.fields.flatMap((f) => f.headers.map(norm)));
  const seenHeaders = new Set<string>();
  for (const h of header) {
    const k = norm(h);
    if (!k) continue;
    if (seenHeaders.has(k) && acceptedHeaders.has(k)) {
      return {
        ok: false,
        errors: [err("S011", `Duplicate column header in the file: \`${h}\`.`)],
        warnings,
      };
    }
    seenHeaders.add(k);
  }
  const headerLookup = new Map<string, number>();
  header.forEach((h, i) => {
    const k = norm(h);
    if (k && !headerLookup.has(k)) headerLookup.set(k, i);
  });

  const fieldIndex = new Map<string, number>(); // field key → column index
  const usedColumns = new Set<number>();
  const missing: StoreValidationError[] = [];

  for (const field of input.fields) {
    let colIndex: number | undefined;
    for (const accepted of field.headers) {
      const idx = headerLookup.get(norm(accepted));
      if (idx !== undefined) {
        colIndex = idx;
        break;
      }
    }
    if (colIndex === undefined) {
      if (field.required) {
        const wanted =
          field.headers.length > 0
            ? field.headers.map((h) => `\`${h}\``).join(" / ")
            : "(no accepted headers configured — set one in Uploads and fields → Order fields)";
        missing.push(
          err(
            "S010",
            `Required field "${field.label}" has no matching column. Expected header: ${wanted}.`,
            { field: field.key },
          ),
        );
      }
      continue;
    }
    fieldIndex.set(field.key, colIndex);
    usedColumns.add(colIndex);
  }
  if (missing.length > 0) return { ok: false, errors: missing, warnings };

  // Unmapped file columns → ignored (info).
  const ignoredColumns: string[] = [];
  header.forEach((h, i) => {
    if (h.trim() && !usedColumns.has(i)) {
      ignoredColumns.push(h);
      warnings.push(err("S060", `Column ignored (no field maps to it): \`${h}\`.`));
    }
  });

  const cell = (row: string[], key: string): string => {
    const idx = fieldIndex.get(key);
    return idx === undefined ? "" : (row[idx] ?? "").trim();
  };
  const customFields = input.fields.filter(
    (f) => !f.core && fieldIndex.has(f.key),
  );

  // ── Stage 3: per-row validation (collect all) ─────────────────────────────
  const errors: StoreValidationError[] = [];
  const accepted: StoreParsedRow[] = [];
  const idToRows = new Map<string, number[]>(); // for intra-file dup detection
  /** field key → rows whose cell was blank (system-required fields only). */
  const blanks = new Map<string, number>();

  rows.forEach((row, i) => {
    const rowNumber = rowNumbers[i]!;

    const orderId = cell(row, "order_id");
    if (!orderId) {
      errors.push(err("S020", `Row ${rowNumber}: order_id is blank.`, { row: rowNumber }));
    } else if (orderId.length > ORDER_ID_MAX_LENGTH) {
      errors.push(
        err("S021", `Row ${rowNumber}: Order ID is longer than ${ORDER_ID_MAX_LENGTH} characters.`, {
          row: rowNumber,
          value: orderId,
        }),
      );
    } else {
      const arr = idToRows.get(orderId);
      if (arr) arr.push(rowNumber);
      else idToRows.set(orderId, [rowNumber]);
    }

    const rawDate = cell(row, "order_date");
    const orderDate = parseStoreDate(rawDate);
    if (!orderDate) {
      errors.push(
        err("S030", `Row ${rowNumber}: order_date \`${rawDate}\` is not a valid date (YYYY-MM-DD).`, {
          row: rowNumber,
          value: rawDate,
        }),
      );
    }

    const rawAmount = cell(row, "total_amount");
    const amount = parseStoreNumber(rawAmount);
    if (amount === null) {
      errors.push(
        err("S040", `Row ${rowNumber}: total_amount \`${rawAmount}\` is not a number.`, {
          row: rowNumber,
          value: rawAmount,
        }),
      );
    } else if (Math.abs(Number(amount.toFixed(2))) >= TOTAL_AMOUNT_LIMIT) {
      errors.push(
        err("S041", `Row ${rowNumber}: Order total is too large to store.`, {
          row: rowNumber,
          value: rawAmount,
        }),
      );
    }

    // Custom fields.
    const attributes: Record<string, string | number> = {};
    for (const f of customFields) {
      const raw = cell(row, f.key);
      if (!raw) {
        // A SYSTEM-REQUIRED field requires its COLUMN (S010 above), not a value
        // in every row — a blank is counted and reported, never an error.
        if (f.systemRequired) {
          blanks.set(f.key, (blanks.get(f.key) ?? 0) + 1);
        } else if (f.required) {
          errors.push(
            err("S042", `Row ${rowNumber}: required field "${f.label}" is blank.`, {
              row: rowNumber,
              field: f.key,
            }),
          );
        }
        continue;
      }
      if (f.type === "number") {
        const n = parseStoreNumber(raw);
        if (n === null) {
          errors.push(
            err("S043", `Row ${rowNumber}: "${f.label}" \`${raw}\` is not a number.`, {
              row: rowNumber,
              field: f.key,
              value: raw,
            }),
          );
        } else {
          attributes[f.key] = n;
        }
      } else if (f.type === "date") {
        const d = parseStoreDate(raw);
        if (!d) {
          errors.push(
            err("S043", `Row ${rowNumber}: "${f.label}" \`${raw}\` is not a valid date.`, {
              row: rowNumber,
              field: f.key,
              value: raw,
            }),
          );
        } else {
          attributes[f.key] = d;
        }
      } else {
        attributes[f.key] = raw;
      }
    }

    // Keep the candidate row even if it has errors; the final gate rejects the
    // whole file if `errors` is non-empty, so we never emit a partial commit.
    accepted.push({
      rowNumber,
      orderId,
      orderDate: orderDate ?? "",
      totalAmount: amount === null ? "0" : amount.toFixed(2),
      attributes,
      isUpdate: false, // set below
    });
  });

  // ── Stage 4: intra-file duplicates ────────────────────────────────────────
  for (const [orderId, rowNums] of idToRows) {
    if (rowNums.length > 1) {
      errors.push(
        err("S050", `Rows ${rowNums.join(", ")}: duplicate order_id \`${orderId}\` within the file.`, {
          rows: rowNums,
          value: orderId,
        }),
      );
    }
  }

  // ── Stage 5: existing ids (strict reject / upsert split) ──────────────────
  let newCount = 0;
  let updatedCount = 0;
  let syncedCount = 0;
  for (const r of accepted) {
    if (!r.orderId) continue;
    const exists = input.existingOrderIds.has(r.orderId);
    if (exists && input.connectorHeldIds?.has(r.orderId)) {
      // The feed holds it: an update that only fills the extra columns,
      // whatever the mode — an export taken after go-live always contains
      // such orders, and refusing the file for them would end uploads.
      r.isUpdate = true;
      r.connectorHeld = true;
      syncedCount++;
    } else if (exists && !input.upsert) {
      errors.push(
        err("S051", `Row ${r.rowNumber}: order_id \`${r.orderId}\` is already imported. Enable upsert to update it.`, {
          row: r.rowNumber,
          value: r.orderId,
        }),
      );
    } else if (exists) {
      r.isUpdate = true;
      updatedCount++;
    } else {
      newCount++;
    }
  }

  if (errors.length > 0) return { ok: false, errors, warnings };
  const presentFieldKeys = customFields.map((f) => f.key);
  const absentFieldLabels = input.fields
    .filter((f) => !f.core && !fieldIndex.has(f.key))
    .map((f) => f.label);
  // Only fields that actually had blanks are reported — "0 without a channel"
  // is noise.
  const blankCounts = input.fields
    .filter((f) => f.systemRequired && (blanks.get(f.key) ?? 0) > 0)
    .map((f) => ({ key: f.key, label: f.label, count: blanks.get(f.key) ?? 0 }));

  return {
    ok: true,
    rows: accepted,
    newCount,
    updatedCount,
    syncedCount,
    ignoredColumns,
    presentFieldKeys,
    absentFieldLabels,
    blankCounts,
    warnings,
  };
}
