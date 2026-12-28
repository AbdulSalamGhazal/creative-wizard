"use server";

import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/db/schema";
import { requireAuth } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import {
  deleteTablePref,
  writeFilterPrefs,
  writeTablePrefs,
} from "@/db/queries/user-prefs";
import {
  filterPrefsSchema,
  resetTableColumnsSchema,
  tableColumnsSchema,
} from "@/validators/user-prefs";
import { decodePreferredRange, todayIso } from "@/lib/date-presets";
import { isToastScope } from "@/lib/notifications";

/**
 * Persist the user's chosen date range as their default. `value` is a preset
 * key (kept rolling) or `custom:FROM..TO`. Best-effort: never throws.
 *
 * WRITE-THROUGH, like the remembered filters (W2-1, 2026-10): NO
 * `revalidatePath`. It used to revalidate the whole layout, and the picker
 * then `router.refresh()`ed — so one pick rendered the page THREE times (the
 * URL navigation, this action's re-render, the refresh: ~128 queries on the
 * Dashboard instead of 40). The URL the person is on already carries the
 * picked range; the preference only matters for the NEXT bare visit, which
 * renders fresh (every page is dynamic, `staleTimes.dynamic` is 0). A page
 * restored from the router cache by Back/Forward is re-read once by
 * `useRangeCatchUp` (lib/pref-sync.ts) when this tab wrote a newer value
 * since — the case the old refresh covered by emptying that cache.
 */
export async function setPreferredRange(value: string): Promise<{ ok: boolean }> {
  try {
    const user = await requireAuth();
    // Only store something we can decode back (guards against junk values).
    if (decodePreferredRange(value, todayIso()) === null) return { ok: false };
    await db
      .update(users)
      .set({ preferredDateRange: value })
      .where(eq(users.id, user.id));
    return { ok: true };
  } catch {
    // Remembering the range is best-effort; a failure must not break the pick.
    return { ok: false };
  }
}

/**
 * Persist which arriving notifications may toast (migration 0050). SELF-ONLY —
 * `requireAuth()` is the subject, there is no id in the input — validated
 * against the vocabulary, and NOT audited: a preference change is churn, not
 * history (the same reasoning as notification reads).
 *
 * NO `revalidatePath` (W2-1): re-rendering the whole layout (and the page in
 * it) just to hand the bell one word was a full render per click. The bell's
 * switch announces the new value on `TOAST_SCOPE_CHANGED_EVENT` and the bell
 * obeys it at once; the next full render reads it from the row.
 */
export async function setToastScope(value: unknown): Promise<{ ok: boolean }> {
  try {
    if (!isToastScope(value)) return { ok: false };
    const user = await requireAuth();
    await db.update(users).set({ toastScope: value }).where(eq(users.id, user.id));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Persist the user's Excluded-toggle choice as their default (mirrors
 * `setPreferredRange`, write-through and NO `revalidatePath` — the toggle's own
 * URL write is the one render). Applied on any page whose URL has no explicit
 * `includeExcluded` param; an explicit param always wins. Best-effort.
 */
export async function setIncludeExcludedPref(on: boolean): Promise<{ ok: boolean }> {
  try {
    // Server actions receive untrusted input — only store a real boolean.
    if (typeof on !== "boolean") return { ok: false };
    const user = await requireAuth();
    await db
      .update(users)
      .set({ includeExcluded: on })
      .where(eq(users.id, user.id));
    return { ok: true };
  } catch {
    // Remembering the toggle is best-effort; a failure must not break it.
    return { ok: false };
  }
}

/**
 * Turn explanation mode on or off for the signed-in person (2026-12-28).
 * SELF-ONLY, one choice across every brand and device, not audited (a
 * preference, like the two above). NO `revalidatePath`: the provider in the
 * dashboard layout already shows the new state; the row is for the next
 * full render.
 */
export async function setExplanationMode(on: boolean): Promise<{ ok: boolean }> {
  try {
    if (typeof on !== "boolean") return { ok: false };
    const user = await requireAuth();
    await db.update(users).set({ explanationMode: on }).where(eq(users.id, user.id));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Turn shortcut mode on or off for the signed-in person (2026-12-28), on
 * `setExplanationMode`'s terms: self-only, every brand and device, not
 * audited, and no re-render (the provider already shows the new state).
 */
export async function setShortcutMode(on: boolean): Promise<{ ok: boolean }> {
  try {
    if (typeof on !== "boolean") return { ok: false };
    const user = await requireAuth();
    await db.update(users).set({ shortcutMode: on }).where(eq(users.id, user.id));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Write-through for the FilterShell's remembered filters (2026-09). Called
 * fire-and-forget by `useFilterParams` after every filter change it writes —
 * a set, a single chip removal, or Clear (which sends empty value sets, and
 * DELETES the rows).
 *
 * Deliberately: account-scoped, validated (never-persist keys are refused
 * centrally), small payloads, and NO audit row — preference churn is noise,
 * the same reasoning as notification reads. Best-effort: a failure must never
 * block or delay a navigation, so it returns quietly and the caller warns.
 */
export async function setFilterPrefs(input: unknown): Promise<{ ok: boolean }> {
  try {
    const parsed = filterPrefsSchema.safeParse(input);
    if (!parsed.success) return { ok: false };
    const user = await requireAuth();
    const acct = await getActiveAccountId();
    await writeFilterPrefs(user.id, acct, parsed.data.entries);
    // No revalidatePath: the URL the user is already on is the truth for this
    // navigation; the preference is for the NEXT bare one.
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * Write-through for a table's remembered columns (2026-10). Called
 * fire-and-forget by `useTableColumns` after a visibility toggle or a reorder,
 * on the filters' terms: SELF-ONLY (the session user is the subject — there is
 * no user id in the input), account-scoped, validated against the TABLE_KEYS
 * registry, and NOT audited, because preference churn is noise.
 *
 * Best-effort by design: remembering a column choice must never block or delay
 * the interaction that caused it, so a failure returns quietly and the caller
 * warns.
 */
export async function setTableColumns(input: unknown): Promise<{ ok: boolean }> {
  try {
    const parsed = tableColumnsSchema.safeParse(input);
    if (!parsed.success) return { ok: false };
    const user = await requireAuth();
    const acct = await getActiveAccountId();
    await writeTablePrefs(user.id, acct, parsed.data);
    // No revalidatePath: what is on screen is already right; the preference is
    // for the NEXT bare visit.
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/** "Reset to default" — DELETE the row, the filters' cleared-row rule. */
export async function resetTableColumns(input: unknown): Promise<{ ok: boolean }> {
  try {
    const parsed = resetTableColumnsSchema.safeParse(input);
    if (!parsed.success) return { ok: false };
    const user = await requireAuth();
    const acct = await getActiveAccountId();
    await deleteTablePref(user.id, acct, parsed.data.tableKey);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
