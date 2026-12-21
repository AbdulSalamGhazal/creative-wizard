import { platformEnum } from "@/lib/enums";
import { shiftIso } from "@/lib/date-presets";

export type Platform = (typeof platformEnum)[number];

/**
 * Dynamic creative status. Three states are DERIVED from spend; `terminated`
 * is the only manual, sticky one (set per platform via
 * `creative_platform_overrides`).
 *
 *  - new:        the creative has never spent anywhere.
 *  - active:     spending within the configured window on ≥1 platform.
 *  - pause:      has spent before, but not within the window on any platform.
 *  - terminated: (general) Terminated only when Instagram, Facebook, TikTok
 *                and Snapchat are all terminated — and Google too if the
 *                creative ran there; any other untouched platform yields New.
 *
 * Per-platform we only surface active/pause/terminated — "new" is a
 * whole-creative "hasn't started" concept.
 */
export const CREATIVE_STATUSES = ["new", "active", "pause", "terminated"] as const;
export type CreativeStatus = (typeof CREATIVE_STATUSES)[number];

export type PlatformStatus = "active" | "pause" | "terminated";

/**
 * Status counts for a set of rows — the Library's status FACET.
 *
 * It is computed from the rows the listing already matched (minus the status
 * filter itself), so the strip can never disagree with the table below it and
 * costs no query: the counts ARE the listing's own pre-status result. Facet
 * behaviour means the status filter is deliberately NOT applied — otherwise
 * selecting "Active" would zero every other chip and there would be no way
 * back.
 */
export function statusBreakdownOf(
  rows: ReadonlyArray<{ status: CreativeStatus }>,
): CreativeStatusBreakdown {
  const general: Record<CreativeStatus, number> = {
    new: 0,
    active: 0,
    pause: 0,
    terminated: 0,
  };
  for (const r of rows) general[r.status] += 1;
  return { total: rows.length, general };
}

export interface CreativeStatusBreakdown {
  /** Creatives matching the current filters, ignoring the status filter. */
  total: number;
  /** How those split across the four derived statuses. */
  general: Record<CreativeStatus, number>;
}

/** Sort rank (most-relevant → least): active ▸ pause ▸ new ▸ terminated. */
export const STATUS_ORDER: Record<CreativeStatus, number> = {
  active: 0,
  pause: 1,
  new: 2,
  terminated: 3,
};

export const STATUS_LABEL: Record<CreativeStatus, string> = {
  new: "New",
  active: "Active",
  pause: "Pause",
  terminated: "Terminated",
};

/** Single-letter code for the compact square status chip (dense tables). */
export const STATUS_LETTER: Record<CreativeStatus, string> = {
  new: "N",
  active: "A",
  pause: "P",
  terminated: "T",
};

/** Dot/badge color per status (theme CSS vars). Four distinct tones:
 *  gray = not started, green = running, amber = paused, red = terminated. */
export const STATUS_DOT: Record<CreativeStatus, string> = {
  new: "var(--ink-3)",
  active: "var(--pos)",
  pause: "var(--warn)",
  terminated: "var(--neg)",
};

/** Convert the per-brand window (hours) to whole days; daily-grain data rounds
 *  up, with a floor of 1 (24h ⇒ 1 = the platform's latest data day only). */
export function hoursToWindowDays(hours: number): number {
  return Math.max(1, Math.ceil((hours || 24) / 24));
}

/** Subtract whole days from an ISO YYYY-MM-DD date (`shiftIso`, the one
 *  day-arithmetic helper). */
export function isoMinusDays(iso: string, days: number): string {
  return shiftIso(iso, -days);
}

export interface CreativeStatusInput {
  /** Platforms the creative has spent on, with its last spend date (YYYY-MM-DD). */
  lastSpendByPlatform: Partial<Record<Platform, string>>;
  /** Platforms the creative is manually terminated on. */
  terminatedPlatforms: Platform[];
}

export interface StatusContext {
  /** Each platform's latest SPEND day in the brand (YYYY-MM-DD) — the freshness
   *  anchor, since uploads are per-platform. Latest day with spend > 0, so a
   *  trailing $0 upload day can't mislabel a recent spender as Pause. */
  latestDayByPlatform: Partial<Record<Platform, string>>;
  /** Active window in whole days (see hoursToWindowDays). */
  windowDays: number;
}

export interface CreativeStatusResult {
  general: CreativeStatus;
  /** Per-platform status for platforms with presence (ran or terminated). */
  perPlatform: Partial<Record<Platform, PlatformStatus>>;
}

/**
 * Derive one creative's per-platform + general status. Each platform is judged
 * against ITS OWN latest spend day (so a stale upload on one channel can't make
 * a still-running creative look paused). General roll-up precedence:
 * active ▸ pause ▸ new ▸ terminated.
 */
export function deriveCreativeStatus(
  input: CreativeStatusInput,
  ctx: StatusContext,
): CreativeStatusResult {
  const terminated = new Set(input.terminatedPlatforms);
  const perPlatform: Partial<Record<Platform, PlatformStatus>> = {};

  const platforms = new Set<Platform>([
    ...(Object.keys(input.lastSpendByPlatform) as Platform[]),
    ...input.terminatedPlatforms,
  ]);

  let anyActive = false;
  let anyPause = false;

  for (const p of platforms) {
    if (terminated.has(p)) {
      perPlatform[p] = "terminated";
      continue;
    }
    const last = input.lastSpendByPlatform[p];
    if (!last) continue; // no spend + not terminated → nothing to show
    const anchor = ctx.latestDayByPlatform[p];
    const threshold = anchor ? isoMinusDays(anchor, ctx.windowDays - 1) : null;
    if (threshold && last >= threshold) {
      perPlatform[p] = "active";
      anyActive = true;
    } else {
      perPlatform[p] = "pause";
      anyPause = true;
    }
  }

  // "Terminated" as general ONLY when every platform that counts has been
  // explicitly terminated. If any of them is "New" (never spent, never
  // terminated), the creative still has unused potential → general = New.
  // Google counts only once the creative has run there (2026-12, user rule):
  // Instagram, Facebook, TikTok and Snapchat all terminated = Terminated, and
  // Google too when it spent there. A Google it never ran on is not "unused
  // potential" — the brand doesn't launch most creatives on Google.
  // Precedence: Active > Pause > New > Terminated.
  const hasAnyNew = platformEnum.some(
    (p) =>
      p !== "google" &&
      !input.lastSpendByPlatform[p as Platform] &&
      !terminated.has(p as Platform),
  );

  let general: CreativeStatus;
  if (anyActive) general = "active";
  else if (anyPause) general = "pause";
  else if (hasAnyNew) general = "new";
  else general = "terminated"; // every platform that counts is explicitly terminated

  return { general, perPlatform };
}

/** Fallback for a creative absent from the status map (never spent, never
 *  terminated). */
export const NEW_STATUS: CreativeStatusResult = { general: "new", perPlatform: {} };
