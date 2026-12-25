import { NAV_SECTIONS, type NavSectionKey } from "@/components/layout/nav-items";

/**
 * WHICH MENU GROUPS ARE OPEN (Studio, 2026-12-25). Groups open and close on
 * their own, any number at once, and the choice is remembered per PERSON in a
 * cookie named after their user id: the server reads it, so the menu arrives
 * already open the way they left it, and two people sharing a browser never
 * inherit each other's. (It replaces the one-group-at-a-time accordion of
 * 2026-11-08, which the owner discarded.)
 */
const YEAR_SECONDS = 60 * 60 * 24 * 365;

export function navOpenCookieName(userId: string): string {
  return `cw-nav-open-${userId}`;
}

/** The stored groups, or null when nothing (or nothing readable) is stored. */
export function parseNavOpen(raw: string | null | undefined): NavSectionKey[] | null {
  if (raw === null || raw === undefined) return null;
  const stored = new Set(raw.split("."));
  // "none" is a real choice: every group closed.
  if (stored.has("none")) return [];
  const known = NAV_SECTIONS.map((s) => s.key).filter((k) => stored.has(k));
  return known.length > 0 ? known : null;
}

/** The `document.cookie` string that remembers `open` for this person. */
export function navOpenCookie(userId: string, open: readonly NavSectionKey[]): string {
  const value = open.length === 0 ? "none" : open.join(".");
  return `${navOpenCookieName(userId)}=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
}

/** Arriving on a page opens its group and leaves every other as it was. */
export function openOnArrival(
  open: readonly NavSectionKey[],
  current: NavSectionKey | null,
): readonly NavSectionKey[] {
  return current === null || open.includes(current) ? open : [...open, current];
}

/** A group's header opens or closes that group only. */
export function toggleGroup(
  open: readonly NavSectionKey[],
  key: NavSectionKey,
): NavSectionKey[] {
  return open.includes(key) ? open.filter((k) => k !== key) : [...open, key];
}

/** What a first visit opens: the page's own group, else the first one. */
export function initialOpen(
  stored: readonly NavSectionKey[] | null,
  current: NavSectionKey | null,
  first: NavSectionKey | null,
): readonly NavSectionKey[] {
  if (stored) return openOnArrival(stored, current);
  const key = current ?? first;
  return key === null ? [] : [key];
}
