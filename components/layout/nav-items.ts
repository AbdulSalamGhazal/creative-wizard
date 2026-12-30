import {
  ChartPie,
  House,
  LayoutDashboard,
  Images,
    LineChart,
  Table2,
  Link2,
  Settings2,
  ShoppingBag,
  Filter,
  Megaphone,
  Scale,
  Wallet,
  CalendarDays,
  NotebookPen,
  Users,
  ScrollText,
  Workflow,
  FlaskConical,
  TrendingUp,
  MonitorPlay,
  DollarSign,
  Store,
  Calculator,
  Shield,
  Receipt,
  Building2,
  FileChartColumn,
  FileText,
} from "lucide-react";
import type { Permission } from "@/lib/permissions";
import { NAV_ROUTE_GATES, PAGE_PERMS, type PageRoute } from "@/lib/page-gates";

/**
 * Single source of truth for the app's navigation. Consumed by both the desktop
 * Sidebar (lg+) and the phone's tab bar (below lg) so the two can never drift.
 * Keep this data-only (no JSX) so either surface can render it.
 *
 * The nav is grouped into labeled SECTIONS (see `NAV_SECTIONS`):
 * Advertisements (the analytics/ads pages), Budget (the monthly plan module),
 * Store (the Salla order module), Price structure, and Admin. The sections are
 * an ACCORDION in both navs — one open at a time, the current page's section
 * by default (`sectionForPath`, 2026-11-08).
 */
export interface NavChild {
  href: string;
  label: string;
  /** Its keyboard shortcut — the hub's key then its own (`nav-shortcuts.ts`). */
  keys: string;
  /** Its page's own gate — see `NavItem.perms`. */
  perms: Permission[];
}

/** A page's sidebar gate: the grant that opens it. */
const opens = (route: PageRoute): Permission[] => [PAGE_PERMS[route]];

/**
 * The sidebar sections, in display order. Each header is its icon + label
 * (design A, 2026-11-08): the icons are the SECTION's own and never repeat an
 * item's — Campaigns already wears the megaphone, so Advertisements is the
 * play-screen.
 */
export const NAV_SECTIONS = [
  // The key stays "ads" (it is a code name, read by qualifiedNavLabel and the
  // tests); only the visible label is the long form (2026-11-08).
  { key: "ads", label: "Advertisements", icon: MonitorPlay, shortcut: "g" },
  { key: "budget", label: "Budget", icon: DollarSign, shortcut: "b" },
  { key: "store", label: "Store", icon: Store, shortcut: "s" },
  // The module is "Price Structure" in code and URLs; its NAME is Pricing
  // (user, 2026-11-08) — labels, eyebrows, tab titles, the Team page.
  { key: "pricing", label: "Pricing", icon: Calculator, shortcut: "p" },
  // Reports (2026-12-30): one page. "r" alone switches brands, so the section
  // leads with "o".
  { key: "reports", label: "Reports", icon: FileChartColumn, shortcut: "o" },
  { key: "admin", label: "Admin", icon: Shield, shortcut: "a" },
] as const;
export type NavSectionKey = (typeof NAV_SECTIONS)[number]["key"];

export interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: NavSectionKey;
  /** When present, this item is a collapsible section, not a direct link. */
  children?: NavChild[];
  /**
   * Its keyboard shortcut: the section's `shortcut` then its own letter
   * ("bp" = B then P → Budget · Plan; user-approved key map, 2026-11-22). A
   * hub has none — its `hubShortcut` leads its children's `keys`.
   */
  keys?: string;
  /** A hub's own first key (Analyzers: T). */
  hubShortcut?: string;
  /**
   * Highlight only on an exact pathname match (no prefix matching). Needed for
   * an index item whose siblings live under it (e.g. Budget's Today at
   * `/budget` next to `/budget/plan`).
   */
  exact?: boolean;
  /**
   * Permissions that unlock this item — shown when the user holds AT LEAST ONE.
   * Every page has one since 2026-12-25; a hub's children carry their own.
   * Admins hold every permission, so they always see gated items. NEVER a
   * hand-written list: a gated item reads its route's `NAV_ROUTE_GATES`
   * entry, derived from the page's own tab and action gates (D18).
   */
  perms?: Permission[];
}

