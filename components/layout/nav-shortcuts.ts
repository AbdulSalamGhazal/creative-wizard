import {
  NAV_SECTIONS,
  homeNavItem,
  navSections,
  qualifiedNavLabel,
  type NavSectionKey,
} from "@/components/layout/nav-items";

/**
 * KEYBOARD NAVIGATION (user-approved key map, 2026-11-22). A page's shortcut is
 * two letters: its group's first key, then its own — B then P opens Budget ·
 * Plan. The letters live ON the nav data (`NAV_SECTIONS[].shortcut`,
 * `NavItem.keys`, a hub's `hubShortcut` + `NavChild.keys`), so a page's
 * shortcut is declared where the page is, and the groups below are DERIVED
 * from the visible nav: a page the viewer can't see has no shortcut — it is
 * missing from the "?" list and the hint strip, and its keys do nothing.
 *
 * Letters, not positions, on purpose: they mean the same page for everyone and
 * survive a reorder or a hidden page (the number scheme was considered and
 * declined for exactly that).
 */
export interface ShortcutEntry {
  /** The second key. */
  key: string;
  /** The page's own label ("Plan"). */
  label: string;
  /** Where it stands alone ("Budget · Plan") — the sidebar's tooltip. */
  qualified: string;
  href: string;
  /** The nav section it belongs to — decides which URL param it carries. */
  group: NavSectionKey;
}

export interface ShortcutGroup {
  /** The first key. */
  leader: string;
  label: string;
  entries: ShortcutEntry[];
}

/** The shortcut groups the viewer can use, in nav order (a hub follows its section). */
export function shortcutGroups(granted: Iterable<string>): ShortcutGroup[] {
  const groups: ShortcutGroup[] = [];
  for (const section of navSections(granted)) {
    const leader = NAV_SECTIONS.find((s) => s.key === section.key)!.shortcut;
    const own: ShortcutEntry[] = [];
    const hubs: ShortcutGroup[] = [];
    for (const item of section.items) {
      if (item.children && item.hubShortcut) {
        hubs.push({
          leader: item.hubShortcut,
          label: item.label,
          entries: item.children.map((c) => ({
            key: c.keys[1]!,
            label: c.label,
            qualified: `${item.label} · ${c.label}`,
            href: c.href,
            group: section.key,
          })),
        });
      } else if (item.keys) {
        own.push({
          key: item.keys[1]!,
          label: item.label,
          qualified: qualifiedNavLabel(section, item.label),
          href: item.href,
          group: section.key,
        });
      }
    }
    if (own.length > 0) groups.push({ leader, label: section.label, entries: own });
    groups.push(...hubs);
  }
  // Home is in no section; its key pair (G H) sits first beside the ads pages'.
  const home = homeNavItem(granted);
  if (home) {
    const leader = home.keys![0]!;
    const entry = { key: home.keys![1]!, label: home.label, qualified: home.label, href: home.href, group: home.group };
    const beside = groups.find((g) => g.leader === leader);
    if (beside) beside.entries.unshift(entry);
    else groups.unshift({ leader, label: home.label, entries: [entry] });
  }
  return groups;
}

/** "bp" → "B P" — how a shortcut is printed (tooltips, the list). */
export function formatKeys(keys: string): string {
  return keys.toUpperCase().split("").join(" ");
}

/**
 * The single-key shortcuts (2026-12-28): E turns explanation mode on or off,
 * R opens the brand switcher, D opens the page's dates, [ and ] move them one
 * period back or on. None may ever lead a two-letter group (test-pinned).
 */
export const EXPLAIN_KEY = "e";
export const BRAND_KEY = "r";
export const DATES_KEY = "d";
export const PREV_DATES_KEY = "[";
export const NEXT_DATES_KEY = "]";

/** Inside the date picker each of these presets is one key (keys of `DATE_PRESETS`). */
export const DATE_PRESET_KEYS: Readonly<Record<string, string>> = {
  today: "t",
  yesterday: "y",
  "7": "7",
  "this-month": "m",
  "last-month": "l",
};

