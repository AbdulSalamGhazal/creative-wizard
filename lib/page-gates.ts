import type { PagePermission, Permission } from "@/lib/permissions";

/**
 * WHO MAY OPEN WHAT — the gates of every permission-gated page and tab, in a
 * plain module that the pages, the sidebar and the ⌘K palette all read
 * (D18, 2026-10). The sidebar's permission lists used to be hand-copied and
 * had drifted from the pages: every editor holds `record.exclude` but had no
 * route to the exclusion rules they manage, while a user holding only
 * `catalog.products` saw "Configuration" and landed on a 404. Now a nav item's
 * permissions are DERIVED from its page's gates, so the two cannot disagree;
 * `components/layout/nav-gates.test.ts` pins it.
 *
 * A gate is `null` (whoever opens the page), one permission, or a list meaning
 * ANY of them. Admins pass every gate (`can()` bypasses below admin).
 */
export type Gate = Permission | readonly Permission[] | null;

export interface GatedTab {
  key: string;
  label: string;
  perm: Gate;
}

/** Does a holder of `has` pass `gate`? */
export function passes(gate: Gate, has: (perm: Permission) => boolean): boolean {
  if (gate === null) return true;
  return typeof gate === "string" ? has(gate) : gate.some((p) => has(p));
}

/** Every permission that opens at least one of `gates` (deduped, in order). */
export function gatePermissions(gates: readonly Gate[]): Permission[] {
  const out: Permission[] = [];
  for (const g of gates) {
    if (g === null) continue;
    for (const p of typeof g === "string" ? [g] : g) if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * WHO OPENS EACH PAGE (2026-12-25, user decision: detailed access). Every
 * module page has its own grant, in MENU order — `firstOpenPage` walks it.
 * The page itself refuses through `refusePage(<this route>)`; the sidebar,
 * the palette, comments, notifications and the MCP read the same table.
 */
export const PAGE_PERMS = {
  "/overview": "open.overview",
  "/library": "open.library",
  "/summary": "open.ads",
  "/campaigns": "open.campaigns",
  "/canvas": "open.canvas",
  "/funnel": "open.funnel",
  "/landing-pages": "open.landing_pages",
  "/compare": "open.compare",
  "/trends/breakdown": "open.breakdown",
  "/trends/fatigue": "open.fatigue",
  "/budget": "open.budget_daily",
  "/budget/plan": "open.budget_plan",
  "/budget/costs": "open.budget_costs",
  "/store/orders": "open.orders",
  "/store/insights": "open.insights",
  "/store/attribution": "open.attribution",
  "/store/products": "open.store_products",
  "/price-structure/results": "open.price_results",
  "/price-structure/lab": "open.price_lab",
  "/price-structure/plan": "open.price_plan",
  "/reports": "open.reports",
} as const satisfies Record<string, PagePermission>;
export type PageRoute = keyof typeof PAGE_PERMS;

/**
 * Home ("/", 2026-12-25) has no grant of its own: it shows other pages'
 * numbers, each to whoever may open that page, and opens to whoever sees at
 * least one (`homeAccess` in lib/home.ts decides the parts).
 */
export const HOME_GATE = [
  PAGE_PERMS["/overview"],
  PAGE_PERMS["/summary"],
  PAGE_PERMS["/budget"],
  PAGE_PERMS["/store/orders"],
  PAGE_PERMS["/store/insights"],
  PAGE_PERMS["/price-structure/results"],
] as const satisfies readonly Permission[];

// ── Library (/library) — Products and Angles are
// gated further, and open from small links under the title, not tabs (2.36, 2026-12).
export const LIBRARY_TABS = [
  { key: "creatives", label: "Creatives", perm: null },
  { key: "products", label: "Products", perm: "catalog.products" },
  { key: "angles", label: "Angles", perm: "catalog.angles" },
] as const satisfies readonly GatedTab[];

// ── Landing pages (/landing-pages) — the results open with the page;
// the registry (add, edit, delete) moved here from the Library (2.33,
// 2026-12). It is also shown READ-ONLY to anyone who can upload ads — E023
// sends uploaders there, and a hidden registry was a dead end. ─────────────
export const LANDING_PAGES_TABS = [
  { key: "results", label: "Results", perm: null },
  { key: "pages", label: "All pages", perm: ["catalog.landing_pages", "upload.import"] },
] as const satisfies readonly GatedTab[];

// ── Ads settings (/ads-settings) — the rules that decide how ads are judged
// and read, in ONE place (16.12, 2026-12): nothing but its tabs, with none a
// refusal. Each tab keeps the permission it had where it lived before. ──────
export const ADS_SETTINGS_TABS = [
  { key: "rating", label: "Rate rules", perm: "config.rating" },
  { key: "window", label: "Active window", perm: "config.brands" },
  { key: "exclusions", label: "Exclusions", perm: "record.exclude" },
  { key: "columns", label: "Column names", perm: "config.mappings" },
] as const satisfies readonly GatedTab[];

// ── Upload ads (/uploads) — the history opens to whoever opens Ads; what
// the page OFFERS beyond it is gated: three actions. (Its column-names tab
// moved to Ads settings, 15.29.) ────────────────────────────────────────────
export const UPLOAD_ADS_ACTIONS = [
  "upload.import",
  "upload.rollback",
  "upload.cleanup",
] as const satisfies readonly Permission[];

// ── Uploads and fields (/store/uploads) — the same shape. ────────────────────────
export const UPLOAD_ORDERS_TABS = [
  { key: "history", label: "History", perm: null },
  { key: "fields", label: "Order fields", perm: "config.store" },
] as const satisfies readonly GatedTab[];
export const UPLOAD_ORDERS_ACTIONS = [
  "store.upload",
  "upload.rollback",
  "store.cleanup",
] as const satisfies readonly Permission[];

// ── Whole-page gates (the page refuses in the shell without them). ──────────
/** Admin → Brands (2026-12-25): the brand-wide settings, out of the old Configuration. */
export const BRANDS_GATE = "config.brands" as const satisfies Permission;
/** "Who is told", a second view of Notifications — the page itself is everyone's. */
export const ROUTING_GATE = "notify.manage" as const satisfies Permission;
export const TEAM_GATE = "users.manage" as const satisfies Permission;
export const AUDIT_GATE = "audit.view" as const satisfies Permission;
/** The Pricing module's routes, one sidebar entry each. */
export const PRICE_STRUCTURE_ROUTES = [
  "/price-structure/results",
  "/price-structure/lab",
  "/price-structure/plan",
] as const satisfies readonly PageRoute[];
/** Any of these opens the module's shell; each page then checks its own. */
export const PRICE_STRUCTURE_PAGES = PRICE_STRUCTURE_ROUTES.map((r) => PAGE_PERMS[r]);

/**
 * The upload pages have no grant of their own: they open to whoever opens the
 * page they feed, and to whoever may do something on them.
 */
export const UPLOADS_GATE: Gate = [PAGE_PERMS["/summary"], ...UPLOAD_ADS_ACTIONS];
export const STORE_UPLOADS_GATE: Gate = [
  PAGE_PERMS["/store/orders"],
  ...UPLOAD_ORDERS_ACTIONS,
  "config.store",
];

/**
 * The sidebar gate of every gated nav route, DERIVED from the page's own
 * gates: a route shows for anyone who can open — or act on — at least one
 * part of it, and for nobody who would land on a refusal. The upload pages
 * count only their GATED parts: their read-only history alone doesn't offer
 * them (they are buttons on Ads and Orders, not sidebar entries).
 */
const PAGE_GATES = Object.fromEntries(
  Object.entries(PAGE_PERMS).map(([route, perm]) => [route, [perm]]),
) as unknown as { [R in PageRoute]: readonly [(typeof PAGE_PERMS)[R]] };

export const NAV_ROUTE_GATES = {
  "/": HOME_GATE,
  ...PAGE_GATES,
  "/uploads": gatePermissions([...UPLOAD_ADS_ACTIONS]),
  "/store/uploads": gatePermissions([
    ...UPLOAD_ORDERS_ACTIONS,
    ...UPLOAD_ORDERS_TABS.map((t) => t.perm),
  ]),
  "/ads-settings": gatePermissions(ADS_SETTINGS_TABS.map((t) => t.perm)),
  "/admin/brands": [BRANDS_GATE],
  "/admin/users": [TEAM_GATE],
  "/admin/audit": [AUDIT_GATE],
} as const satisfies Record<string, readonly Permission[]>;

/**
 * Routes whose PAGE refuses without the gate. NOT the same question as
 * `NAV_ROUTE_GATES`, which decides what the SIDEBAR offers (the two differ on
 * the upload pages). A brand-wide surface such as /activity hides what sits
 * on one of these — a comment there would lead a viewer to a refusal.
 */
export const PAGE_REFUSAL_GATES = {
  "/": HOME_GATE,
  ...PAGE_GATES,
  // An old comment on the ad sets list: the same page's other level.
  "/ad-sets": [PAGE_PERMS["/campaigns"]],
  "/uploads": [UPLOADS_GATE],
  "/store/uploads": [STORE_UPLOADS_GATE],
  // ANY tab opens Ads settings; with none it refuses in the shell.
  "/ads-settings": ADS_SETTINGS_TABS.map((t) => t.perm),
  "/admin/brands": [BRANDS_GATE],
  "/admin/users": [TEAM_GATE],
  "/admin/audit": [AUDIT_GATE],
} as const satisfies Record<string, readonly Gate[]>;

/** The routes in `PAGE_REFUSAL_GATES` that refuse a holder of `has`. */
export function refusedRoutes(has: (perm: Permission) => boolean): string[] {
  return Object.entries(PAGE_REFUSAL_GATES)
    .filter(([, gates]) => !gates.some((g) => passes(g, has)))
    .map(([path]) => path);
}

/**
 * The routes whose OLD page comments refuse a holder of `has`. "/" was the
 * Overview when those were written (Home took the address 2026-12-25).
 */
export function refusedViewAnchors(has: (perm: Permission) => boolean): string[] {
  const refused = refusedRoutes(has).filter((r) => r !== "/");
  return refused.includes("/overview") ? ["/", ...refused] : refused;
}

/** The gate of the page (and tab) at `path`, by its longest gated prefix. */
export function pathGate(path: string): Gate {
  const clean = path.split(/[?#]/)[0]!;
  const route = Object.keys(PAGE_REFUSAL_GATES)
    .filter((r) => clean === r || (r !== "/" && clean.startsWith(`${r}/`)))
    .sort((a, b) => b.length - a.length)[0] as keyof typeof PAGE_REFUSAL_GATES | undefined;
  return route ? gatePermissions(PAGE_REFUSAL_GATES[route]) : null;
}

/** Does the page at `path` refuse the holder of `has`? The Pricing module's
 *  bare address opens with any of its three pages. */
export function pageRefused(path: string, has: (perm: Permission) => boolean): boolean {
  const gate = path === "/price-structure" ? PRICE_STRUCTURE_PAGES : pathGate(path);
  return !passes(gate, has);
}

/**
 * The first page the holder of `has` can open, in menu order — where "/" and a
 * refusal send someone Home is closed to. Notifications is everyone's.
 */
export function firstOpenPage(has: (perm: Permission) => boolean): string {
  const refused = new Set(refusedRoutes(has));
  return (
    ["/", ...Object.keys(PAGE_PERMS), "/ads-settings", "/admin/brands", "/admin/users", "/admin/audit"].find(
      (r) => !refused.has(r),
    ) ?? "/notifications"
  );
}

/** The page a live comment anchor belongs to — any of several opens it. */
export const ANCHOR_GATES = {
  creative: [PAGE_PERMS["/library"]],
  campaign: [PAGE_PERMS["/campaigns"]],
  parent_campaign: [PAGE_PERMS["/campaigns"]],
  landing_page: [PAGE_PERMS["/landing-pages"]],
  budget_month: [PAGE_PERMS["/budget"], PAGE_PERMS["/budget/plan"]],
  ps_version: PRICE_STRUCTURE_PAGES,
  report: [PAGE_PERMS["/reports"]],
} as const satisfies Record<string, readonly Permission[]>;

/** The live anchor types whose page refuses the holder of `has`. */
export function refusedAnchorTypes(
  has: (perm: Permission) => boolean,
): Array<keyof typeof ANCHOR_GATES> {
  return (Object.keys(ANCHOR_GATES) as Array<keyof typeof ANCHOR_GATES>).filter(
    (t) => !passes(ANCHOR_GATES[t], has),
  );
}

/**
 * A comment anchor whose page refuses the holder of `has` — its thread is
 * theirs neither to read, to post to, nor to be notified about (2026-10-31;
 * every entity since each page has its own grant, 2026-12-25). An old `view`
 * comment follows its page's gate.
 */
export function viewAnchorRefused(
  anchorType: string,
  anchorId: string,
  has: (perm: Permission) => boolean,
): boolean {
  if (anchorType === "view") return refusedViewAnchors(has).includes(anchorId);
  return anchorType in ANCHOR_GATES && refusedAnchorTypes(has).includes(anchorType as keyof typeof ANCHOR_GATES);
}
