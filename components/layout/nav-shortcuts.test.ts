import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DATE_PRESETS } from "@/lib/date-presets";
import { ALL_PERMISSIONS, VIEWER_PRESET } from "@/lib/permissions";
import { ANALYZERS_CHILDREN, NAV_ITEMS, NAV_SECTIONS } from "@/components/layout/nav-items";
import {
  BRAND_KEY,
  DATE_PRESET_KEYS,
  DATES_KEY,
  EXPLAIN_KEY,
  NEXT_DATES_KEY,
  PREV_DATES_KEY,
  datePresetFor,
  digitKey,
  formatKeys,
  ownsKeys,
  resolveShortcut,
  shortcutGroups,
  shortcutKey,
  type ShortcutContext,
  type ShortcutKeyEvent,
} from "@/components/layout/nav-shortcuts";

const ev = (over: Partial<ShortcutKeyEvent>): ShortcutKeyEvent => ({
  key: "",
  code: "",
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  repeat: false,
  ...over,
});

const everything = shortcutGroups(ALL_PERMISSIONS);
const flat = everything.flatMap((g) => g.entries.map((e) => `${g.leader}${e.key}`));

describe("the keyboard shortcut map (user-approved 2026-11-22)", () => {
  it("gives every page in the nav a shortcut", () => {
    // Home is above the sections, in none of them.
    const pages = NAV_ITEMS.filter((i) => !i.children).length + ANALYZERS_CHILDREN.length + 1;
    expect(flat).toHaveLength(pages);
    expect(flat[0]).toBe("gh");
  });

  it("never gives two pages the same keys, nor two groups the same first key", () => {
    expect(new Set(flat).size).toBe(flat.length);
    const leaders = everything.map((g) => g.leader);
    expect(new Set(leaders).size).toBe(leaders.length);
    // These act alone, so none can ever start a pair.
    for (const k of [EXPLAIN_KEY, BRAND_KEY, DATES_KEY, PREV_DATES_KEY, NEXT_DATES_KEY]) {
      expect(leaders).not.toContain(k);
    }
  });

  it("each page's first key is its group's", () => {
    for (const s of NAV_SECTIONS) {
      for (const i of NAV_ITEMS.filter((n) => n.group === s.key && n.keys)) {
        expect(i.keys!.length, i.label).toBe(2);
        expect(i.keys![0], i.label).toBe(s.shortcut);
      }
    }
    for (const c of ANALYZERS_CHILDREN) expect(c.keys[0], c.label).toBe("t");
  });

  it("is the approved map", () => {
    const map = Object.fromEntries(
      everything.flatMap((g) => g.entries.map((e) => [`${g.leader}${e.key}`, e.href])),
    );
    expect(map).toMatchObject({
      gh: "/",
      gd: "/overview",
      gc: "/campaigns",
      bd: "/budget",
      bp: "/budget/plan",
      bc: "/budget/costs",
      so: "/store/orders",
      pp: "/price-structure/plan",
      am: "/admin/users",
      tc: "/compare",
      gp: "/landing-pages",
      ge: "/ads-settings",
    });
  });

  it("a page the viewer can't see has no shortcut", () => {
    const viewer = shortcutGroups(VIEWER_PRESET);
    const keys = viewer.flatMap((g) => g.entries.map((e) => `${g.leader}${e.key}`));
    expect(keys).toContain("bp");
    expect(keys).not.toContain("am");
    expect(keys).not.toContain("ge");
    expect(viewer.some((g) => g.leader === "a")).toBe(false);
  });

  it("Analyzers follows Advertisements as its own group", () => {
    expect(everything.map((g) => g.label)).toEqual([
      "Advertisements",
      "Analyzers",
      "Budget",
      "Store",
      "Pricing",
      "Reports",
      "Admin",
    ]);
  });
});

