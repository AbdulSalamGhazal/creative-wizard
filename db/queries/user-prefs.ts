import { cache } from "react";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { userFilterPrefs, userTablePrefs } from "@/db/schema";
import { auth, sessionPrefs } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import {
  isPersistableFilterKey,
  prefsSuppressed,
  type FilterPrefEntry,
} from "@/validators/user-prefs";
import {
  EMPTY_TABLE_PREF,
  type TableColumnPref,
  type TableKey,
} from "@/lib/table-columns";
import { resolveIncludeExcludedValue } from "@/lib/exclusion-rules";
import type { StripFilterKey } from "@/validators/filters";
import {
  DEFAULT_TOAST_SCOPE,
  toToastScope,
  type ToastScope,
} from "@/lib/notifications";
import {
  decodePreferredRange,
  explicitRange,
  todayIso,
  type DateRangeValue,
} from "@/lib/date-presets";

/**
 * The signed-in user's remembered default date range, decoded for today, or
 * null when they haven't set one. `cache()`-deduped per request.
 */
export const getPreferredRange = cache(
  async (): Promise<DateRangeValue | null> => {
    // From the row `auth()` already read — no query of its own (W2-5).
    const prefs = await sessionPrefs();
    return decodePreferredRange(prefs?.preferredDateRange, todayIso());
  },
);

/**
 * Effective range for a page: the explicit URL range when both ends are present
 * AND real dates in order (`explicitRange`), otherwise the user's remembered range, otherwise the
 * page's own `fallback` (so a first-time user keeps the existing default).
 *
 * IMPORTANT: pass the RAW search params (e.g. `pickFirst(params.from)`), NOT a
 * validator's output. Several filter validators backfill from/to to a default
 * (`.transform(v => v ?? defaultDateRange().from)`), so their value is never
 * absent — passing that here would mask the saved preference on every page.
 * The explicit ISO check makes the helper robust even if a defaulted value
 * leaks through, and guards against a malformed URL value.
 */
export async function resolvePreferredRange(
  from: string | null | undefined,
  to: string | null | undefined,
  fallback: DateRangeValue,
): Promise<DateRangeValue> {
  return explicitRange(from, to) ?? (await getPreferredRange()) ?? fallback;
}

/**
 * Which arriving notifications may toast for the signed-in user (migration
 * 0050). `cache()`-deduped per request; a signed-out read or a value that
 * outlived the vocabulary falls back to the default rather than throwing.
 */
export const getToastScope = cache(async (): Promise<ToastScope> => {
  const prefs = await sessionPrefs();
  if (!prefs) return DEFAULT_TOAST_SCOPE;
  return toToastScope(prefs.toastScope);
});

/**
 * Whether the signed-in user has explanation mode on (2026-12-28). One choice
 * per person, across brands. `cache()`-deduped; signed out reads as off.
 */
export const getExplanationMode = cache(async (): Promise<boolean> => {
  return (await sessionPrefs())?.explanationMode ?? false;
});

/** Whether the signed-in user has shortcut mode on (2026-12-28), on the same terms. */
export const getShortcutMode = cache(async (): Promise<boolean> => {
  return (await sessionPrefs())?.shortcutMode ?? false;
});

/**
 * The signed-in user's remembered Excluded-toggle state, or null when they
 * never chose. `cache()`-deduped per request.
 */
const getIncludeExcludedPref = cache(async (): Promise<boolean | null> => {
  return (await sessionPrefs())?.includeExcluded ?? null;
});

/**
 * Effective Excluded-toggle state for a page: the explicit URL param wins
 * ("1" → shown, "0" → hidden), otherwise the user's remembered choice,
 * otherwise hidden (the safe default). Pass the RAW search param — same
 * caveat as `resolvePreferredRange`.
 */
export async function resolveIncludeExcluded(
  raw: string | null | undefined,
): Promise<boolean> {
  return resolveIncludeExcludedValue(raw, await getIncludeExcludedPref());
}

// ── Remembered FILTER preferences (2026-09, migration 0049) ─────────────────
// The date range's behaviour, generalized: a filter the user set last time
// applies again, per BRAND, wherever the same KEY exists. Resolution happens
// SERVER-side, like the range — a control must never show a filter the query
// didn't actually run.

