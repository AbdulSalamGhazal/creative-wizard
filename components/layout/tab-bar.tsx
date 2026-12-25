"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "@/components/nav/link";
import { usePathname } from "@/lib/brand-nav";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  homeNavItem,
  isActive,
  navSections,
  type NavItem,
  type NavSectionKey,
} from "@/components/layout/nav-items";
import {
  crumbsFor,
  moduleHue,
  moduleIcon,
  moduleTabLabel,
  type ModuleKey,
} from "@/components/layout/nav-crumbs";
import { useNavLinkProps, type NavLinkProps } from "@/components/layout/use-nav-link";
import { cn } from "@/lib/utils";

interface PhonePage {
  key: string;
  label: string;
  hub?: string;
  link: NavLinkProps;
  active: boolean;
}

/** A module's pages in one flat list, a hub's under its name. */
function pagesOf(
  items: readonly NavItem[],
  pathname: string,
  linkProps: (item: Pick<NavItem, "href" | "group">) => NavLinkProps,
): PhonePage[] {
  return items.flatMap((item): PhonePage[] =>
    item.children
      ? item.children.map((c) => ({
          key: c.href,
          label: c.label,
          hub: item.label,
          link: { href: c.href },
          active: isActive(pathname, c.href),
        }))
      : [
          {
            key: item.href,
            label: item.label,
            link: linkProps(item),
            active: isActive(pathname, item.href, item.exact),
          },
        ],
  );
}

/**
 * Below `lg` the menu is this bar at the bottom of the screen: Home, then a tab
 * per module. A module with several pages opens them in a sheet above the bar,
 * so every page is two taps away; one with a single page goes straight to it.
 * Same nav source as the desktop menu, so the two never drift.
 */
export function TabBar({ granted }: { granted: string[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const linkProps = useNavLinkProps(pathname, searchParams);
  const [openKey, setOpenKey] = useState<NavSectionKey | null>(null);
  // The module the sheet shows, kept while it slides away.
  const [shownKey, setShownKey] = useState<NavSectionKey | null>(null);

  // Close the sheet whenever the route changes (a page tapped).
  useEffect(() => setOpenKey(null), [pathname]);

  const home = homeNavItem(granted);
  const sections = navSections(granted);
  const here = crumbsFor(pathname).module;
  const shown = sections.find((s) => s.key === shownKey);
  if (!home && sections.length === 0) return null;

  const face = (key: ModuleKey) => {
    const Icon = moduleIcon(key);
    return (
      <>
        <Icon className="h-5 w-5" />
        <span className="max-w-full truncate">{moduleTabLabel(key)}</span>
      </>
    );
  };
  const tabClass = (on: boolean) =>
    cn(
      "flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md text-[10px] font-bold transition-colors",
      on ? "text-(--mc)" : "text-ink-2",
    );

  return (
    <>
      <nav
        aria-label="Menu"
        data-screenshot-exclude
        className="fixed inset-x-0 bottom-0 z-30 flex justify-around rounded-t-lg border-t border-line bg-surface/92 px-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] pt-1.5 shadow-3 backdrop-blur-lg lg:hidden"
      >
        {home && (
          <Link
            href={home.href}
            aria-current={here === "home" ? "page" : undefined}
            style={moduleHue("home")}
            className={tabClass(here === "home")}
          >
            {face("home")}
          </Link>
        )}
        {sections.map((section) => {
          const on = here === section.key;
          const pages = pagesOf(section.items, pathname, linkProps);
          const only = pages.length === 1 ? pages[0]! : null;
          return only ? (
            <Link
              key={section.key}
              {...only.link}
              aria-current={only.active ? "page" : undefined}
              style={moduleHue(section.key)}
              className={tabClass(on)}
            >
              {face(section.key)}
            </Link>
          ) : (
            <button
              key={section.key}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={openKey === section.key}
              onClick={() => {
                setShownKey(section.key);
                setOpenKey(section.key);
              }}
              style={moduleHue(section.key)}
              className={tabClass(on)}
            >
              {face(section.key)}
              {on && <span className="sr-only">(current module)</span>}
            </button>
          );
        })}
      </nav>

      <Sheet open={openKey !== null} onOpenChange={(next) => !next && setOpenKey(null)}>
        <SheetContent
          side="bottom"
          aria-describedby={undefined}
          style={shown ? moduleHue(shown.key) : undefined}
          className="max-h-[85dvh] gap-0 rounded-t-lg bg-surface pb-[calc(1rem+env(safe-area-inset-bottom))] lg:hidden"
        >
          {shown && (
            <>
              <SheetHeader className="px-5 pb-2 pt-5">
                <SheetTitle className="flex items-center gap-2.5 text-base">
                  <span className="flex h-7.5 w-7.5 items-center justify-center rounded-sm bg-(--mc) text-on-module">
                    <shown.icon className="h-4 w-4" />
                  </span>
                  {shown.label}
                </SheetTitle>
              </SheetHeader>
              <div className="relative min-h-0 overflow-y-auto px-3">
                {pagesOf(shown.items, pathname, linkProps).map((p) => (
                  <Link
                    key={p.key}
                    {...p.link}
                    prefetch="intent"
                    // The page already showing: no route change comes to close
                    // the sheet, so the tap closes it itself.
                    onClick={(e) => {
                      p.link.onClick?.(e);
                      if (p.active) setOpenKey(null);
                    }}
                    aria-current={p.active ? "page" : undefined}
                    className={cn(
                      "flex h-11 items-center rounded-md px-3 text-sm font-semibold",
                      p.active ? "bg-(--mc)/12 font-bold text-ink" : "text-ink-2 active:bg-surface-2",
                    )}
                  >
                    {p.hub && <span className="mr-1 font-medium text-ink-3">{p.hub} ·</span>}
                    {p.label}
                  </Link>
                ))}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

/**
 * The module's pages as a row under the phone's header: the next page is one
 * tap away without opening the menu. It scrolls sideways and keeps the current
 * page in view by moving the ROW only (never `scrollIntoView`, which moves the
 * window too: `PageTabs`).
 */
export function ModulePages({ granted }: { granted: string[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const linkProps = useNavLinkProps(pathname, searchParams);
  const rowRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const row = rowRef.current;
    const pill = activeRef.current;
    if (!row || !pill) return;
    row.scrollLeft = pill.offsetLeft - (row.clientWidth - pill.offsetWidth) / 2;
  }, [pathname]);

  const { module } = crumbsFor(pathname);
  const section = navSections(granted).find((s) => s.key === module);
  const pages = section ? pagesOf(section.items, pathname, linkProps) : [];
  if (pages.length < 2) return null;
  return (
    <nav
      ref={rowRef}
      aria-label={`${section!.label} pages`}
      className="relative flex gap-1.5 overflow-x-auto overscroll-x-contain px-[var(--gutter)] pb-2 pt-1 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
    >
      {pages.map((p) => (
        <Link
          key={p.key}
          ref={p.active ? activeRef : undefined}
          {...p.link}
          prefetch="intent"
          aria-current={p.active ? "page" : undefined}
          className={cn(
            "inline-flex h-8.5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold focus-visible:-outline-offset-2",
            p.active ? "bg-surface font-bold text-module-ink shadow-1" : "text-ink-2",
          )}
        >
          {p.hub && <span className="sr-only">{p.hub}: </span>}
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
