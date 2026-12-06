/**
 * CSV validation error taxonomy.
 *
 * Codes are stable across releases. See docs/validation-spec.md §7 for the
 * canonical templates and examples.
 */

export const errorCodes = {
  E001: "FATAL",
  E002: "FATAL",
  E003: "FATAL",
  E004: "FATAL",
  E010: "FATAL",
  E012: "FATAL",
  E020: "ERROR",
  E021: "ERROR",
  // E022: the creative-name cell has a ` @` landing-page marker, but what
  // follows isn't one valid code (`X @`, `X @ lp2`, `X @a @b`, two spaces).
  // E023: the ` @code` isn't a registered landing page — like campaigns (E061),
  // a landing page must exist before an upload may reference it.
  E022: "ERROR",
  E023: "ERROR",
  // E024: the ` @code` names a landing page registered under a DIFFERENT
  // product than the creative's. A page sells one product; sending another
  // product's ad there is a naming mistake, and importing it would put the
  // row in the wrong product's comparison on Trends → LPs (user decision,
  // 2026-10-29). A page that still has no product (pre-backfill) is not
  // checked — there is nothing to compare against.
  E024: "ERROR",
  E030: "ERROR",
  E031: "ERROR",
  E040: "ERROR",
  E041: "ERROR",
  E042: "ERROR",
  // E050: duplicate within the uploaded file (same creative + ad set + date).
  // E051: row matches (creative, platform, ad set, date) already imported.
  // The AD SET (the stored `Campaign ➤ Ad set` name) is part of the key, so
  // one creative in several ad sets is distinct rows and allowed; only true
  // duplicates are rejected.
  E050: "ERROR",
  E051: "ERROR",
  // E052: the same (creative, platform, ad set, date) is stored under a
  // DIFFERENT landing page that this file doesn't also carry — the ad was
  // renamed on the platform, and importing would count that day twice.
  E052: "ERROR",
  // E060: an AD SET's stored name in this file already exists on a DIFFERENT
  // platform — registered there (2026-11-24) or carrying records there. A
  // stored name belongs to one platform: the app treats the same name as one
  // ad set, so allowing it on two platforms would silently merge them.
  E060: "ERROR",
  // E061: the CAMPAIGN isn't registered on this file's network. Like creatives
  // (E020), a campaign must be created in the system before an upload can
  // reference it — otherwise a rename at the source would silently spawn one.
  E061: "ERROR",
  // E062 (2026-11): the CAMPAIGN is registered, but this AD SET under it is
  // not. Two levels, both registered by hand — the fix is "Add ad set" on that
  // campaign's page, not a new campaign.
  E062: "ERROR",
  // BUDGETS (2026-12, docs/decisions/campaigns.md "Budgets"). Every campaign
  // an upload carries must have a budget setup, and the file must carry its
  // budget — there is no "not tracked".
  // E070: a campaign in the file has no budget setup (registered before
  // budgets existed). The report links to its page.
  E070: "ERROR",
  // E071: one budget owner (a campaign under CBO, else an ad set — Meta's IG
  // and FB rows of it together) shows two different budgets in one file.
  E071: "ERROR",
  // E072: the file has no column for the budget its campaigns need (the
  // campaign budget for a campaign-level setup, the ad-set budget otherwise).
  E072: "ERROR",
  // E073: a row that spent has a blank budget cell.
  E073: "ERROR",
  // E074: the budget cell isn't a number. "Using campaign budget" in the
  // ad-set column means the campaign is CBO but is set up per ad set.
  E074: "ERROR",
  // E075 (2026-12): a row's currency is neither USD nor SAR (blank = USD).
  // Refused, never guessed — a wrong currency would be stored silently.
  E075: "ERROR",
  W001: "WARNING",
  W002: "WARNING",
  // W003: the workbook had more than one sheet; we read the FIRST and say which.
  W003: "WARNING",
  // W004: fractional values in a COUNT column were rounded to the nearest whole
  // number. Google's data-driven attribution reports conversions fractionally
  // ("11.5"), and those columns are integers — see docs/validation-spec.md §6.
  W004: "WARNING",
  // W005 (2026-12): SAR rows were converted to USD at the brand's rate
  // (`accounts.usd_to_sar_rate`, csv/currency.ts). One line with the row count and the rate.
  W005: "WARNING",
} as const;

export type ErrorCode = keyof typeof errorCodes;
export type Severity = (typeof errorCodes)[ErrorCode];

export interface ValidationError {
  code: ErrorCode;
  severity: Severity;
  message: string;
  row?: number;
  rows?: number[];
  field?: string;
  value?: string;
  /** E062 only: the registered campaign the ad set is missing from — what the
   *  report links to ("Add ad set" on that campaign's page). */
  campaign?: { network: string; name: string; adSet: string };
  /** E070 only: the campaign that needs a budget setup — the report links to
   *  its page. */
  budgetSetup?: { network: string; name: string };
}
