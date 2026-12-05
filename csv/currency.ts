/**
 * Ads uploads in Saudi riyals (2026-12, user decision).
 *
 * Some ad accounts bill in SAR. Every amount this app stores is USD, so an
 * upload whose `currency` column says SAR has its MONEY fields (spend,
 * conversion value, both budgets — `FIELD_META.kind === "money"`) converted
 * here, at normalization, before anything is previewed, summed or stored:
 * the confirm screen and the stored rows state the same USD figure.
 *
 * - No currency column, or a blank cell → USD (the default).
 * - `SAR` / `USD`, any case → that currency. Anything else → E075; nothing is
 *   guessed, so a wrong currency is never stored.
 * - The rate is the BRAND's one USD→SAR rate (2026-12-05, user rule: one rate
 *   for the whole system, set on Configuration → Brands — `db/queries/fx.ts`);
 *   the route reads it and hands it in. A past upload keeps the rate it used
 *   (its rows are stored in USD): the commit's audit names it.
 * - The original SAR cells stay in the record's raw payload, untouched.
 */

export const UPLOAD_CURRENCIES = ["USD", "SAR"] as const;
export type UploadCurrency = (typeof UPLOAD_CURRENCIES)[number];

/**
 * Reads a currency cell. Blank → USD; a known code in any case → that code;
 * anything else → null (the caller refuses the row, E075).
 */
export function readCurrency(cell: string | undefined): UploadCurrency | null {
  const code = (cell ?? "").trim().toUpperCase();
  if (code === "") return "USD";
  return (UPLOAD_CURRENCIES as readonly string[]).includes(code)
    ? (code as UploadCurrency)
    : null;
}

/**
 * An amount in `currency` as USD, kept to the 4 decimals `numeric(14,4)`
 * stores — so the preview and the stored row agree to the last digit.
 */
export function toUsd(amount: number, currency: UploadCurrency, sarPerUsd: number): number {
  if (currency === "USD") return amount;
  return Math.round((amount / sarPerUsd) * 10_000) / 10_000;
}

/** As `toUsd`, passing NULL ("the platform never measured this") through. */
export function toUsdOrNull(
  amount: number | null,
  currency: UploadCurrency,
  sarPerUsd: number,
): number | null {
  return amount === null ? null : toUsd(amount, currency, sarPerUsd);
}
