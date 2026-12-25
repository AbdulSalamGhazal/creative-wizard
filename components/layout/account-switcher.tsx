"use client";

import { useState, type MouseEvent } from "react";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BrandStyle } from "@/lib/brand-style";
import { BrandMark } from "@/components/account/brand-mark";
import { switchTarget, type SwitchTarget } from "@/lib/brand-path";
import { currentAppPathname, useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";
import { isPlainClick } from "@/lib/shallow-url";
import { cn } from "@/lib/utils";

interface Props {
  accounts: BrandStyle[];
  activeId: string;
  /** `panel`: the menu's card with the name. `mark`: the brand's picture alone
   *  (the phone's header, the collapsed menu). */
  look?: "panel" | "mark";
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
 */
export function AccountSwitcher({ accounts, activeId, look = "panel" }: Props) {
  const router = useRouter();
  const [pending, startNav] = useNavTransition();
  const [open, setOpen] = useState(false);
  // Targets are read from the address bar when the menu opens — always the
  // page as it is now, filters included.
  const [targets, setTargets] = useState<Record<string, SwitchTarget>>({});

  const active = accounts.find((a) => a.id === activeId) ?? accounts[0];
  if (!active) return null;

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
    }
    setOpen(next);
  }

  function go(e: MouseEvent<HTMLAnchorElement>, brand: BrandStyle, target: SwitchTarget) {
    if (!isPlainClick(e)) return; // new tab / window: the browser follows the href
    e.preventDefault();
    setOpen(false);
    if (brand.id === activeId) return;
    if (target.moved) {
      toast(`Showing ${brand.name}’s ${target.moved.section}`, {
        description: `That ${target.moved.what} is in ${active!.name}.`,
      });
    }
    startNav(() => router.push(target.href));
  }

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Switch brand"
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
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 max-h-[60vh] overflow-y-auto">
        <DropdownMenuLabel>Brand</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {accounts.map((a) => {
          const target = targets[a.id] ?? { href: `/${a.slug}`, moved: null };
          const current = a.id === activeId;
          return (
            <DropdownMenuItem key={a.id} asChild className="gap-2">
              <a
                href={target.href}
                aria-current={current ? "page" : undefined}
                onClick={(e) => go(e, a, target)}
              >
                <Check className={current ? "w-4 h-4 shrink-0" : "w-4 h-4 shrink-0 opacity-0"} />
                <BrandMark brand={a} size="sm" />
                <span className="truncate">{a.name}</span>
              </a>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