describe("reading a key", () => {
  it("reads letters by physical key, so an Arabic layout works", () => {
    expect(shortcutKey(ev({ key: "لا", code: "KeyB" }))).toBe("b");
    expect(shortcutKey(ev({ key: "P", code: "KeyP" }))).toBe("p");
  });

  it("ignores anything held with ⌘, Ctrl or Alt, and auto-repeat", () => {
    expect(shortcutKey(ev({ key: "k", code: "KeyK", metaKey: true }))).toBeNull();
    expect(shortcutKey(ev({ key: "k", code: "KeyK", ctrlKey: true }))).toBeNull();
    expect(shortcutKey(ev({ key: "b", code: "KeyB", altKey: true }))).toBeNull();
    expect(shortcutKey(ev({ key: "b", code: "KeyB", repeat: true }))).toBeNull();
  });

  it("reads ? and Escape; digits and other keys mean nothing", () => {
    expect(shortcutKey(ev({ key: "?", code: "Slash" }))).toBe("?");
    expect(shortcutKey(ev({ key: "/", code: "Slash" }))).toBeNull();
    expect(shortcutKey(ev({ key: "Escape", code: "Escape" }))).toBe("escape");
    expect(shortcutKey(ev({ key: "1", code: "Digit1" }))).toBeNull();
  });

  it("reads [ and ] by physical key, whatever the layout prints on them", () => {
    expect(shortcutKey(ev({ key: "ج", code: "BracketLeft" }))).toBe("[");
    expect(shortcutKey(ev({ key: "د", code: "BracketRight" }))).toBe("]");
    expect(shortcutKey(ev({ key: "[", code: "BracketLeft", metaKey: true }))).toBeNull();
  });

  it("reads 1 to 9 by physical key, never with Shift or a modifier", () => {
    expect(digitKey(ev({ key: "٣", code: "Digit3" }))).toBe(3);
    expect(digitKey(ev({ key: "3", code: "Numpad3" }))).toBe(3);
    expect(digitKey(ev({ key: "PageDown", code: "Numpad3" }))).toBeNull();
    expect(digitKey(ev({ key: "0", code: "Digit0" }))).toBeNull();
    expect(digitKey(ev({ key: "&", code: "Digit7", shiftKey: true }))).toBeNull();
    expect(digitKey(ev({ key: "1", code: "Digit1", metaKey: true }))).toBeNull();
  });

  it("inside the dates, each key picks a preset that exists", () => {
    const known = DATE_PRESETS.map((p) => p.key);
    for (const preset of Object.keys(DATE_PRESET_KEYS)) expect(known).toContain(preset);
    const keys = Object.values(DATE_PRESET_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    expect(datePresetFor(ev({ key: "ف", code: "KeyT" }))).toBe("today");
    expect(datePresetFor(ev({ key: "y", code: "KeyY" }))).toBe("yesterday");
    expect(datePresetFor(ev({ key: "٧", code: "Digit7" }))).toBe("7");
    expect(datePresetFor(ev({ key: "m", code: "KeyM" }))).toBe("this-month");
    expect(datePresetFor(ev({ key: "l", code: "KeyL" }))).toBe("last-month");
    expect(datePresetFor(ev({ key: "q", code: "KeyQ" }))).toBeNull();
    expect(datePresetFor(ev({ key: "t", code: "KeyT", ctrlKey: true }))).toBeNull();
  });

  it("prints keys the way the list shows them", () => {
    expect(formatKeys("bp")).toBe("B P");
  });
});

describe("what a key does (shortcut mode, 2026-12-28)", () => {
  const ctx = (over: Partial<ShortcutContext> = {}): ShortcutContext => ({
    on: true,
    owned: false,
    pending: null,
    groups: everything,
    manyBrands: true,
    hasDates: true,
    ...over,
  });
  const budget = everything.find((g) => g.leader === "b")!;
  const ALL_KEYS = [..."abcdefghijklmnopqrstuvwxyz", "[", "]", "?", "escape"];

  it("off: nothing fires, not even half of a pair", () => {
    for (const k of ALL_KEYS) {
      expect(resolveShortcut(k, ctx({ on: false })), k).toEqual({ do: "nothing" });
      expect(resolveShortcut(k, ctx({ on: false, pending: budget })), k).toEqual({ do: "nothing" });
    }
  });

  it("while something else has focus, nothing fires", () => {
    for (const k of ALL_KEYS) {
      expect(resolveShortcut(k, ctx({ owned: true })), k).toEqual({ do: "nothing" });
    }
  });

  it("the single keys", () => {
    expect(resolveShortcut("?", ctx())).toEqual({ do: "list" });
    expect(resolveShortcut("e", ctx())).toEqual({ do: "explain" });
    expect(resolveShortcut("r", ctx())).toEqual({ do: "brand" });
    expect(resolveShortcut("d", ctx())).toEqual({ do: "dates" });
    expect(resolveShortcut("[", ctx())).toEqual({ do: "step", dir: -1 });
    expect(resolveShortcut("]", ctx())).toEqual({ do: "step", dir: 1 });
  });

  it("one brand: R does nothing", () => {
    expect(resolveShortcut("r", ctx({ manyBrands: false }))).toEqual({ do: "nothing" });
  });

  it("a page with no dates: D, [ and ] do nothing", () => {
    for (const k of ["d", "[", "]"]) {
      expect(resolveShortcut(k, ctx({ hasDates: false })), k).toEqual({ do: "nothing" });
    }
  });

  it("pairs still open pages, and a second key is never read as a single one", () => {
    expect(resolveShortcut("b", ctx())).toEqual({ do: "arm", group: budget });
    expect(resolveShortcut("d", ctx({ pending: budget }))).toMatchObject({
      do: "go",
      entry: { href: "/budget" },
    });
    expect(resolveShortcut("r", ctx({ pending: budget }))).toEqual({ do: "lapse", prevent: false });
    expect(resolveShortcut("escape", ctx({ pending: budget }))).toEqual({ do: "lapse", prevent: true });
    expect(resolveShortcut(null, ctx({ pending: budget }))).toEqual({ do: "lapse", prevent: false });
  });
});

describe("what owns its own keys", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("a field, anything editable, and anything inside a dialog, menu or list", () => {
    // No DOM here: an element that answers `closest` from its own ancestry.
    class FakeElement {
      isContentEditable = false;
      constructor(readonly path: string[]) {}
      closest(selector: string) {
        return selector.split(", ").some((s) => this.path.includes(s)) ? this : null;
      }
    }
    vi.stubGlobal("Element", FakeElement);
    vi.stubGlobal("HTMLElement", FakeElement);
    const owns = (...path: string[]) => ownsKeys(new FakeElement(path) as unknown as EventTarget);
    for (const p of ["input", "textarea", "select", '[role="dialog"]', '[role="menu"]', '[role="listbox"]']) {
      expect(owns("button", p), p).toBe(true);
    }
    expect(owns("button", "main")).toBe(false);
    const editable = new FakeElement(["div"]);
    editable.isContentEditable = true;
    expect(ownsKeys(editable as unknown as EventTarget)).toBe(true);
  });
});

describe("what prints a shortcut", () => {
  // The ⌘K rows once kept printing "G H" with shortcut mode off.
  it.each(["command-palette-dialog.tsx", "keyboard-shortcuts.tsx", "sidebar.tsx"])(
    "%s asks shortcut mode first",
    (file) => {
      const source = readFileSync(join(process.cwd(), "components/layout", file), "utf8");
      expect(source).toContain("formatKeys");
      expect(source).toContain("useShortcutMode()");
    },
  );
});
