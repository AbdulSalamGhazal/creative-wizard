/**
 * The unified table-columns system — the PURE half (phase 1, 2026-10).
 *
 * One control lives on `DataTable` itself and every table that passes a
 * `columnsKey` gets it, with the choice remembered PER USER PER BRAND. This
 * module owns the vocabulary and the three rules that make that safe:
 *
 *  1. **HIDDEN-KEY semantics.** A column absent from `hidden` is VISIBLE, so a
 *     column added later shows up for everyone instead of hiding behind a
 *     stored "visible" list that predates it. (The same rule
 *     `usePersistentHidden` used per browser, now per user per brand.)
 *  2. **A saved ORDER merges, never replaces.** Keys that no longer exist are
 *     dropped and new ones land at their DEFAULT positions — a saved order
 *     from last month must not bury this month's new column at the end.
 *  3. **The registry is the allow list.** A table key that isn't declared here
 *     is refused by the write action, so a hand-made request can't fill the
 *     table with junk rows.
 */

/**
 * Every table that persists its columns. Phase 1 wires three; the phase-2
 * sweep adds the rest. **Add a table here before passing its `columnsKey`** —
 * the key is stored, so these strings are effectively schema.
 */
export const TABLE_KEYS = {
  /** Campaign detail → the records/by-day table. */
  CAMPAIGN_RECORDS: "campaign-records",
  /** /ad-sets → the AD SETS table (URL-backed, saved views own columns). The
   *  stored key predates the two levels, so it keeps its name. */
  CAMPAIGNS: "campaigns",
  /** /campaigns → the CAMPAIGNS table (one row per campaign; URL-backed). */
  PARENT_CAMPAIGNS: "parent-campaigns",
  /** Campaign page → its ad sets, side by side. */
  PARENT_CAMPAIGN_AD_SETS: "parent-campaign-ad-sets",
  /** Campaign page → the creatives that ran anywhere in it. */
  PARENT_CAMPAIGN_CREATIVES: "parent-campaign-creatives",
  /** /store/orders → the orders table. */
  STORE_ORDERS: "store-orders",

  // ── Phase 2 (2026-10): the rest of the tables ──────────────────────────
  /** Library (`/library`) — the creatives table. */
  LIBRARY: "library",
  /** Ads (`/summary`) — the grouped platform-group table. */
  ADS_SUMMARY: "ads-summary",
  /** Campaign detail → the creatives that ran in it. */
  CAMPAIGN_CREATIVES: "campaign-creatives",
  /** Creative detail → its campaigns/platforms table (both modes). */
  CREATIVE_CAMPAIGNS: "creative-campaigns",
  /** Creative detail → its fatigue, per platform + all together (2026-12). */
  CREATIVE_FATIGUE: "creative-fatigue",
  /** Trends → By angle (Breakdown's Angles view since 2026-12). */
  TRENDS_ANGLES: "trends-angles",
  /** Breakdown → the Products view's table (2026-12, list 12.4). */
  TRENDS_PRODUCTS: "trends-products",
  /** Trends → Video diagnostics. */
  TRENDS_VIDEO: "trends-video",
  /** Store → Insights, the breakdown table. */
  STORE_INSIGHTS: "store-insights",
  /** Store → Insights, Products and margin. */
  STORE_INSIGHTS_PRODUCTS: "store-insights-products",
  /** Store → Reconciliation, Channels view. */
  RECON_CHANNELS: "recon-channels",
  /** Store → Reconciliation, Platforms view (its own column universe). */
  RECON_PLATFORMS: "recon-platforms",
  /** Store → UTMs, the Sources table. */
  STORE_UTM_SOURCES: "store-utm-sources",
  /** Store → UTMs, the Compare sources table. */
  STORE_UTM_COMPARE: "store-utm-compare",
  /** Store → UTMs, the Platform accuracy table. */
  STORE_UTM_ACCURACY: "store-utm-accuracy",
  /** Budget → Pacing, the per-bucket table. */
  BUDGET_PACING: "budget-pacing",
  /** Budget → Pacing, the BOARD's table view. The key is the Tracker's (the
   *  page it replaced, 2026-10-19) — stored, so renaming it would orphan
   *  every remembered column choice. */
  BUDGET_TRACKER: "budget-tracker",
  /** Budget → Daily, the day-by-day table view. */
  BUDGET_DAILY: "budget-daily",
  /** Budget → Analysis, the results lens (by platform · objective · product). */
  BUDGET_RESULTS: "budget-results",
  /** Budget → Review, months compared. */
  BUDGET_REVIEW: "budget-review",

  // ── Phase 3 (2026-10): the hand-rolled tables, as they migrate ────────
  /** Trends → Launches, the launch-fatigue table. */
  TRENDS_LAUNCHES: "trends-launches",
  /** Funnel → the per-campaign funnel table. */
  FUNNEL_CAMPAIGNS: "funnel-campaigns",
  /** Compare → the A/B totals table. */
  COMPARE_TOTALS: "compare-totals",
  /** Dashboard → the Top-creatives leaderboard. */
  TOP_CREATIVES: "top-creatives",
  /** Creative detail → its raw performance records. */
  CREATIVE_RECORDS: "creative-records-detail",

  // ── D22 (2026-10): the last four hand-built analytics/history tables ───
  /** Trends → Types, the platform → type breakdown. */
  TRENDS_TYPES: "trends-types",
  /** Funnel → the platform comparison (platforms expand into campaigns). */
  FUNNEL_PLATFORMS: "funnel-platforms",
  /** Upload ads → the batch history. */
  UPLOAD_HISTORY_ADS: "upload-history-ads",
  /** Upload orders → the batch history. */
  UPLOAD_HISTORY_STORE: "upload-history-store",

  // ── 2026-10-25 ─────────────────────────────────────────────────────────
  /** Trends → LPs, the per-landing-page table (both row modes share it). */
  TRENDS_LANDING_PAGES: "trends-landing-pages",

  // ── 2026-11-12 ─────────────────────────────────────────────────────────
  /** Landing page detail → the creatives that sent traffic to it (the
   *  campaign page's creatives table, its own remembered columns). */
  LANDING_PAGE_CREATIVES: "landing-page-creatives",

  // ── Price Structure (2026-11) ──────────────────────────────────────────
  /** Price structure → Overview, the per-offer table. */
  PS_OVERVIEW: "ps-overview",
  /** Price structure → Targets, every offer against every target. */
  PS_TARGET_MATRIX: "ps-target-matrix",
  /** Price structure → Targets → What it takes (both views). */
  PS_WHAT_IT_TAKES: "ps-what-it-takes",
  /** Price structure → Plan, the breakdown table. */
  PS_PLAN_BREAKDOWN: "ps-plan-breakdown",
  /** Price structure → Versions, the all-versions table. */
  PS_VERSIONS: "ps-versions",
  /** Pricing → Actual, open orders by payment method. */
  PS_ACTUAL_OPEN: "ps-actual-open",
  /** Pricing → Actual, how we sold: product and what it sold as. */
  PS_ACTUAL_PRODUCTS: "ps-actual-products",
  /** Pricing → Actual, plan and actual side by side. */
  PS_ACTUAL_PLAN: "ps-actual-plan",
} as const;

