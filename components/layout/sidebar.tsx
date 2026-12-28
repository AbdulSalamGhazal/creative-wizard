"use client";

import { useEffect, useRef, useState } from "react";
import Link from "@/components/nav/link";
import { useSearchParams } from "next/navigation";
import { usePathname } from "@/lib/brand-nav";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  homeNavItem,
  isActive,
  navSections,
  qualifiedNavLabel,
  sectionForPath,
  type NavItem,
  type NavSectionKey,
} from "@/components/layout/nav-items";
import { useNavLinkProps, type NavLinkProps } from "@/components/layout/use-nav-link";
import { useOpenGroups } from "@/components/layout/use-open-groups";
import { formatKeys } from "@/components/layout/nav-shortcuts";
import { menuPanelClass } from "@/components/layout/shell-styles";
import { moduleHue } from "@/components/layout/nav-crumbs";
import { AccountSwitcher } from "@/components/layout/account-switcher";
import { LogoMark } from "@/components/layout/logo-mark";
import { BrandWordmark } from "@/components/layout/brand-wordmark";
import { Kbd } from "@/components/ui/kbd";
import { openShortcutSheet } from "@/lib/shortcut-sheet";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import type { BrandStyle } from "@/lib/brand-style";

const STORAGE_KEY = "sidebar-collapsed";

/** "Budget · Plan" + "bp" → "Budget · Plan (B P)" — a nav tooltip with its
 *  shortcut. No keys are passed while shortcut mode is off. */
function withKeys(label: string, keys: string | undefined): string {
  return keys ? `${label} (${formatKeys(keys)})` : label;
}

interface Props {
  granted: string[];
  userId: string;
  accounts: BrandStyle[];
  activeAccountId: string;
  /** The groups this person left open, read from their cookie on the server. */
  openGroups: NavSectionKey[] | null;
}

/**
 * The Studio menu (approved 2026-12-25): a floating panel holding the logo,
 * the brand switcher, Home, then one group per module that opens to its pages.
 * Groups open independently and the choice is remembered (`nav-open.ts`). Each
 * module keeps its own hue (`--mc`) wherever it is named.
 */
