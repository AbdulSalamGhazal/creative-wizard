"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { currentAppPathname, usePathname, useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { onOpenShortcutSheet } from "@/lib/shortcut-sheet";
import { navItemHref } from "@/components/layout/nav-items";
import { useExplainMode } from "@/components/explain/explain-mode";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import { brandTarget, datesTarget, useHasDates } from "@/lib/shortcut-targets";
import { DATE_PRESETS } from "@/lib/date-presets";
import {
  BRAND_KEY,
  DATE_PRESET_KEYS,
  DATES_KEY,
  EXPLAIN_KEY,
  NEXT_DATES_KEY,
  PREV_DATES_KEY,
  formatKeys,
  ownsKeys,
  resolveShortcut,
  shortcutGroups,
  shortcutKey,
  type ShortcutEntry,
  type ShortcutGroup,
} from "@/components/layout/nav-shortcuts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";

/** How long a first key waits for its second before it lapses. */
const CHORD_TIMEOUT_MS = 4000;
const MODIFIER_KEYS = new Set(["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn"]);

/**
 * Keyboard navigation (2026-11-22): two letters open a page — B then P is
 * Budget · Plan (`nav-shortcuts.ts` holds the map). The first key raises a
 * strip at the bottom listing that group's second keys; the second key goes;
 * Esc, a click, any other key or a pause lets it lapse. "?" opens the list of
 * every shortcut the viewer has (also reachable from the account menu).
 *
 * Single keys (2026-12-28): E explanation mode, R the brand switcher, D the
 * page's dates, [ and ] the period before and after. What a key does is
 * decided by `resolveShortcut`; this component carries it out.
 *
 * Only in shortcut mode, a person's own switch in the account menu. Silent
 * while you type or while anything sits on top of the page (a dialog, a menu,
 * ⌘K) — those own their keys (`ownsKeys`).
 */
