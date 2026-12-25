import {
  HOME_ITEM,
  NAV_ITEMS,
  NAV_SECTIONS,
  isActive,
  type NavSectionKey,
} from "@/components/layout/nav-items";
import { ALL_COMMENTS_TITLE } from "@/lib/activity";

/** A module of the app: a menu group, or Home, which stands above them. */
export type ModuleKey = NavSectionKey | "home";

export interface Crumbs {
  /** The module the page belongs to; null for a page of no module. */
  module: ModuleKey | null;
  /** The menu page it is, or sits under. */
  page: { label: string; href: string } | null;
  /** A page below that one: an entity's name, or a "new" flow. */
  child: { label: string; entity: boolean } | null;
}

/**
 * Pages the menu doesn't list, by the page that leads to them. The labels are
 * the pages' own titles.
 */
const BELOW: ReadonlyArray<{ path: string; under: string; label: string }> = [
  { path: "/library/new", under: "/library", label: "New creative" },
  { path: "/library/bulk", under: "/library", label: "Bulk add creatives" },
  { path: "/campaigns/new", under: "/campaigns", label: "New campaign" },
  { path: "/uploads/new", under: "/summary", label: "New upload" },
  { path: "/uploads", under: "/summary", label: "Upload ads" },
  { path: "/store/uploads/new", under: "/store/orders", label: "New order upload" },
  { path: "/store/uploads", under: "/store/orders", label: "Uploads and fields" },
];

/** Pages of no module: they are about the person, or the whole brand. */
const APART: Readonly<Record<string, string>> = {
  "/notifications": "Notifications",
  "/activity": ALL_COMMENTS_TITLE,
  "/account/api": "Connect your AI",
};

/** An entity's own page: its last segment is the entity's name. */
const ENTITY = [
  /^\/library\/([^/]+)$/,
  /^\/ad-sets\/([^/]+)$/,
  /^\/campaigns\/[^/]+\/([^/]+)$/,
  /^\/landing-pages\/([^/]+)$/,
];

const MENU_PAGES = NAV_ITEMS.flatMap((item) =>
  item.children
    ? item.children.map((c) => ({ href: c.href, label: c.label, group: item.group, exact: false }))
    : [{ href: item.href, label: item.label, group: item.group, exact: item.exact ?? false }],
);

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Where a page sits: Module › Page › the thing on it. Read off the menu's own
 * data, so a new page needs no entry here. Knows nothing of permissions; the
 * header links only what the viewer can open.
 */
export function crumbsFor(pathname: string): Crumbs {
  if (pathname === HOME_ITEM.href) {
    return { module: "home", page: { label: HOME_ITEM.label, href: HOME_ITEM.href }, child: null };
  }
  const apart = APART[pathname];
  if (apart) return { module: null, page: { label: apart, href: pathname }, child: null };

  const below = BELOW.find((b) => b.path === pathname);
  const at = below?.under ?? pathname;
  const page = MENU_PAGES.find((p) => isActive(at, p.href, p.exact));
  if (!page) return { module: null, page: null, child: null };

  let child: Crumbs["child"] = null;
  if (below) child = { label: below.label, entity: false };
  else {
    const name = ENTITY.map((re) => re.exec(pathname)?.[1]).find((n) => n !== undefined);
    if (name) child = { label: decode(name), entity: true };
  }
  return { module: page.group, page: { label: page.label, href: page.href }, child };
}

/** A module's name in the header. */
export function moduleLabel(key: ModuleKey): string {
  return key === "home" ? HOME_ITEM.label : NAV_SECTIONS.find((s) => s.key === key)!.label;
}

/** Its short name, for the phone's tab bar. */
export function moduleTabLabel(key: ModuleKey): string {
  return key === "ads" ? "Ads" : moduleLabel(key);
}

export function moduleIcon(key: ModuleKey): React.ComponentType<{ className?: string }> {
  return key === "home" ? HOME_ITEM.icon : NAV_SECTIONS.find((s) => s.key === key)!.icon;
}

/** The module's own hue, as `--mc` for whatever draws it — the shade that
 *  carries a white icon and reads as a label (`-fill`, globals.css). */
export function moduleHue(key: ModuleKey): React.CSSProperties {
  return { "--mc": `var(--m-${key}-fill)` } as React.CSSProperties;
}

/**
 * Kickers the header already says: a page's eyebrow naming its own module (or
 * the Analyzers hub) is kept for screen readers and not drawn twice.
 */
const SAID_BY_HEADER = new Set<string>([...NAV_SECTIONS.map((s) => s.label), "Analyzers"]);

export function saidByHeader(eyebrow: string): boolean {
  return SAID_BY_HEADER.has(eyebrow);
}