export function Sidebar({ granted, userId, accounts, activeAccountId, openGroups }: Props) {
  const pathname = usePathname();
  // Budget links carry the current ?month= — the href is progressive
  // enhancement (hence the <Suspense> the layout wraps this in for
  // useSearchParams); the click handler re-derives it from window.location so
  // the month survives regardless of hydration timing. See use-nav-link.ts.
  const searchParams = useSearchParams();
  const linkProps = useNavLinkProps(pathname, searchParams);
  const [collapsed, setCollapsed] = useState(false);
  const { on: shortcutsOn } = useShortcutMode();

  // Restore the persisted collapse preference after mount. Server renders the
  // expanded default, so there's no hydration mismatch — collapsed users see a
  // brief expanded frame, same trade-off as the theme without an inline script.
  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === "1") setCollapsed(true);
    } catch {
      /* storage disabled — stay expanded */
    }
  }, []);

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });

  const home = homeNavItem(granted);
  const sections = navSections(granted);
  const [open, toggle] = useOpenGroups(sections, pathname, userId, openGroups);
  const currentSection = sectionForPath(sections, pathname);

  // With several groups open the list can be longer than the panel: keep the
  // current page in view by moving the LIST only (never `scrollIntoView`, which
  // moves the window too: `PageTabs`).
  const listRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const here = list?.querySelector('[aria-current="page"]');
    if (!list || !here) return;
    const frame = list.getBoundingClientRect();
    const row = here.getBoundingClientRect();
    if (row.top < frame.top) list.scrollTop -= frame.top - row.top + 40;
    else if (row.bottom > frame.bottom) list.scrollTop += row.bottom - frame.bottom + 40;
  }, [pathname, collapsed]);

  const logo = (
    <>
      <LogoMark className="h-8 w-8" />
      {!collapsed && <BrandWordmark className="text-xl leading-none" />}
    </>
  );
  const logoClass = cn("flex items-center gap-2.5 rounded-md", collapsed ? "justify-center" : "px-1.5");

  return (
    <aside
      aria-label="Menu"
      className={cn(
        menuPanelClass,
        "gap-3.5 pb-3 pt-4 transition-[width] duration-200 ease-out",
        collapsed ? "w-16 px-2" : "w-61 px-3",
      )}
    >
      {home ? (
        <Link href={home.href} aria-label="Wizard home" className={logoClass}>
          {logo}
        </Link>
      ) : (
        <div className={logoClass}>{logo}</div>
      )}

      <AccountSwitcher
        accounts={accounts}
        activeId={activeAccountId}
        look={collapsed ? "mark" : "panel"}
      />

      <nav
        ref={listRef}
        aria-label="Pages"
        className={cn(
          "min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          collapsed ? "space-y-1" : "space-y-0.5",
        )}
      >
        {home &&
          (collapsed ? (
            <RailLink
              item={home}
              link={linkProps(home)}
              active={isActive(pathname, home.href)}
              title={home.label}
              module="home"
            />
          ) : (
            <Link
              {...linkProps(home)}
              title={withKeys(home.label, shortcutsOn ? home.keys : undefined)}
              aria-current={isActive(pathname, home.href) ? "page" : undefined}
              style={moduleHue("home")}
              className={cn(
                headClass,
                isActive(pathname, home.href) && "bg-(--mc)/10 text-ink hover:bg-(--mc)/10",
              )}
            >
              <HeadIcon icon={home.icon} here={isActive(pathname, home.href)} />
              <span className="flex-1">{home.label}</span>
              {shortcutsOn && <Kbd className={keyHintClass}>{formatKeys(home.keys!)}</Kbd>}
            </Link>
          ))}

        {sections.map((section) => {
          const here = currentSection === section.key;
          if (collapsed) {
            return (
              <div key={section.key} className="space-y-1 border-t border-line pt-1">
                {section.items.map((item) => (
                  <RailLink
                    key={item.label}
                    item={item}
                    link={item.children ? { href: item.href } : linkProps(item)}
                    active={
                      item.children
                        ? item.children.some((c) => isActive(pathname, c.href))
                        : isActive(pathname, item.href, item.exact)
                    }
                    // Section-qualified: two "Plan"s were indistinguishable
                    // by tooltip (R-088).
                    title={qualifiedNavLabel(section, item.label)}
                    module={section.key}
                  />
                ))}
              </div>
            );
          }
          const listId = `menu-group-${section.key}`;
          const isOpen = open.includes(section.key);
          return (
            <div key={section.key} style={moduleHue(section.key)}>
              <button
                type="button"
                onClick={() => toggle(section.key)}
                aria-expanded={isOpen}
                aria-controls={listId}
                className={cn(headClass, "w-full text-left", isOpen && "text-ink")}
              >
                <HeadIcon icon={section.icon} here={here} />
                <span className="flex-1">{section.label}</span>
                {here && !isOpen && <span className="sr-only">(current page)</span>}
                <ChevronDown
                  aria-hidden
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-ink-3 transition-transform duration-150",
                    !isOpen && "-rotate-90",
                  )}
                />
              </button>
              {isOpen && (
                <div
                  id={listId}
                  className="mb-2 ml-[21px] mt-0.5 space-y-px border-l-2 border-(--mc)/20 pl-3"
                >
                  {section.items.flatMap((item) =>
                    item.children
                      ? item.children.map((c) => (
                          <PageLink
                            key={c.href}
                            link={{ href: c.href }}
                            label={c.label}
                            hub={item.label}
                            title={`${item.label} · ${c.label}`}
                            keys={shortcutsOn ? c.keys : undefined}
                            active={isActive(pathname, c.href)}
                            near={here}
                          />
                        ))
                      : [
                          <PageLink
                            key={item.href}
                            link={linkProps(item)}
                            label={item.label}
                            title={qualifiedNavLabel(section, item.label)}
                            keys={shortcutsOn ? item.keys : undefined}
                            active={isActive(pathname, item.href, item.exact)}
                            near={here}
                          />,
                        ],
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div
        className={cn(
          "flex items-center border-t border-line pt-2 text-xs text-ink-2",
          collapsed ? "justify-center" : "justify-between",
        )}
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? "Expand menu" : "Collapse menu"}
          aria-label={collapsed ? "Expand menu" : "Collapse menu"}
          aria-pressed={collapsed}
          className={footButtonClass}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && "Collapse"}
        </button>
        {!collapsed && shortcutsOn && (
          <button type="button" onClick={openShortcutSheet} className={footButtonClass}>
            <Kbd>?</Kbd> shortcuts
          </button>
        )}
      </div>
    </aside>
  );
}

const footButtonClass =
  "flex h-8 items-center gap-1.5 rounded-md px-2 transition-colors hover:bg-surface-2 hover:text-ink";

/** Home and the group headers: one line, one look. */
const headClass =
  "group flex h-10 items-center gap-2.5 rounded-md pl-1.5 pr-2.5 text-sm font-bold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink";

/** A page's keys, shown where the pointer or the page is. */
const keyHintClass =
  "opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-[current=page]:opacity-100";

/** A module's icon on its own hue: tinted, or solid where the page is. */
function HeadIcon({
  icon: Icon,
  here,
}: {
  icon: React.ComponentType<{ className?: string }>;
  here: boolean;
}) {
  return (
    <span
      className={cn(
        "flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-sm",
        here ? "bg-(--mc) text-on-module" : "bg-(--mc)/12 text-(--mc)",
      )}
    >
      <Icon className="h-4 w-4" />
    </span>
  );
}

function PageLink({
  link,
  label,
  hub,
  title,
  keys,
  active,
  near,
}: {
  link: NavLinkProps;
  label: string;
  /** The hub the page belongs to ("Analyzers"), named quietly before it. */
  hub?: string;
  title: string;
  keys: string | undefined;
  active: boolean;
  /** In the group of the page showing. */
  near: boolean;
}) {
  return (
    <Link
      {...link}
      // Any number of groups can be open: only the current one prepares its
      // pages ahead, the rest when pointed at.
      prefetch={near ? undefined : "intent"}
      title={withKeys(title, keys)}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-8.5 items-center gap-1.5 whitespace-nowrap rounded-md pl-2.5 pr-2 text-sm font-semibold transition-colors",
        active
          ? "bg-(--mc)/12 font-bold text-module-ink"
          : "text-ink-2 hover:bg-surface-2 hover:text-ink",
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        {hub && <span className="font-medium text-ink-3">{hub} · </span>}
        {label}
      </span>
      {/* A hub's page has no room for both: its keys are in the tooltip. */}
      {keys && !hub && (
        <Kbd className={cn(keyHintClass, "text-[10px]")}>{formatKeys(keys)}</Kbd>
      )}
    </Link>
  );
}

/** A page in the collapsed panel: its icon, its name on hover. */
function RailLink({
  item,
  link,
  active,
  title,
  module,
}: {
  item: NavItem;
  link: NavLinkProps;
  active: boolean;
  title: string;
  module: NavSectionKey | "home";
}) {
  const Icon = item.icon;
  const { on: shortcutsOn } = useShortcutMode();
  return (
    <Link
      {...link}
      title={withKeys(title, shortcutsOn ? item.keys : undefined)}
      aria-label={title}
      aria-current={active ? "page" : undefined}
      style={moduleHue(module)}
      className={cn(
        "mx-auto flex h-9 w-9 items-center justify-center rounded-md transition-colors",
        active ? "bg-(--mc) text-on-module" : "text-ink-2 hover:bg-(--mc)/12 hover:text-(--mc)",
      )}
    >
      <Icon className="h-4 w-4" />
    </Link>
  );
}
