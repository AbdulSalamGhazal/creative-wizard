"use client";

import { useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { BrandStyle } from "@/lib/brand-style";
import { BrandMark } from "@/components/account/brand-mark";
import { BRAND_KEY, digitKey } from "@/components/layout/nav-shortcuts";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import { switchTarget, type SwitchTarget } from "@/lib/brand-path";
import { currentAppPathname, useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { isPlainClick } from "@/lib/shallow-url";
import { useBrandTarget } from "@/lib/shortcut-targets";
import { cn } from "@/lib/utils";

interface Props {
  accounts: BrandStyle[];
  activeId: string;
  /** `panel`: the menu's card with the name. `mark`: the brand's picture alone
   *  (the phone's header, the collapsed menu). */
  look?: "panel" | "mark";
}

/** Pure: the brands whose name holds what was typed, in the list's order. */
export function matchingBrands<T extends { name: string }>(brands: readonly T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? brands.filter((b) => b.name.toLowerCase().includes(q)) : [...brands];
}

/**
 * Brand switcher: a card in the menu, a round button in the phone's header
 * (2026-12-25). The brand is in the URL, per TAB (2026-11).
 * Each brand is a real LINK to the same page under that brand's address, so
 * switching moves only THIS tab, and ⌘/middle-click opens the other brand in
 * a new tab beside it. On a page that only exists in the current brand (a
 * creative's or campaign's own page) the link goes to that section's list
 * instead, and a toast says why (`switchTarget`, lib/brand-path.ts).
 * Membership is checked server-side; only allowed brands are listed.
 *
 * With more than one brand the list opens on a search field (2026-12-28):
 * typing narrows it, ↑ ↓ move, Enter goes. In shortcut mode R opens it and
 * 1–9 go to the brand at that place in the list as shown. The field is
 * hand-written rather than cmdk: this ships on every page, and cmdk is kept
 * out of the first download (W2-8).
 */
export function AccountSwitcher({ accounts, activeId, look = "panel" }: Props) {
  const router = useRouter();
  const [pending, startNav] = useNavTransition();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The highlighted row, by place in the list as shown.
  const [at, setAt] = useState(0);
  // Targets are read from the address bar when the list opens — always the
  // page as it is now, filters included.
  const [targets, setTargets] = useState<Record<string, SwitchTarget>>({});
  const { on: shortcutsOn } = useShortcutMode();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const byKey = useRef(false);
  const listId = useId();
  useBrandTarget({
    trigger: triggerRef,
    open: () => {
      byKey.current = true;
      onOpenChange(true);
    },
  });

  const active = accounts.find((a) => a.id === activeId) ?? accounts[0];
  if (!active) return null;
  const many = accounts.length > 1;
  const shown = matchingBrands(accounts, query);

  function onOpenChange(next: boolean) {
    if (next) {
      const path = currentAppPathname();
      const search = window.location.search;
      setTargets(
        Object.fromEntries(
          accounts.map((a) => [
            a.id,
            // This tab's own brand links to the page as it is (⌘-click = a
            // copy of this tab); every other brand to `switchTarget`.
            a.id === activeId
              ? { href: `${window.location.pathname}${search}`, moved: null }
              : switchTarget(a.slug, path, search),
          ]),
        ),
      );
      setQuery("");
      setAt(Math.max(0, accounts.findIndex((a) => a.id === activeId)));
    }
    setOpen(next);
  }

  const targetOf = (brand: BrandStyle): SwitchTarget =>
    targets[brand.id] ?? { href: `/${brand.slug}`, moved: null };

  /** The one way to switch: a click, Enter and a digit all end here. */
  function choose(brand: BrandStyle) {
    setOpen(false);
    if (brand.id === activeId) return;
    const target = targetOf(brand);
    if (target.moved) {
      toast(`Showing ${brand.name}’s ${target.moved.section}`, {
        description: `That ${target.moved.what} is in ${active!.name}.`,
      });
    }
    startNav(() => router.push(target.href));
  }

  function onRowClick(e: MouseEvent<HTMLAnchorElement>, brand: BrandStyle) {
    if (!isPlainClick(e)) return; // new tab / window: the browser follows the href
    e.preventDefault();
    choose(brand);
  }

  function onListKey(e: KeyboardEvent<HTMLElement>) {
    // Enter and the arrows belong to an Arabic or Chinese word being composed.
    if (e.nativeEvent.isComposing) return;
    const digit = shortcutsOn ? digitKey(e.nativeEvent) : null;
    if (digit !== null) {
      e.preventDefault();
      const brand = shown[digit - 1];
      if (brand) choose(brand);
    } else if (e.key === "Enter" && e.target === searchRef.current) {
      // On a row that was tabbed to, Enter is the link's own.
      e.preventDefault();
      const brand = shown[at];
      if (brand) choose(brand);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length > 0) {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length;
      setAt(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          ref={triggerRef}
          title={many && shortcutsOn ? `Switch brand (${BRAND_KEY.toUpperCase()})` : "Switch brand"}
          aria-label={`Brand: ${active.name}. Switch brand`}
          className={cn(
            "flex shrink-0 items-center transition-colors",
            look === "mark"
              ? "mx-auto h-9 w-9 justify-center rounded-full bg-surface shadow-1"
              : "w-full gap-2.5 rounded-md bg-surface-2 p-2 pr-2.5 text-left text-sm font-bold text-ink hover:bg-surface-3",
          )}
        >
          {look === "mark" ? (
            pending ? (
              <Loader2 className="h-4 w-4 animate-spin text-ink-2" />
            ) : (
              <BrandMark brand={active} size="lg" className="h-6.5 w-6.5 rounded-full" />
            )
          ) : (
            <>
              <BrandMark brand={active} size="lg" className="h-8 w-8 rounded-sm text-sm" />
              <span dir="auto" className="min-w-0 flex-1 truncate">
                {active.name}
              </span>
              {pending ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-ink-3" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-ink-3" />
              )}
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={8}
        aria-label="Switch brand"
        className={cn(
          "flex max-h-[60vh] flex-col p-1.5",
          look === "panel" ? "w-55" : "w-60", // 55: the card it hangs from
        )}
        onKeyDown={onListKey}
        onOpenAutoFocus={(e) => {
          const wanted = byKey.current;
          byKey.current = false;
          // A tap must not bring the phone's keyboard up over the list.
          if (!wanted && window.matchMedia("(pointer: coarse)").matches) {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          } else if (many) {
            e.preventDefault();
            searchRef.current?.focus();
          }
        }}
      >
        {many && (
          <div className="relative mb-1.5 shrink-0">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
            />
            <Input
              ref={searchRef}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={shown.length > 0 ? `${listId}-${at}` : undefined}
              aria-label="Search brands"
              autoComplete="off"
              dir="auto"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setAt(0);
              }}
              placeholder="Search brands…"
              className="h-9 pl-8"
            />
          </div>
        )}
        <div id={listId} role="listbox" aria-label="Brands" className="min-h-0 overflow-y-auto">
          {shown.map((a, i) => {
            const current = a.id === activeId;
            return (
              <a
                key={a.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={many ? i === at : current}
                aria-current={current ? "page" : undefined}
                href={targetOf(a).href}
                onClick={(e) => onRowClick(e, a)}
                onPointerMove={() => i !== at && setAt(i)}
                className={cn(
                  "flex items-center gap-2 rounded-sm px-2.5 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
                  i === at && "bg-accent text-accent-foreground",
                )}
              >
                <Check className={cn("h-4 w-4 shrink-0", !current && "opacity-0")} />
                <BrandMark brand={a} size="sm" />
                <span dir="auto" className="min-w-0 flex-1 truncate text-left">
                  {a.name}
                </span>
                {many && shortcutsOn && i < 9 && <Kbd className="hidden md:inline-flex">{i + 1}</Kbd>}
              </a>
            );
          })}
        </div>
        {shown.length === 0 && (
          <p role="status" className="px-2.5 py-2 text-sm text-ink-2">
            No brand by that name
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