export type TableKey = (typeof TABLE_KEYS)[keyof typeof TABLE_KEYS];

/** Derived — never hand-list the keys. */
export const TABLE_KEY_LIST: readonly TableKey[] = Object.values(TABLE_KEYS);

export function isTableKey(value: string): value is TableKey {
  return (TABLE_KEY_LIST as readonly string[]).includes(value);
}

/** What one table remembers. Empty arrays mean "the default". */
export interface TableColumnPref {
  hidden: string[];
  order: string[];
}

export const EMPTY_TABLE_PREF: TableColumnPref = { hidden: [], order: [] };

/**
 * A saved order, reconciled against the columns that exist TODAY.
 *
 * Saved keys that no longer exist are dropped; keys the save never knew about
 * are inserted where the CONFIG puts them — immediately after their nearest
 * preceding neighbour that survived, or at the front when nothing precedes
 * them. Appending them instead would quietly bury every new column at the end
 * of the table for everyone who had ever reordered it.
 */
export function mergeColumnOrder(
  saved: readonly string[],
  defaults: readonly string[],
): string[] {
  const known = new Set(defaults);
  const out: string[] = [];
  const present = new Set<string>();
  for (const key of saved) {
    if (!known.has(key) || present.has(key)) continue;
    out.push(key);
    present.add(key);
  }
  for (let i = 0; i < defaults.length; i++) {
    const key = defaults[i]!;
    if (present.has(key)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.indexOf(defaults[j]!);
      if (idx >= 0) {
        at = idx + 1;
        break;
      }
    }
    out.splice(at, 0, key);
    present.add(key);
  }
  return out;
}

/**
 * The marker for a column the user has deliberately turned ON.
 *
 * It only ever appears for a `defaultHidden` column, and it exists because the
 * catalog GROWS: a table offers every field its query already carries, hidden
 * until opted in (2026-10). Under plain hidden-key semantics a key the stored
 * preference doesn't mention is VISIBLE — which is right for a column that
 * ships visible and exactly wrong for one that ships hidden, because the next
 * catalog addition would then pop open on everybody who has ever touched that
 * table's columns. So a `defaultHidden` key's absence means HIDDEN, and the
 * opt-in is stored explicitly as `!key`.
 */
export const SHOW_MARKER = "!";

/**
 * A saved hidden set against today's columns: unknown keys dropped (a column
 * that was removed must not keep a dead entry alive), duplicates collapsed.
 *
 * Everything not listed is visible — that is the whole semantic — EXCEPT the
 * table's own `defaultHidden` set, which is hidden unless the row opts it in
 * with `!key` (see `SHOW_MARKER`). Passing no `defaultHidden` is the old
 * behaviour, unchanged.
 *
 * NOTE, deliberately: a preference written BEFORE a table gained its
 * `defaultHidden` set carries no `!` markers, so a tail column that user had
 * opted into reads as hidden again — one click, once, on the four tables that
 * shipped a collapsed tail in phase 2. The alternative is every future catalog
 * column opening itself on every existing preference, forever.
 */
