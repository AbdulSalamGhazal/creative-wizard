"use client";

import { useMemo, useRef } from "react";
import { brandHref, useRouter } from "@/lib/brand-nav";
import {
  Bell,
  Bookmark,
  Clock,
  EyeOff,
  Hash,
  Link2,
  Images,
  MessagesSquare,
  Package,
  Plug,
  Plus,
  Settings,
  Star,
  Upload,
} from "lucide-react";
import { ALL_COMMENTS_TITLE } from "@/lib/activity";
import { PLATFORM_LABEL } from "@/lib/palette";
import { AD_NETWORK_LABEL, adSetPath, campaignPath } from "@/lib/campaign";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { SAVED_VIEW_PAGE_LABEL, SAVED_VIEW_PATH, savedViewHref } from "@/lib/saved-view-href";
import type { PaletteLists } from "@/components/layout/command-palette";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { homeNavItem, navSections, qualifiedNavLabel } from "@/components/layout/nav-items";
import { formatKeys } from "@/components/layout/nav-shortcuts";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useNavTransition } from "@/lib/nav-progress";
import type { Permission } from "@/lib/permissions";
import {
  ADS_SETTINGS_TABS,
  LANDING_PAGES_TABS,
  LIBRARY_TABS,
  NAV_ROUTE_GATES,
  UPLOAD_ORDERS_TABS,
  passes,
  pathGate,
  type Gate,
  type GatedTab,
} from "@/lib/page-gates";

/** Palette entries for a page's GATED tabs (an open tab is the page itself,
 *  which the nav already lists); only tabs given an icon are offered. */
function tabEntries(
  base: string,
  pageLabel: string,
  tabs: readonly GatedTab[],
  icons: Record<string, React.ComponentType<{ className?: string }>>,
) {
  return tabs
    .filter((t): t is GatedTab & { perm: NonNullable<Gate> } => t.perm !== null && t.key in icons)
    .map((t) => ({
      href: `${base}?tab=${t.key}`,
      label: `${pageLabel} · ${t.label}`,
      icon: icons[t.key]!,
      perm: t.perm,
    }));
}

/**
 * Extra destinations the palette offers that the SIDEBAR doesn't: the "new"
 * flows and the in-page tabs, which are real places you'd want to jump to but
 * aren't nav items. Everything else is derived from NAV_ITEMS below, so a new
 * page appears here the moment it's added to the nav — the old hand-kept list
 * had already drifted (no Budget, no Store).
 */
const EXTRA_PAGES: Array<{
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Shown only if the user holds this permission — or, for a list, ANY of
   *  them — AND can open the page it is on (nav items self-gate). */
  perm?: Permission | readonly Permission[];
}> = [
  { href: "/library/new", label: "New creative", icon: Plus, perm: "creative.create" },
  { href: "/reports?new=1", label: "New report", icon: Plus, perm: "reports.edit" },
  // The in-page tabs read their gates from lib/page-gates — the same table
  // the page filters its tab row with (D18), so a tab and its palette entry
  // can't disagree. (Uploaders see Landing pages read-only; E023 sends them.)
  ...tabEntries("/library", "Library", LIBRARY_TABS, { products: Package, angles: Hash }),
  ...tabEntries("/landing-pages", "Landing pages", LANDING_PAGES_TABS, { pages: Link2 }),
  // Upload ads left the sidebar for a button on Ads (15.1): the palette still
  // finds it, for the same people the sidebar used to show it to.
  { href: "/uploads", label: "Upload ads", icon: Upload, perm: NAV_ROUTE_GATES["/uploads"] },
  { href: "/uploads/new", label: "New ad upload", icon: Upload, perm: "upload.import" },
  { href: "/store/uploads/new", label: "New order upload", icon: Upload, perm: "store.upload" },
  // It left the sidebar for a button on Orders (1.14), like Upload ads.
  { href: "/store/uploads", label: "Store · Uploads and fields", icon: Upload, perm: NAV_ROUTE_GATES["/store/uploads"] },
  ...tabEntries("/store/uploads", "Store · Uploads and fields", UPLOAD_ORDERS_TABS, { fields: Settings }),
  ...tabEntries("/ads-settings", "Ads settings", ADS_SETTINGS_TABS, {
    rating: Star,
    window: Clock,
    exclusions: EyeOff,
    columns: Settings,
  }),
  // The user-level pages the bell, the comment panel and the avatar menu lead to — open to
  // every member and otherwise unreachable by search (R-001 / A3-20).
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/activity", label: ALL_COMMENTS_TITLE, icon: MessagesSquare },
  { href: "/account/api", label: "Connect your AI", icon: Plug },
];

/**
 * Every nav destination the user can actually reach, section-labelled, plus the
 * extras above. Derived from `navSections()` so permission filtering, ordering
 * and labels all come from the one nav source.
 */