/**
 * The Analyzers hub (was "Trends", 2026-11-08): Compare · Breakdown · Fatigue
 * since 2026-12 (the Advertising list). Changes became the Overview's What
 * changed; Angles and Types merged into Breakdown; Launches became Fatigue;
 * Video went (its rates live on each video's page); LPs became the main-menu
 * Landing pages. Every old `/trends/*` address redirects with its query.
 */
export const ANALYZERS_CHILDREN: NavChild[] = [
  { href: "/compare", label: "Compare", keys: "tc", perms: opens("/compare") },
  { href: "/trends/breakdown", label: "Breakdown", keys: "tb", perms: opens("/trends/breakdown") },
  { href: "/trends/fatigue", label: "Fatigue", keys: "tf", perms: opens("/trends/fatigue") },
];

/**
 * Home (2026-12-25): the first line of the menu, above the sections and in
 * none of them — the page a brand opens on. Both navs, the palette and the
 * shortcuts place it themselves (`homeNavItem`); `group` only says it carries
 * no URL param.
 */
export const HOME_ITEM: NavItem = {
  href: "/",
  label: "Home",
  icon: House,
  group: "ads",
  keys: "gh",
  perms: [...NAV_ROUTE_GATES["/"]],
};

/** Home for a holder of `granted`, or null when it would show them nothing. */
export function homeNavItem(granted: Iterable<string>): NavItem | null {
  const set = new Set(granted);
  return HOME_ITEM.perms!.some((p) => set.has(p)) ? HOME_ITEM : null;
}

