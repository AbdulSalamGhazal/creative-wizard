import {
  Activity,
  AtSign,
  Boxes,
  Bell,
  CalendarDays,
  Clock,
  CreditCard,
  Flag,
  Gauge,
  Gift,
  Globe,
  HandCoins,
  Layers,
  LayoutDashboard,
  Link2,
  MapPin,
  Package,
  Reply,
  Share2,
  Shapes,
  Tag,
  Target,
  Ticket,
  TriangleAlert,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType } from "react";
import type { FilterDef } from "@/components/filters/filter-model";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import type { CommentAnchorType } from "@/lib/comments";

/**
 * The filter dialog's leading icons, keyed by the URL PARAM — one map, so the
 * same filter wears the same icon on every page that has it. That is the whole
 * point: a page declares a def, not a look, and "stage" must not be Layers on
 * Ads and something else on Library.
 *
 * Keys that mean the same thing share an entry (`status` on Ads is `statuses`
 * elsewhere). A key with NO entry renders no icon at all — the rows still
 * align, but nothing invents a glyph for a filter nobody chose one for.
 */
export const FILTER_KEY_ICONS: Readonly<Record<string, LucideIcon>> = {
  // The audit log: who did it.
  actor: UserRound,
  // The tier-1 control on most pages; a tier-2 def on Store Insights, where
  // it is the mapped platform LENS — the same question, so the same icon.
  platforms: Share2,
  status: Activity,
  statuses: Activity,
  productIds: Package,
  types: Shapes,
  angles: Tag,
  // Flag matches the priority PILL's own mark, so the row and the chip agree.
  priorities: Flag,
  stages: Layers,
  objectives: Target,
  rate: Gauge,
  channels: Globe,
  // Store → Orders: the order's raw UTM source (2026-12-07) — the link it
  // arrived by, where `platforms` is the platform that link maps to.
  utmSources: Link2,
  // The Audit log's one filter: what kind of thing an event touched.
  category: Boxes,
  // Store → Orders (2026-11-27). A product is a product on every page, so
  // `skus` wears `productIds`' Package.
  payments: CreditCard,
  paymentTypes: HandCoins,
  skus: Package,
  coupons: Ticket,
  offers: Gift,
  countries: MapPin,
  // Campaigns → budget setup (2026-12).
  budget: Wallet,
  // Budget → Extra costs (2026-12-24).
  coststatus: Activity,
  costplatforms: Share2,
  costfunding: HandCoins,
  costmonth: CalendarDays,
};

/** A def's icon: its own if it declared one, else the one its KEY implies. */
export function filterIcon(def: FilterDef): LucideIcon | null {
  return def.icon ?? FILTER_KEY_ICONS[def.key] ?? null;
}

/** True when ANY of these defs shows an icon — the row's slot is reserved
 *  for all of them or none, so labels line up either way. */
export function anyFilterIcon(defs: readonly FilterDef[]): boolean {
  return defs.some((d) => filterIcon(d) !== null);
}

/**
 * NOTIFICATION CATEGORY glyphs, in the SAME map file as the filter icons
 * (2026-10) — one place where the app decides what a concept looks like. The
 * two keyspaces don't overlap today (filters are URL params, these are
 * categories), and keeping them together is what stops a third icon map from
 * appearing the next time something needs a glyph.
 */
export const CATEGORY_ICONS: Readonly<Record<string, LucideIcon>> = {
  system: Bell,
  mention: AtSign,
  reply: Reply,
  alert: TriangleAlert,
  reminder: Clock,
};

/** A category's glyph, or the system bell for a category nobody mapped. */
export function categoryIcon(category: string): LucideIcon {
  return CATEGORY_ICONS[category] ?? Bell;
}

type NavIcon = ComponentType<{ className?: string }>;

/** The glyph the sidebar gives a route (its own, or a child's parent), or the Overview's. */
function navIcon(path: string): NavIcon {
  const item = NAV_ITEMS.find(
    (i) => i.href === path || i.children?.some((c) => c.href === path),
  );
  return item?.icon ?? LayoutDashboard;
}

/**
 * COMMENT ANCHOR glyphs (2026-10, the Activity feed): what a creative, a
 * campaign, a budget month or a page looks like when a comment names it —
 * the NAV's own icons, derived, so a thing wears one glyph everywhere. A
 * `view` takes its own page's glyph (`anchorIcon`); a path the nav no longer
 * offers falls back to the dashboard's.
 */
export const ANCHOR_ICONS: Readonly<Record<CommentAnchorType, NavIcon>> = {
  creative: navIcon("/library"),
  // `campaign` is the AD SET, `parent_campaign` the CAMPAIGN (lib/campaign.ts).
  campaign: navIcon("/ad-sets"),
  parent_campaign: navIcon("/campaigns"),
  budget_month: navIcon("/budget"),
  ps_version: navIcon("/price-structure/lab"),
  // Landing pages have their own page (its All pages tab holds the registry).
  landing_page: navIcon("/library"),
  report: navIcon("/reports"),
  view: LayoutDashboard,
};

export function anchorIcon(type: CommentAnchorType, anchorId: string): NavIcon {
  return type === "view" ? navIcon(anchorId) : ANCHOR_ICONS[type];
}