/**
 * Every remembered filter for (signed-in user, active brand) — ONE read,
 * `cache()`-deduped per request, so a page resolving six keys still costs a
 * single round-trip on the `max: 1` pool.
 */
export const getFilterPrefs = cache(async (): Promise<Map<string, string[]>> => {
  const user = await auth();
  if (!user) return new Map();
  const acct = await getActiveAccountId();
  const rows = await db
    .select({ key: userFilterPrefs.filterKey, values: userFilterPrefs.values })
    .from(userFilterPrefs)
    .where(and(eq(userFilterPrefs.userId, user.id), eq(userFilterPrefs.accountId, acct)));
  return new Map(rows.map((r) => [r.key, r.values]));
});

/** What a page asks to resolve: a key, and optionally the ids that still exist. */
export interface FilterPrefSpec {
  key: string;
  /**
   * The values this page can still honour — product ids, angle names. A
   * remembered value outside it is DROPPED silently (the stale-cookie
   * discipline): a deleted product must never filter a page to nothing, and a
   * pref must never crash one. Enum-shaped keys can omit this — their
   * validators already drop what they don't recognise.
   */
  allow?: readonly string[];
}

/**
 * The effective value of each filter key, as the param string a page's
 * validator expects: the URL wins, else the remembered preference, else
 * undefined (the page's own default).
 *
 * Pass the RAW search params — same caveat as `resolvePreferredRange`: a
 * validator's output is already defaulted, so it would mask the preference.
 *
 * Two things suppress preferences entirely, both checked HERE rather than by
 * each page (`prefsSuppressed`):
 *  · a saved view is being applied — the view owns the filter state, including
 *    what it leaves out (removing the default view restores preferences);
 *  · the URL already states its filters in full (`fx`) — the shell stamps that
 *    on every filter change, so a filter the user just cleared cannot come
 *    back from its own preference before the write-through lands.
 * `opts.skip` forces the same thing for a caller that knows more.
 */
export async function resolveFilterPrefs(
  specs: readonly FilterPrefSpec[],
  raw: (key: string) => string | undefined,
  opts: { skip?: boolean } = {},
): Promise<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {};
  const suppressed = opts.skip === true || prefsSuppressed(raw);
  const prefs = suppressed ? new Map<string, string[]>() : await getFilterPrefs();
  for (const spec of specs) {
    const fromUrl = raw(spec.key);
    if (fromUrl !== undefined && fromUrl !== "") {
      out[spec.key] = fromUrl;
      continue;
    }
    const remembered = isPersistableFilterKey(spec.key)
      ? prefs.get(spec.key)
      : undefined;
    if (!remembered || remembered.length === 0) {
      out[spec.key] = undefined;
      continue;
    }
    const kept = spec.allow
      ? remembered.filter((v) => (spec.allow as readonly string[]).includes(v))
      : remembered;
    out[spec.key] = kept.length > 0 ? kept.join(",") : undefined;
  }
  return out;
}

/**
 * The FilterStrip pages' remembered filters (D20, 2026-10): Dashboard,
 * Funnel and Trends resolve the strip's keys exactly like a shell page —
 * URL → this user's saved value for this brand → nothing — so a platform
 * picked on Ads is the Dashboard's too. Only the keys the page's queries
 * APPLY are resolved (a remembered Type must not show as an active chip on a
 * page that ignores it); each carries an allow list so a deleted product, a
 * retired angle or a platform the page doesn't offer is dropped, never run.
 * Hand the result to the page's validator AND to `FilterStrip`.
 */
export async function resolveStripFilters(
  params: Record<string, string | string[] | undefined>,
  opts: {
    keys: readonly StripFilterKey[];
    platforms: readonly string[];
    productIds: readonly string[];
    angles: readonly string[];
  },
): Promise<Record<string, string | undefined>> {
  const allow: Record<StripFilterKey, readonly string[] | undefined> = {
    platforms: opts.platforms,
    productIds: opts.productIds,
    types: undefined, // the validator drops an unknown type itself
    angles: opts.angles,
  };
  const raw = (key: string) => {
    const v = params[key];
    return Array.isArray(v) ? v[0] : v;
  };
  return resolveFilterPrefs(
    opts.keys.map((key) => ({ key, allow: allow[key] })),
    raw,
  );
}

/**
 * Write-through for a burst of filter changes: a non-empty set UPSERTS, an
 * empty one DELETES. Deleting is the point — a filter the user cleared must
 * stay cleared on the next bare navigation, rather than resurrecting from its
 * own preference.
 */