function usePages(granted: string[]) {
  const { on: shortcutsOn } = useShortcutMode();
  return useMemo(() => {
    const held = new Set(granted);
    const out: Array<{
      href: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      /** Its module, and its keys in shortcut mode, printed at the row's end. */
      where?: string;
    }> = [];
    const where = (module: string, keys: string | undefined) =>
      [module, shortcutsOn && keys && formatKeys(keys)].filter(Boolean).join(" · ");
    const home = homeNavItem(granted);
    if (home) out.push({ href: home.href, label: home.label, icon: home.icon, where: where("", home.keys) });
    for (const section of navSections(granted)) {
      for (const item of section.items) {
        // A hub item (Analyzers) is not itself a page — offer its children.
        if (item.children) {
          for (const c of item.children) {
            out.push({ href: c.href, label: `${item.label} · ${c.label}`, icon: item.icon, where: where(section.label, c.keys) });
          }
          continue;
        }
        out.push({
          href: item.href,
          // Section-qualify where the bare label would be ambiguous on its own
          // — the same rule as the collapsed rail's tooltips.
          label: qualifiedNavLabel(section, item.label),
          icon: item.icon,
          where: where(section.label, item.keys),
        });
      }
    }
    for (const e of EXTRA_PAGES) {
      const perms: readonly Permission[] =
        e.perm === undefined ? [] : typeof e.perm === "string" ? [e.perm] : e.perm;
      const opens = passes(pathGate(e.href), (p) => held.has(p));
      if (opens && (perms.length === 0 || perms.some((p) => held.has(p)))) {
        out.push({ href: e.href, label: e.label, icon: e.icon });
      }
    }
    return out;
  }, [granted, shortcutsOn]);
}

/**
 * Studio's palette over the shared `CommandDialog`: a wide floating card, quiet
 * bold group names, rounded rows on a soft grey, names at one size.
 */
const PALETTE_LOOK = cn(
  "gap-0 border-line bg-surface shadow-3 sm:max-w-[36rem]",
  "[&_[data-slot=command]]:bg-transparent",
  "[&_[data-slot=command-input-wrapper]]:h-14 [&_[data-slot=command-input-wrapper]]:border-line [&_[data-slot=command-input-wrapper]]:pl-4 [&_[data-slot=command-input-wrapper]]:pr-12",
  "[&_[data-slot=command-input]]:text-base [&_[data-slot=command-input]]:font-semibold [&_[data-slot=command-input]]:text-ellipsis",
  "[&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:!font-bold [&_[cmdk-group-heading]]:!text-ink-3",
  "[&_[data-slot=command-separator]]:hidden",
  "[&_[data-slot=command-item]]:gap-2.5 [&_[data-slot=command-item]]:rounded-md [&_[data-slot=command-item]]:!px-2.5 [&_[data-slot=command-item]]:!py-2.5 [&_[data-slot=command-item]]:font-semibold",
  "[&_[data-slot=command-item][data-selected=true]]:bg-surface-2 [&_[data-slot=command-item]>svg]:!h-4 [&_[data-slot=command-item]>svg]:!w-4",
);

/**
 * The ⌘K palette's dialog — cmdk and the two lists. Loaded lazily (W2-8,
 * 2026-10) by `CommandPalette`, which keeps the trigger and the shortcut in
 * every page's first download and preloads this module when the browser is
 * idle (and on the trigger's hover/focus, and on ⌘/Ctrl going down).
 */
