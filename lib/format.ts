import { BUSINESS_TZ } from "@/lib/date-presets";

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const intFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

const percentFormatter = new Intl.NumberFormat("en-US", {
  style: "percent",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const ratioFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const usd0Formatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

// `minimumFractionDigits: 0` is load-bearing (W2-10, 2026-10): a CURRENCY
// style defaults its minimum to the currency's 2 digits, and Node's ICU clamps
// that to the 1-digit maximum ("$78.0") where browsers drop it ("$78") — the
// Dashboard hydrated with that mismatch. Stated explicitly, both agree.
const usdCompactFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

// SAR (Saudi Riyal) — the Store module's ONLY currency. Order/revenue data from
// Salla is in SAR and is NEVER converted to USD in this module (blending with ad
// spend is a later phase). en-US locale so grouping/decimals match the rest of
// the app. The code goes AFTER the amount — "1,234.50 SAR" — everywhere
// (user decision, 2026-12-06: Store and Budget wrote "SAR 1,234.50" while
// Pricing wrote "1,234 SAR"). A no-break space joins them so a narrow tile
// never wraps between the number and its unit.
const SAR_SUFFIX = "\u00a0SAR";
const sar0Formatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});
const sarCompactFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  minimumFractionDigits: 0, // same server/browser agreement as usdCompact
  maximumFractionDigits: 1,
});

const intCompactFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

const monthDayFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

// The USD→SAR rate is stored at 4 dp (`numeric(8,4)`): show every stored
// digit, never fewer than 2 ("3.77", "3.7725"), no grouping.
const fxRateFormatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
  useGrouping: false,
});
const EM_DASH = "—";

export function usd(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return usdFormatter.format(value);
}

const upTo2Formatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
});

/**
 * A percentage to `dp` decimals — `12.3%`. Unsigned; use {@link signedPct} when
 * the direction of the change is the point.
 */
export function pct1(value: number | null | undefined, dp = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return `${(value * 100).toFixed(dp)}%`;
}

/**
 * A SIGNED percentage — `+12.3%` / `−8.0%` — for deltas and variances.
 *
 * The minus is U+2212 MINUS SIGN, not a hyphen: at the small, tabular sizes
 * these render at, a hyphen is visually indistinguishable from nothing.
 * Five surfaces had open-coded this with subtly different rules (some emitted a
 * bare "-", some showed "+0.0%" for zero).
 */
export function signedPct(value: number | null | undefined, dp = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  const magnitude = Math.abs(value * 100).toFixed(dp);
  const body = `${magnitude}%`;
  // Judge zero by what will be SHOWN, not by the raw value: 0.00004 renders as
  // "0.0%", and "+0.0%" claims a change the reader can't see.
  if (Number(magnitude) === 0) return body;
  return value > 0 ? `+${body}` : `−${body}`;
}

/**
 * A SIGNED whole number — `+20` / `−8` / `0` — for count deltas, with the same
 * U+2212 minus as {@link signedPct}. Zero carries no sign.
 */
export function signedInt(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  const rounded = Math.round(value);
  if (rounded === 0) return intFormatter.format(0);
  return rounded > 0 ? `+${intFormatter.format(rounded)}` : `−${intFormatter.format(-rounded)}`;
}

/**
 * `12 records` / `1 record`. Several confirm dialogs hard-coded the plural and
 * read "1 orders" / "1 rows" / "1 records" on the (very common) single-row case.
 * Pass `pluralForm` for irregulars.
 */
export function plural(
  count: number,
  singular: string,
  pluralForm = `${singular}s`,
): string {
  return `${int(count)} ${count === 1 ? singular : pluralForm}`;
}

/**
 * A plain number with up to 2 decimals — grouped, trailing zeros dropped.
 * For values whose precision the app doesn't control (Store's custom numeric
 * fields), where `int()` would silently round 12.5 to 13.
 */
export function num(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return upTo2Formatter.format(value);
}

export function int(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return intFormatter.format(value);
}

export function pct(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return percentFormatter.format(value);
}

/**
 * A funnel rate at the precision it can be read at: two decimals under 10%
 * ("2.62%"), one above ("14.1%"). The Funnel page and its tables share it.
 */
export function ratePct(value: number | null | undefined): string {
  return pct1(value, value != null && Math.abs(value) < 0.1 ? 2 : 1);
}

/** "Dec 25 – Dec 31", or "Thu, Dec 31" for a single day. ISO calendar dates. */
export function dayRange(from: string, to: string): string {
  return from === to ? `${weekday(from)}, ${monthDay(from)}` : `${monthDay(from)} – ${monthDay(to)}`;
}

const weekdayFormatter = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