export function KeyboardShortcuts({
  granted,
  manyBrands,
}: {
  granted: string[];
  /** One brand: R does nothing and isn't listed. */
  manyBrands: boolean;
}) {
  const { on } = useShortcutMode();
  const hasDates = useHasDates();
  const groups = useMemo(() => shortcutGroups(granted), [granted]);
  const [pending, setPending] = useState<ShortcutGroup | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pendingRef = useRef<ShortcutGroup | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const router = useRouter();
  const [, startNav] = useNavTransition();
  const pathname = usePathname();
  // Read through a ref so the key listener is not re-bound on every flip.
  const explainMode = useExplainMode();
  const explainRef = useRef(explainMode);
  explainRef.current = explainMode;

  const arm = useCallback((group: ShortcutGroup | null) => {
    window.clearTimeout(timer.current);
    pendingRef.current = group;
    setPending(group);
    if (group) timer.current = window.setTimeout(() => arm(null), CHORD_TIMEOUT_MS);
  }, []);

  const go = useCallback(
    (entry: ShortcutEntry) => {
      // The same href a sidebar click resolves — Budget keeps its ?month=,
      // Pricing its ?v= (navItemHref, from the address bar at key time).
      const target = navItemHref(
        entry,
        currentAppPathname(),
        new URLSearchParams(window.location.search),
      );
      if (target === currentAppPathname() + window.location.search) return;
      startNav(() => router.push(target));
    },
    [router, startNav],
  );

  useEffect(() => onOpenShortcutSheet(() => setSheetOpen(true)), []);
  // Turning the mode off ends what a key had opened.
  useEffect(() => {
    if (on) return;
    arm(null);
    setSheetOpen(false);
  }, [on, arm]);
  // Arriving anywhere (by any means) ends a half-typed shortcut.
  useEffect(() => arm(null), [pathname, arm]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      // A modifier on its own (Shift on the way to "?") is not a keypress yet.
      if (e.defaultPrevented || MODIFIER_KEYS.has(e.key)) return;
      const dates = datesTarget();
      const action = resolveShortcut(shortcutKey(e), {
        on,
        owned: ownsKeys(e.target),
        pending: pendingRef.current,
        groups,
        manyBrands,
        hasDates: dates !== null,
      });
      if (action.do === "nothing") return;
      if (action.do !== "lapse" || action.prevent) e.preventDefault();
      if (pendingRef.current) arm(null);
      switch (action.do) {
        case "arm":
          return arm(action.group);
        case "go":
          return go(action.entry);
        case "list":
          return setSheetOpen(true);
        case "explain":
          return explainRef.current.setOn(!explainRef.current.on);
        case "brand":
          return brandTarget()?.open();
        case "dates":
          return dates?.open();
        case "step":
          return dates?.step(action.dir);
      }
    };
    const onPointer = () => {
      if (pendingRef.current) arm(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [on, groups, manyBrands, arm, go]);

  // The single keys this person can use on THIS page.
  const singles = [
    ...(manyBrands ? [{ key: BRAND_KEY, label: "Change the brand" }] : []),
    { key: EXPLAIN_KEY, label: "Explanation mode" },
    ...(hasDates
      ? [
          { key: DATES_KEY, label: "Change the dates" },
          { key: PREV_DATES_KEY, label: "Previous dates" },
          { key: NEXT_DATES_KEY, label: "Next dates" },
        ]
      : []),
  ];

  return (
    <>
      {/* The hint strip. Announced politely, so a screen reader hears which
          group is waiting for its second key. */}
      <div role="status" aria-live="polite" className="sr-only">
        {pending ? `${pending.label} shortcuts: press a letter, or Escape to cancel.` : ""}
      </div>
      {pending && (
        <div
          aria-hidden
          data-screenshot-exclude
          className="fixed inset-x-0 bottom-[calc(1rem+var(--tabbar,0px))] z-50 flex justify-center px-[var(--gutter)] pointer-events-none"
        >
          <div className="flex max-w-full flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg border border-line bg-popover px-4 py-2.5 text-xs text-ink-2 shadow-md">
            <span className="flex items-center gap-1.5 font-medium text-ink">
              <Kbd>{pending.leader.toUpperCase()}</Kbd>
              {pending.label}
            </span>
            {pending.entries.map((e) => (
              <span key={e.key} className="flex items-center gap-1.5">
                <Kbd>{e.key.toUpperCase()}</Kbd>
                {e.label}
              </span>
            ))}
          </div>
        </div>
      )}
      <Dialog open={sheetOpen} onOpenChange={setSheetOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto" data-screenshot-exclude>
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription className="flex flex-wrap items-center gap-1.5 text-xs text-ink-2">
              Two keys open a page — <Kbd>B</Kbd> then <Kbd>P</Kbd> is Budget · Plan.{" "}
              <Kbd>?</Kbd> shows this list.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
            <SheetSection label="One key" rows={singles} />
            {hasDates && (
              <SheetSection
                leader={DATES_KEY}
                label="Dates"
                rows={DATE_PRESETS.filter((p) => DATE_PRESET_KEYS[p.key]).map((p) => ({
                  key: DATE_PRESET_KEYS[p.key]!,
                  label: p.label,
                }))}
              />
            )}
            {groups.map((g) => (
              <SheetSection key={g.leader} leader={g.leader} label={g.label} rows={g.entries} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** One block of the "?" list: a group's pages behind its first key, or single keys. */
function SheetSection({
  leader = "",
  label,
  rows,
}: {
  /** The key pressed first; none for the single keys. */
  leader?: string;
  label: string;
  rows: readonly { key: string; label: string }[];
}) {
  return (
    <section aria-label={label}>
      <h3 className="mb-1.5 flex items-center gap-2 text-label text-ink-2">
        {leader && <Kbd>{leader.toUpperCase()}</Kbd>}
        {label}
      </h3>
      <ul className="space-y-1">
        {rows.map((r) => {
          const keys = formatKeys(leader + r.key).split(" ");
          return (
            <li key={r.key} className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-ink">{r.label}</span>
              <span className="flex shrink-0 gap-1" aria-label={keys.join(" then ")}>
                {keys.map((k, i) => (
                  <Kbd key={i}>{k}</Kbd>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