export const NAV_ITEMS: NavItem[] = [
  // ── Advertisements ───────────────────────────────────────────────────────
  // Order (user, 2026-11-08; 2026-12 list): Overview · Library · Ads ·
  // Campaigns · Canvas · Funnel · Landing pages · Analyzers · Ads settings.
  // Upload ads left the menu for a button on Ads (15.1); Ad sets left it for
  // the Campaigns page's "Ad sets only" view (5.6) — `/ad-sets` lights
  // Campaigns (`ACTIVE_ALIASES`).
  // "Overview" since 2026-12 (user decision): the Dashboard with Changes'
  // What changed merged in. "d" stays its key — muscle memory, and "o" is free
  // of meaning here anyway.
  { href: "/overview", label: "Overview", icon: LayoutDashboard, group: "ads", keys: "gd", perms: opens("/overview") },
  { href: "/library", label: "Library", icon: Images, group: "ads", keys: "gl", perms: opens("/library") },
  { href: "/summary", label: "Ads", icon: Table2, group: "ads", keys: "ga", perms: opens("/summary") },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone, group: "ads", keys: "gc", perms: opens("/campaigns") },
  // The campaign↔creative graph — read-only, sits with the two things it joins.
  { href: "/canvas", label: "Canvas", icon: Workflow, group: "ads", keys: "gn", perms: opens("/canvas") },
  { href: "/funnel", label: "Funnel", icon: Filter, group: "ads", keys: "gf", perms: opens("/funnel") },
  // Performance by the landing page an ad sent traffic to (its ` @code`), and
  // the registry of pages — one place for everything about them (10.1, 2.33).
  { href: "/landing-pages", label: "Landing pages", icon: Link2, group: "ads", keys: "gp", perms: opens("/landing-pages") },
  // Analyzers is a hub, not a page: the href is its first child (used when the
  // desktop rail is collapsed to icons).
  {
    href: ANALYZERS_CHILDREN[0]!.href,
    label: "Analyzers",
    icon: LineChart,
    group: "ads",
    children: ANALYZERS_CHILDREN,
    hubShortcut: "t",
  },
  // The rules that decide how ads are judged (16.12) — last, like a settings
  // page; shown to whoever can open one of its tabs.
  {
    href: "/ads-settings",
    keys: "ge",
    label: "Ads settings",
    icon: Settings2,
    group: "ads",
    perms: [...NAV_ROUTE_GATES["/ads-settings"]],
  },

  // ── Budget ───────────────────────────────────────────────────────────────
  // Monthly plan-vs-actual (editing is gated behind budget.manage). Daily is the section's index route, so it
  // matches exactly — otherwise it would stay lit on every sibling page.
  // Three pages since 2026-12-24: Today and the day page merged into Daily;
  // Analysis and Review are gone (their addresses redirect).
  { href: "/budget", label: "Daily", icon: CalendarDays, group: "budget", keys: "bd", exact: true, perms: opens("/budget") },
  { href: "/budget/plan", label: "Plan", icon: NotebookPen, group: "budget", keys: "bp", perms: opens("/budget/plan") },
  // Influencer deals, partnership ads: money no upload reports.
  { href: "/budget/costs", label: "Extra costs", icon: Receipt, group: "budget", keys: "bc", perms: opens("/budget/costs") },

  // ── Store ────────────────────────────────────────────────────────────────
  {
    // The orders table.
    href: "/store/orders",
    keys: "so",
    label: "Orders",
    icon: ShoppingBag,
    group: "store",
    perms: opens("/store/orders"),
  },
  {
    // What the orders themselves say (volume, revenue, AOV, breakdowns) —
    // store facts only, no ads side. Sits BETWEEN the raw table and the
    // ads-vs-store comparison, which is the order you read them in.
    href: "/store/insights",
    keys: "si",
    label: "Insights",
    icon: ChartPie,
    group: "store",
    perms: opens("/store/insights"),
  },
  {
    // How far each platform's claimed orders can be believed, against the
    // store's own orders and their UTMs (2026-12-24: UTMs + Reconciliation).
    href: "/store/attribution",
    keys: "sa",
    label: "Attribution",
    icon: Scale,
    group: "store",
    perms: opens("/store/attribution"),
  },
  {
    // The brand's products (2026-12-04, was "Product costs"): each Salla SKU
    // in one product, and what each costs per unit — the COGS input.
    // Editing needs config.store. Uploading orders is a
    // button on Orders (2026-12-24), not an entry here.
    href: "/store/products",
    keys: "sp",
    label: "Products",
    icon: Receipt,
    group: "store",
    perms: opens("/store/products"),
  },

  // ── Price structure ──────────────────────────────────────────────────────
  // Offer pricing → Clean Money Left → the ROAS each offer and mix needs
  // (2026-11). The live setup and its scenarios are switched in the
  // page header's menu, not here. Links carry the open one (`?v=`) like Budget's month.
  {
    href: "/price-structure/results",
    keys: "pr",
    label: "Results",
    icon: Wallet,
    group: "pricing",
    perms: opens("/price-structure/results"),
  },
  {
    href: "/price-structure/lab",
    keys: "pl",
    label: "Lab",
    icon: FlaskConical,
    group: "pricing",
    perms: opens("/price-structure/lab"),
  },
  {
    href: "/price-structure/plan",
    keys: "pp",
    label: "Plan",
    icon: TrendingUp,
    group: "pricing",
    perms: opens("/price-structure/plan"),
  },

  // ── Reports ──────────────────────────────────────────────────────────────
  // Documents of blocks built from the other pages' numbers (2026-12-30).
  { href: "/reports", label: "Reports", icon: FileText, group: "reports", keys: "or", perms: opens("/reports") },

  // ── Admin ────────────────────────────────────────────────────────────────
  {
    href: "/admin/brands",
    keys: "ab",
    label: "Brands",
    icon: Building2,
    group: "admin",
    perms: [...NAV_ROUTE_GATES["/admin/brands"]],
  },
  {
    href: "/admin/users",
    keys: "am",
    label: "Team",
    icon: Users,
    group: "admin",
    perms: [...NAV_ROUTE_GATES["/admin/users"]],
  },
  {
    href: "/admin/audit",
    keys: "al",
    label: "Audit log",
    icon: ScrollText,
    group: "admin",
    perms: [...NAV_ROUTE_GATES["/admin/audit"]],
  },
];

/**
 * Nav items visible to a user holding `granted` permissions: an item needs at
 * least one of its `perms`, a hub at least one visible child. (Admins
 * hold every permission, so they see everything.)
 */
export function visibleNavItems(granted: Iterable<string>): NavItem[] {
  const set = granted instanceof Set ? granted : new Set(granted);
  const shown = (perms: readonly Permission[] | undefined) => !perms || perms.some((p) => set.has(p));
  return NAV_ITEMS.flatMap((item) => {
    if (!item.children) return shown(item.perms) ? [item] : [];
    // A hub shows for what is left in it, and leads to the first of them.
    const children = item.children.filter((c) => shown(c.perms));
    return children.length > 0 ? [{ ...item, href: children[0]!.href, children }] : [];
  });
}