/** The shape of a key event the resolver reads (a DOM KeyboardEvent fits). */
export interface ShortcutKeyEvent {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
}

/**
 * The shortcut key an event means: a lowercase a–z, "[", "]", "?", "escape",
 * or null. Letters and brackets are read from the PHYSICAL key (`code`), so B
 * is B on an Arabic layout too (where `key` would be "لا"). Anything held with
 * ⌘/Ctrl/Alt is someone else's shortcut (⌘K, the browser's own) and is ignored.
 */
export function shortcutKey(e: ShortcutKeyEvent): string | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.isComposing) return null;
  if (e.key === "Escape") return "escape";
  if (e.key === "?" || (e.code === "Slash" && e.key !== "/")) return "?";
  if (e.code === "BracketLeft") return PREV_DATES_KEY;
  if (e.code === "BracketRight") return NEXT_DATES_KEY;
  const m = /^Key([A-Z])$/.exec(e.code);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * The digit 1–9 an event means, or null: the physical key again, so it is the
 * same key where the layout prints ١. With Shift the key is a sign ("&"), and
 * a keypad key that moves the cursor (Num Lock off) is not a digit.
 */
export function digitKey(e: ShortcutKeyEvent): number | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || e.isComposing) return null;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  return m && e.key.length === 1 ? Number(m[1]) : null;
}

/** Inside the date picker: the `DATE_PRESETS` key an event picks, or null. */
export function datePresetFor(e: ShortcutKeyEvent): string | null {
  const key = shortcutKey(e) ?? digitKey(e)?.toString();
  return Object.entries(DATE_PRESET_KEYS).find(([, k]) => k === key)?.[0] ?? null;
}

/** What a keypress does. */
export type ShortcutAction =
  | { do: "nothing" }
  /** End a half-typed pair (Escape is ours then; any other key isn't). */
  | { do: "lapse"; prevent: boolean }
  | { do: "arm"; group: ShortcutGroup }
  | { do: "go"; entry: ShortcutEntry }
  | { do: "list" | "explain" | "brand" | "dates" }
  | { do: "step"; dir: -1 | 1 };

export interface ShortcutContext {
  /** Shortcut mode. Off: nothing here ever fires. */
  on: boolean;
  /** What has focus keeps its own keys (`ownsKeys`). */
  owned: boolean;
  /** The group whose first key was just pressed. */
  pending: ShortcutGroup | null;
  groups: readonly ShortcutGroup[];
  /** The person can open more than one brand. */
  manyBrands: boolean;
  /** The page on screen has dates to change. */
  hasDates: boolean;
}

/** The whole key map in one place: what this key does here, for this person. */
export function resolveShortcut(key: string | null, ctx: ShortcutContext): ShortcutAction {
  if (!ctx.on || ctx.owned) return { do: "nothing" };
  if (ctx.pending) {
    const entry = ctx.pending.entries.find((x) => x.key === key);
    return entry ? { do: "go", entry } : { do: "lapse", prevent: key === "escape" };
  }
  switch (key) {
    case null:
      return { do: "nothing" };
    case "?":
      return { do: "list" };
    case EXPLAIN_KEY:
      return { do: "explain" };
    case BRAND_KEY:
      return { do: ctx.manyBrands ? "brand" : "nothing" };
    case DATES_KEY:
      return { do: ctx.hasDates ? "dates" : "nothing" };
    case PREV_DATES_KEY:
    case NEXT_DATES_KEY:
      return ctx.hasDates
        ? { do: "step", dir: key === PREV_DATES_KEY ? -1 : 1 }
        : { do: "nothing" };
  }
  const group = ctx.groups.find((g) => g.leader === key);
  return group ? { do: "arm", group } : { do: "nothing" };
}

/**
 * Whether a keypress belongs to what has focus rather than to navigation:
 * anything you type into, and anything open on top of the page (a dialog, a
 * menu, a listbox — ⌘K's included), where letters are its own.
 */
export function ownsKeys(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return (
    target.closest(
      'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="combobox"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    ) !== null
  );
}