/** "Thu" from an ISO calendar date. */
export function weekday(iso: string): string {
  return weekdayFormatter.format(new Date(`${iso}T00:00:00Z`));
}

export function ratio(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return ratioFormatter.format(value);
}

/**
 * ROAS as a ×-suffixed ratio (e.g. "8.50×"). The suffix is part of the metric's
 * identity — render ROAS through this everywhere so it never shows as a bare
 * number that reads like a dollar figure. Null/NaN → em-dash.
 */
export function roas(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return `${ratioFormatter.format(value)}×`;
}

/** Currency with no cents (e.g. "$123,456"). */
export function usd0(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return usd0Formatter.format(value);
}

const amount2Formatter = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** SAR currency (e.g. "1,234.50 SAR") — the Store module's only money format. */
export function sar(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return amount2Formatter.format(value) + SAR_SUFFIX;
}

/**
 * A SAR amount WITHOUT its unit ("1,227.63") — for a table cell whose column
 * header already says "(SAR)". A unit is printed once (R-111, ux-standards
 * "Show, don't label"): header-only in a table, value-only for a single figure.
 */
export function sarBare(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return amount2Formatter.format(value);
}

/** SAR with no fils (e.g. "1,235 SAR") — a READING, where the cents are noise. */
export function sar0(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return sar0Formatter.format(value) + SAR_SUFFIX;
}

/**
 * The Budget USD→SAR rate at its stored precision — "3.77", "3.7725" — so a
 * rate set to 3.7725 never reads back as 3.77. Every surface that prints the
 * rate (the plan editor and its toast, the ROAS notes on Pacing and the
 * Overview, the plan-sheet upload) goes through this one formatter.
 */
export function fxRate(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return fxRateFormatter.format(value);
}

/** Compact SAR for tight spaces (e.g. "1.2M SAR"). */
export function sarCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return sarCompactFormatter.format(value) + SAR_SUFFIX;
}

/** Compact currency for tight spaces (e.g. "$1.2M", "$8.4K"). */
export function usdCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return usdCompactFormatter.format(value);
}

/** Compact integer for tight spaces (e.g. "1.2M", "8.4K"). */
export function intCompact(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EM_DASH;
  return intCompactFormatter.format(value);
}

/**
 * Short "Mon D" for chart axes/tooltips (UTC, matching the ISO-date bucketing
 * used across the dashboard). Replaced 5 copy-pasted local DateTimeFormats.
 */
export function monthDay(value: Date | string | null | undefined): string {
  if (!value) return EM_DASH;
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EM_DASH;
  return monthDayFormatter.format(d);
}

const longDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** "Sep 5, 2026" from an ISO date — UTC-pinned like every other date helper. */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return EM_DASH;
  return longDateFormatter.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
}

/** A `YYYY-MM-DD` calendar date — already a day, never re-read through a clock. */
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The business timezone's day (KSA, no DST). */
const businessDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUSINESS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * `YYYY-MM-DD` for a table cell. A TIMESTAMP shows its business day (KSA):
 * the UTC day put a batch uploaded at 00:47 KSA under the previous date
 * (2026-11-01). A calendar-date string is returned untouched — it is already
 * a day, and must never shift.
 */
export function isoDate(value: Date | string | null | undefined): string {
  if (!value) return EM_DASH;
  if (typeof value === "string" && CALENDAR_DATE.test(value)) return value;
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EM_DASH;
  return businessDayFormatter.format(d);
}

/**
 * Compact relative time ("just now", "3m ago", "2h ago", "5d ago"). Falls
 * back to an ISO date past 30 days so the feed stays readable on older items.
 */
/**
 * "Oct 20, 2026, 2:32 PM" — an absolute local date + time for a relative
 * timestamp's tooltip (the `<time>` element's title). Friendlier than ISO
 * because it is read on hover, not compared in a column.
 */
export function dateTimeLabel(value: Date | string | null | undefined): string {
  if (!value) return EM_DASH;
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EM_DASH;
  // The business clock, named: the server runs in UTC and drew every tooltip
  // three hours early. The space before AM/PM differs between Node and a browser.
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: BUSINESS_TZ,
  })
    .format(d)
    .replace(/\u202f/g, " ");
}

/**
 * "3m ago". A CLIENT component passes `now` from `useNow()`: its own clock on
 * the first pass would disagree with the server's text.
 */
export function relativeTime(
  value: Date | string | null | undefined,
  now: number = Date.now(),
): string {
  if (!value) return EM_DASH;
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return EM_DASH;
  const diffMs = now - d.getTime();
  const s = Math.round(diffMs / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return isoDate(d);
}