export function mergeHiddenColumns(
  saved: readonly string[],
  hideable: readonly string[],
  defaultHidden: readonly string[] = [],
): string[] {
  const allowed = new Set(hideable);
  const shown = new Set<string>();
  const out: string[] = [];
  for (const entry of saved) {
    if (entry.startsWith(SHOW_MARKER)) {
      shown.add(entry.slice(SHOW_MARKER.length));
      continue;
    }
    if (allowed.has(entry)) out.push(entry);
  }
  for (const key of defaultHidden) {
    if (allowed.has(key) && !shown.has(key)) out.push(key);
  }
  return [...new Set(out)];
}

/**
 * The inverse of `mergeHiddenColumns`: the effective hidden set as it is
 * STORED. Hidden keys go in as themselves; a `defaultHidden` column the user
 * has opened goes in as `!key`, which is the only record that the choice was
 * ever made.
 */
export function encodeHiddenColumns(
  hidden: readonly string[],
  hideable: readonly string[],
  defaultHidden: readonly string[] = [],
): string[] {
  const allowed = new Set(hideable);
  const hiddenSet = new Set(hidden);
  const out = [...new Set(hidden.filter((k) => allowed.has(k)))];
  for (const key of defaultHidden) {
    if (allowed.has(key) && !hiddenSet.has(key)) out.push(`${SHOW_MARKER}${key}`);
  }
  return out;
}

/** Encode/decode for the URL-backed tables (`?hide=`, `?order=`). */
export function parseColumnList(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export interface ColumnPrecedenceInput {
  /** What the URL says (`?hide=` / `?order=`), already split. */
  url?: { hidden?: string[]; order?: string[] };
  /** True while a saved view owns the URL — preferences are suppressed. */
  viewApplied?: boolean;
  /** This user's remembered choice for this table in this brand. */
  pref?: TableColumnPref | null;
  /** The table's own column config, in config order. */
  hideable: readonly string[];
  defaults: readonly string[];
  /**
   * The table's `defaultHidden` set (2026-11, the URL-backed tables' new free
   * columns). With it, a stated list is DECODED — a default-hidden column
   * stays hidden unless the list opts it in as `!key` — and a list nobody
   * stated resolves to this set. Omitted: the old behaviour, unchanged.
   */
  defaultHidden?: readonly string[];
}

/**
 * **URL → applied view → preference → default**, in one place.
 *
 * The URL is the state of THIS navigation, so it always wins; a saved view
 * owns the URL it produced, including the columns it leaves out, so while one
 * is applied the preference is not consulted at all (the same `sv` marker the
 * remembered filters use — there is no second suppression mechanism). Only a
 * bare URL falls through to the preference, and then to the config.
 */
export function resolveColumnPrefs(input: ColumnPrecedenceInput): TableColumnPref {
  const urlHidden = input.url?.hidden ?? [];
  const urlOrder = input.url?.order ?? [];
  const usePref = !input.viewApplied && input.pref != null;

  const dh = input.defaultHidden ?? [];
  const hidden =
    urlHidden.length > 0
      ? mergeHiddenColumns(urlHidden, input.hideable, dh)
      : usePref
        ? mergeHiddenColumns(input.pref!.hidden, input.hideable, dh)
        : mergeHiddenColumns([], input.hideable, dh);

  const order =
    urlOrder.length > 0
      ? mergeColumnOrder(urlOrder, input.defaults)
      : usePref && input.pref!.order.length > 0
        ? mergeColumnOrder(input.pref!.order, input.defaults)
        : [];

  return { hidden, order };
}

/**
 * Is this state the table's DEFAULT — nothing to remember?
 *
 * Phase 2 made this non-trivial: some tables ship with columns hidden on a
 * first visit (the Library's notes/thumbnail/…, Trends' long metric tail), so
 * "nothing hidden" is a real opinion there, not the absence of one. The CLIENT
 * decides, because only it knows the config; the row is then deleted (reset)
 * or upserted accordingly.
 */
export function isDefaultColumnState(
  state: TableColumnPref,
  defaultHidden: readonly string[] = [],
): boolean {
  if (state.order.length > 0) return false;
  if (state.hidden.length !== defaultHidden.length) return false;
  const want = new Set(defaultHidden);
  return state.hidden.every((k) => want.has(k));
}

/**
 * Move one key by `delta` within an order, clamped at the ends. The arrow
 * buttons and Alt+Up/Down both go through this: dragging is not an input
 * method everyone has, and a keyboard user must be able to reorder too.
 */
export function moveColumn(
  order: readonly string[],
  key: string,
  delta: number,
): string[] {
  const from = order.indexOf(key);
  if (from < 0) return [...order];
  const to = Math.min(order.length - 1, Math.max(0, from + delta));
  if (to === from) return [...order];
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, key);
  return next;
}