export function CommandPaletteDialog({
  open,
  onOpenChange,
  lists,
  listsFailed,
  onRetryLists,
  granted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** This brand's creatives, campaigns and the viewer's saved views, or null
   *  while the first load is on its way (D13). */
  lists: PaletteLists | null;
  /** The first load failed and there is nothing cached to show. */
  listsFailed: boolean;
  onRetryLists: () => void;
  /** The viewer's permission keys — the page list is filtered by them. */
  granted: string[];
}) {
  const creatives = lists?.creatives ?? null;
  const campaigns = lists?.campaigns ?? [];
  const parentCampaigns = lists?.parentCampaigns ?? [];
  // A view whose page this build doesn't know is skipped, never mis-linked.
  // Nor is one whose page is closed to this person (the server drops the
  // closed creatives and campaigns itself).
  const held = new Set(granted);
  const views = (lists?.views ?? []).filter(
    (v) => v.page in SAVED_VIEW_PATH && passes(pathGate(SAVED_VIEW_PATH[v.page]!), (p) => held.has(p)),
  );
  const router = useRouter();
  const [, startNav] = useNavTransition();
  const PAGES = usePages(granted);

  // cmdk's onSelect carries no event, so the key that led to it is noted on
  // the way down: ⌘↵ and ⌘-click (Ctrl on Windows) open a new tab.
  const newTab = useRef(false);
  const note = (e: { metaKey: boolean; ctrlKey: boolean }) => {
    newTab.current = e.metaKey || e.ctrlKey;
  };

  const go = (href: string) => {
    onOpenChange(false);
    if (newTab.current) {
      window.open(brandHref(href), "_blank", "noopener");
      return;
    }
    // Through the nav transition so the global progress bar shows — jumping
    // from the palette is exactly when you can't tell whether it registered.
    startNav(() => router.push(href));
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} className={PALETTE_LOOK}>
      <div className="contents" onKeyDownCapture={note} onClickCapture={note}>
      <CommandInput placeholder="Jump to a page, creative, campaign or ad set…" />
      <CommandList className="max-h-[min(26rem,60dvh)] py-1">
        <CommandEmpty>No matches.</CommandEmpty>
        <CommandGroup heading="Pages">
          {PAGES.map((p) => {
            const Icon = p.icon;
            return (
              <CommandItem key={p.href} value={p.label} onSelect={() => go(p.href)}>
                <Icon className="w-3.5 h-3.5" />
                <span className="min-w-0 truncate">{p.label}</span>
                {p.where && (
                  <span className="ml-auto shrink-0 text-xs text-ink-3 max-sm:hidden">{p.where}</span>
                )}
              </CommandItem>
            );
          })}
        </CommandGroup>
        {/* The creative list arrives on first open (D13): the pages are
            usable at once, and the list says where it is — the comment
            panel's wording for the same two states. */}
        {creatives === null && (
          <div className="px-3 py-2 text-xs text-ink-3" aria-live="polite">
            {listsFailed ? (
              <>
                Couldn&rsquo;t load creatives{" "}
                <span aria-hidden>·</span>{" "}
                <button
                  type="button"
                  onClick={onRetryLists}
                  className="rounded-sm text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                >
                  Retry
                </button>
              </>
            ) : (
              "Loading creatives…"
            )}
          </div>
        )}
        {creatives !== null && creatives.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Creatives">
              {creatives.map((c) => (
                <CommandItem
                  key={c.id}
                  // Use a search-friendly value with both name and product so
                  // typing either narrows in.
                  value={`${c.name} ${c.productName}`}
                  onSelect={() => go(`/library/${encodeURIComponent(c.name)}`)}
                >
                  <Images className="w-3.5 h-3.5" />
                  <span dir="auto" className="min-w-0 truncate">{c.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-ink-3">{c.productName}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {/* Campaigns and saved views (R-027) ride the same first-open fetch. */}
        {/* Two levels (2026-11): a CAMPAIGN, then the AD SETS under campaigns. */}
        {parentCampaigns.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Campaigns">
              {parentCampaigns.map((c) => (
                <CommandItem
                  key={`${c.network}:${c.name}`}
                  // "campaign" in the value so typing the noun narrows to them.
                  value={`campaign ${c.name} ${AD_NETWORK_LABEL[c.network]}`}
                  onSelect={() => go(campaignPath(c.network, c.name))}
                >
                  <span dir="auto" className="min-w-0 truncate">{c.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-ink-3">
                    {AD_NETWORK_LABEL[c.network]}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {campaigns.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Ad sets">
              {campaigns.map((c) => (
                <CommandItem
                  key={c.name}
                  // "ad set" in the value so typing the noun narrows to them.
                  value={`ad set ${c.name} ${PLATFORM_LABEL[c.platform]}`}
                  onSelect={() => go(adSetPath(c.name))}
                >
                  {/* As wide as the other rows' icons; the mark keeps its share
                      of the tile against the dialog's own svg size. */}
                  <PlatformLogo platform={c.platform} className="text-xs [&>svg]:!size-[68%]" />
                  <span dir="auto" className="min-w-0 truncate">{c.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-ink-3">
                    {PLATFORM_LABEL[c.platform]}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {views.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Saved views">
              {views.map((v) => (
                <CommandItem
                  key={v.id}
                  value={`view ${v.name} ${SAVED_VIEW_PAGE_LABEL[v.page]}`}
                  onSelect={() => go(savedViewHref(SAVED_VIEW_PATH[v.page]!, v.query, v.id))}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  <span dir="auto" className="min-w-0 truncate">{v.name}</span>
                  <span className="ml-auto shrink-0 text-xs text-ink-3">
                    {SAVED_VIEW_PAGE_LABEL[v.page]}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
      {/* The keys that work here. A phone has none of them. */}
      <div className="hidden items-center gap-4 border-t border-line px-4 py-2.5 text-xs text-ink-2 sm:flex">
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd> open
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>⌘</Kbd>
          <Kbd>↵</Kbd> new tab
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Kbd>esc</Kbd> close
        </span>
      </div>
      </div>
    </CommandDialog>
  );
}
