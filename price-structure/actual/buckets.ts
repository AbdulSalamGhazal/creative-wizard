/**
 * Pricing · Actual — how a sale is READ, with nothing to map (user decision
 * 2026-12-02: "CML needs no mapping; the mix is a summary"):
 *
 *   · a PRODUCT is the Salla product: every colour (SKU) of one product name
 *     is one product, because Salla names a product once and puts the colour
 *     in the SKU. The name is compared normalised (`normalizeName`) and
 *     NOTHING else is dropped — "Ultra 3" and "Ultra 3 Pro" stay two products.
 *   · what an order line was SOLD AS is its bucket: two or more units is
 *     "2+ units"; one unit is bracketed by its discount from Salla's regular
 *     price, to the nearest 5% (under 2.5% = full price, so 2% and 3% land in
 *     neighbouring brackets, never their own rows).
 *   · a plan offer reads into the SAME buckets (its units, its discount from
 *     the Pricing list price), so plan and actual line up without an id.
 */

/** A bucket: "full" · "d5" · "d10" … "d50" (50 = 50% or more) · "multi" (2+ units) · "other" (folded). */
export type BucketKey = string;

export const FULL = "full";
export const MULTI = "multi";
export const OTHER = "other";
/** Discounts at or above this many percent share one bracket. */
export const MAX_BRACKET = 50;
/** A discount bracket smaller than this share of a product's orders folds into "Other discounts". */
export const FOLD_SHARE = 0.03;

/** The bracket (whole %) of a discount fraction: nearest 5, under 2.5% = 0, capped at `MAX_BRACKET`. */
export function bracketOf(discount: number): number {
  if (!Number.isFinite(discount) || discount < 0.025) return 0;
  return Math.min(MAX_BRACKET, Math.round(discount * 20) * 5);
}

/** The bucket of a line: its units, else its discount bracket. */
export function bucketOf(units: number, bracket: number): BucketKey {
  if (units >= 2) return MULTI;
  return bracket <= 0 ? FULL : `d${bracket}`;
}

export function bucketLabel(key: BucketKey): string {
  if (key === FULL) return "Full price";
  if (key === MULTI) return "2+ units";
  if (key === OTHER) return "Other discounts";
  const pct = Number(key.slice(1));
  return pct >= MAX_BRACKET ? `${MAX_BRACKET}% off or more` : `About ${pct}% off`;
}

/** Display order: full price, then discounts ascending, then 2+ units, then the folded rest. */
export function bucketRank(key: BucketKey): number {
  if (key === FULL) return 0;
  if (key === MULTI) return 1000;
  if (key === OTHER) return 1001;
  return Number(key.slice(1));
}

const ARABIC_DIGITS = /[٠-٩]/g;
const DIACRITICS = /[ً-ٰٟـ]/g; // harakat, superscript alef, tatweel

/**
 * A product name as compared: case, spacing, Arabic letter forms (أ إ آ → ا,
 * ة → ه, ى → ي), diacritics, tatweel and Arabic-Indic digits folded. No word
 * is dropped.
 */
export function normalizeName(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .normalize("NFKC")
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(DIACRITICS, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