export async function writeFilterPrefs(
  userId: string,
  accountId: string,
  entries: readonly FilterPrefEntry[],
): Promise<void> {
  const remove = entries.filter((e) => e.values.length === 0).map((e) => e.key);
  const upsert = entries.filter((e) => e.values.length > 0);

  if (remove.length > 0) {
    await db
      .delete(userFilterPrefs)
      .where(
        and(
          eq(userFilterPrefs.userId, userId),
          eq(userFilterPrefs.accountId, accountId),
          inArray(userFilterPrefs.filterKey, remove),
        ),
      );
  }
  if (upsert.length > 0) {
    await db
      .insert(userFilterPrefs)
      .values(
        upsert.map((e) => ({
          userId,
          accountId,
          filterKey: e.key,
          values: e.values,
          updatedAt: new Date(),
        })),
      )
      .onConflictDoUpdate({
        target: [userFilterPrefs.userId, userFilterPrefs.accountId, userFilterPrefs.filterKey],
        set: { values: sql`excluded.values`, updatedAt: new Date() },
      });
  }
}

// ── Remembered table columns (2026-10, migration 0053) ──────────────────────

/**
 * Every table preference this user has in this brand, as one read.
 * `cache()`-deduped like `getFilterPrefs`, so a page with two tables still
 * costs ONE round-trip (`lib/db.ts` is `max: 1` — fewer queries is the lever).
 */
export const getTablePrefs = cache(
  async (): Promise<Map<string, TableColumnPref>> => {
    const user = await auth();
    if (!user) return new Map();
    const acct = await getActiveAccountId();
    const rows = await db
      .select({
        key: userTablePrefs.tableKey,
        hidden: userTablePrefs.hidden,
        order: userTablePrefs.colOrder,
      })
      .from(userTablePrefs)
      .where(
        and(eq(userTablePrefs.userId, user.id), eq(userTablePrefs.accountId, acct)),
      );
    return new Map(rows.map((r) => [r.key, { hidden: r.hidden, order: r.order }]));
  },
);

/**
 * The remembered columns for the tables a page renders — the shape
 * `resolveFilterPrefs` has, for the other half of a table's state. A key with
 * no row comes back as the EMPTY pref, so a caller never branches on null; the
 * merge against the live column config happens at the consumer
 * (`resolveColumnPrefs`), which is the only place that knows today's columns.
 */
export async function resolveTablePrefs(
  keys: readonly TableKey[],
): Promise<Record<string, TableColumnPref>> {
  const out: Record<string, TableColumnPref> = {};
  if (keys.length === 0) return out;
  const prefs = await getTablePrefs();
  for (const key of keys) out[key] = prefs.get(key) ?? EMPTY_TABLE_PREF;
  return out;
}

/**
 * Write-through for one table's columns — always an UPSERT.
 *
 * Whether a state is "the default" is decided by the CLIENT
 * (`isDefaultColumnState`), because only it knows the config: some tables ship
 * with columns hidden on a first visit, so an EMPTY hidden set is a real
 * opinion there ("show me everything") and must be stored. A default state
 * deletes the row instead, through `deleteTablePref` — that is still what stops
 * a stored "no opinion" outliving a future column change.
 */
export async function writeTablePrefs(
  userId: string,
  accountId: string,
  entry: { tableKey: string; hidden: string[]; order: string[] },
): Promise<void> {
  await db
    .insert(userTablePrefs)
    .values({
      userId,
      accountId,
      tableKey: entry.tableKey,
      hidden: entry.hidden,
      colOrder: entry.order,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [userTablePrefs.userId, userTablePrefs.accountId, userTablePrefs.tableKey],
      set: {
        hidden: sql`excluded.hidden`,
        colOrder: sql`excluded.col_order`,
        updatedAt: new Date(),
      },
    });
}

/** Reset — the row goes, so the next read falls through to the config. */
export async function deleteTablePref(
  userId: string,
  accountId: string,
  tableKey: string,
): Promise<void> {
  await db
    .delete(userTablePrefs)
    .where(
      and(
        eq(userTablePrefs.userId, userId),
        eq(userTablePrefs.accountId, accountId),
        eq(userTablePrefs.tableKey, tableKey),
      ),
    );
}