/**
 * The visible nav grouped into its sections (label + items), in display order.
 * Sections with no visible items are dropped. Both navs render from this so the
 * section grouping lives in ONE place.
 */
export function navSections(
  granted: Iterable<string>,
): Array<{
  key: NavSectionKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: NavItem[];
}> {
  const items = visibleNavItems(granted);
  return NAV_SECTIONS.map((s) => ({
    key: s.key,
    label: s.label,
    icon: s.icon,
    items: items.filter((i) => i.group === s.key),
  })).filter((s) => s.items.length > 0);
}

/**
 * An item's label where it must stand ALONE — the ⌘K palette's page list and
 * the collapsed rail's tooltip (R-088): section-qualified ("Budget ·
 * Overview", "Pricing · Plan") except in Ads, the default section, or
 * where the item already IS the section's name. One rule for both.
 */
export function qualifiedNavLabel(
  section: { key: NavSectionKey; label: string },
  itemLabel: string,
): string {
  return section.key === "ads" || itemLabel === section.label
    ? itemLabel
    : `${section.label} · ${itemLabel}`;
}

/**
 * The section the current page lives in — the group the menu opens on
 * arrival. Checks every item and every hub child (the hub's own href is just
 * its first child's). `null` for a page outside the nav (Notifications, a
 * creative's detail page under no item…), where the caller falls back to the
 * first section.
 */
export function sectionForPath(
  sections: ReadonlyArray<{ key: NavSectionKey; items: NavItem[] }>,
  pathname: string,
): NavSectionKey | null {
  for (const section of sections) {
    for (const item of section.items) {
      if (item.children) {
        if (item.children.some((c) => isActive(pathname, c.href))) return section.key;
      } else if (isActive(pathname, item.href, item.exact)) {
        return section.key;
      }
    }
  }
  return null;
}

/**
 * Routes that belong to an item without sitting under its href: the
 * Campaigns page's "Ad sets only" view and every ad set's page live at
 * `/ad-sets…` (2026-12, Ads list 5.6).
 */
const ACTIVE_ALIASES: Readonly<Record<string, readonly string[]>> = {
  "/campaigns": ["/ad-sets"],
  "/store/orders": ["/store/uploads"],
};

/** Whether a nav href matches the current pathname (exact for "/", prefix else). */
export function isActive(pathname: string, href: string, exact?: boolean): boolean {
  if (href === "/" || exact) return pathname === href;
  const under = (h: string) => pathname === h || pathname.startsWith(`${h}/`);
  return under(href) || (ACTIVE_ALIASES[href] ?? []).some(under);
}

const MONTH_PARAM = /^\d{4}-\d{2}$/;
const UUID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The sections whose links carry a URL param while the user is inside them:
 * Budget keeps `?month=` across its pages, Price structure keeps
 * the open version `?v=` across its four pages (each browser tab has its own
 * version open — brief §7). A value that fails the shape is dropped.
 */
export const CARRIED_PARAMS: Partial<
  Record<NavSectionKey, { prefix: string; param: string; shape: RegExp }>
> = {
  budget: { prefix: "/budget", param: "month", shape: MONTH_PARAM },
  pricing: { prefix: "/price-structure", param: "v", shape: UUID_PARAM },
};

/** Whether a section's links are resolved at click time (see use-nav-link.ts). */
export function carriesParam(group: NavSectionKey): boolean {
  return CARRIED_PARAMS[group] !== undefined;
}

/**
 * The href a nav item should link to given where the user is. Budget items
 * carry the current `?month=` while the user is inside the Budget section, so
 * switching between Budget's pages never loses the month; Price
 * structure items carry `?v=` the same way. Everything else links plain.
 */
export function navItemHref(
  item: Pick<NavItem, "href" | "group">,
  pathname: string,
  search: { get(name: string): string | null } | null,
): string {
  const carried = CARRIED_PARAMS[item.group];
  if (!carried || !pathname.startsWith(carried.prefix)) return item.href;
  const value = search?.get(carried.param);
  if (!value || !carried.shape.test(value)) return item.href;
  return `${item.href}?${carried.param}=${value}`;
}
