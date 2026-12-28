/**
 * Store-order upload error catalog — the SECOND catalog in the app (the ads
 * pipeline has its own in `csv/errors.ts`). Codes are S-prefixed and grouped by
 * band: S00x file integrity, S01x header mapping, S02x-S04x per-field, S05x
 * duplicates/already-imported, S06x info, S07x the Products sheet and the cost
 * file (Store → Products, pasted or uploaded). Same structure as the ads taxonomy
 * (code → severity, fully-rendered message per site) but a distinct namespace.
 */

export const storeErrorCodes = {
  S001: "FATAL", // file too large
  S002: "FATAL", // unparseable file
  S003: "FATAL", // no data rows
  S004: "FATAL", // bad encoding
  S010: "FATAL", // required field's accepted header absent from the file
  S011: "FATAL", // duplicate header in the file
  S020: "ERROR", // order_id blank
  S021: "ERROR", // order_id longer than the column holds (64)
  S030: "ERROR", // order_date invalid / unparseable
  S040: "ERROR", // total_amount not numeric
  S041: "ERROR", // total_amount too large for numeric(12,2)
  S042: "ERROR", // required custom field missing a value
  S043: "ERROR", // custom field wrong type (number/date)
  S050: "ERROR", // duplicate order_id within the file
  S051: "ERROR", // order_id already imported (strict, non-upsert mode)
  S060: "WARNING", // file column ignored (no field maps to it)
  S061: "WARNING", // workbook had several sheets; the first one was read
  // S07x — the Products sheet (Store → Product costs: paste or template, 2026-12-02)
  S070: "FATAL", // no SKU column
  // S071 retired 2026-12-28: a SKU no order carries is no longer refused anywhere —
  // its cost waits for the SKU's first order (S080 says what could not wait with it)
  S072: "ERROR", // the same SKU twice
  S073: "ERROR", // a cost that is not a SAR amount
  // S074 retired 2026-12-04: the sheet has no date (a cost covers every order)
  S075: "ERROR", // one product given two different costs
  S076: "ERROR", // a product cost on a SKU with no product
  // The cost file (two columns: SKU, cost — 2026-12-28). It reuses S070, S072
  // and S073; an unknown SKU is never refused: its cost waits for the SKU.
  S077: "FATAL", // no cost column
  S078: "ERROR", // a cost with no SKU beside it
  S079: "WARNING", // an unknown SKU that differs from a known one only by capitals or spaces: it waits
  S080: "WARNING", // the Products sheet: a waiting SKU's product / product cost cells were skipped
} as const;

export type StoreErrorCode = keyof typeof storeErrorCodes;
export type StoreSeverity = (typeof storeErrorCodes)[StoreErrorCode];

export interface StoreValidationError {
  code: StoreErrorCode;
  severity: StoreSeverity;
  /** Fully-rendered, human-readable — row numbers/values baked in. */
  message: string;
  row?: number;
  rows?: number[];
  field?: string;
  value?: string;
}

/** Build an error, stamping the severity from the catalog. */
export function err(
  code: StoreErrorCode,
  message: string,
  extra?: Omit<StoreValidationError, "code" | "severity" | "message">,
): StoreValidationError {
  return { code, severity: storeErrorCodes[code], message, ...extra };
}
