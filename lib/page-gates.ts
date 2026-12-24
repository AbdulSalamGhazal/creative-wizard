import type { Permission } from "@/lib/permissions";

/**
 * WHO MAY OPEN WHAT — the gates of every permission-gated page and tab, in a
 * plain module that the pages, the sidebar and the ⌘K palette all read
 * (D18, 2026-10). The sidebar's permission lists used to be hand-copied and
 * had drifted from the pages: every editor holds `record.exclude` but had no
 * route to Configuration → Exclusions (now Ads settings → Exclusions; the page "Excluded by rule" sends them
 * to), while a user holding only `catalog.products` saw "Configuration" and
 * landed on a 404 — that tab had moved to the Library. Now a nav item's
 * permissions are DERIVED from its page's gates, so the two cannot disagree;
 * `components/layout/nav-gates.test.ts` pins it.
 *
 * A gate is `null` (every brand member), one permission, or a list meaning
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

// ── Library (/library) — open to every member; Products and Angles are
// gated, and open from small links under the title, not tabs (2.36, 2026-12).
export const LIBRARY_TABS = [
  { key: "creatives", label: "Creatives", perm: null },
  { key: "products", label: "Products", perm: "catalog.products" },
  { key: "angles", label: "Angles", perm: "catalog.angles" },
] as const satisfies readonly GatedTab[];

// ── Landing pages (/landing-pages) — the results are open to every member;
// the registry (add, edit, delete) moved here from the Library (2.33,
// 2026-12). It is also shown READ-ONLY to anyone who can upload ads — E023
// sends uploaders there, and a hidden registry was a dead end. ─────────────
export const LANDING_PAGES_TABS = [
  { key: "results", label: "Results", perm: null },
  { key: "pages", label: "All pages", perm: ["catalog.landing_pages", "upload.import"] },
] as const satisfies readonly GatedTab[];

// ── Configuration (/admin/catalog) — nothing but its tabs: with none, 404.
// The ads rules left for Ads settings (16.12, 2026-12); the brand-wide
// settings stay (the USD→SAR rate serves Budget and Pricing too). ──────────
export const CONFIGURATION_TABS = [
  { key: "brands", label: "Brands", perm: "config.brands" },
  { key: "notifications", label: "Notification routing", perm: "notify.manage" },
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

// ── Upload ads (/uploads) — the history is readable by every member; what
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

// ── Whole-page gates (`requirePermission` at the top of the page). ──────────
export const TEAM_GATE = "users.manage" as const satisfies Permission;
export const AUDIT_GATE = "audit.view" as const satisfies Permission;
/**
 * The Price Structure module's three grants (2026-11-06): view · edit ·
 * versions. ANY of them opens every page (edit and versions imply view); what
 * a member may change is decided per action in `lib/price-structure-access.ts`.
 */
export const PRICE_STRUCTURE_PERMS = [
  "price_structure.view",
  "price_structure.edit",
  "price_structure.versions",
] as const satisfies readonly Permission[];
export const PRICE_STRUCTURE_GATE: readonly Permission[] = PRICE_STRUCTURE_PERMS;

/** The module's routes, one sidebar entry each (Versions is reached from the picker). */
export const PRICE_STRUCTURE_ROUTES = [
  "/price-structure/overview",
  "/price-structure/plan",
  "/price-structure/cml",
  "/price-structure/products",
  "/price-structure/targets",
  "/price-structure/versions",
] as const;

/**
 * The sidebar gate of every gated nav route, DERIVED from the page's own
 * gates: a route shows for anyone who can open — or act on — at least one
 * part of it, and for nobody who would land on a 404. The upload pages count
 * only their GATED parts: their read-only history alone doesn't put them in
 * a viewer's sidebar (unchanged; see the W3 report).
 */
export const NAV_ROUTE_GATES = {
  "/uploads": gatePermissions([...UPLOAD_ADS_ACTIONS]),
  "/store/uploads": gatePermissions([
    ...UPLOAD_ORDERS_ACTIONS,
    ...UPLOAD_ORDERS_TABS.map((t) => t.perm),
  ]),
  "/admin/catalog": gatePermissions(CONFIGURATION_TABS.map((t) => t.perm)),
  "/ads-settings": gatePermissions(ADS_SETTINGS_TABS.map((t) => t.perm)),
  "/admin/users": [TEAM_GATE],
  "/admin/audit": [AUDIT_GATE],
  "/price-structure/overview": [...PRICE_STRUCTURE_PERMS],
  "/price-structure/plan": [...PRICE_STRUCTURE_PERMS],
  "/price-structure/cml": [...PRICE_STRUCTURE_PERMS],
  "/price-structure/products": [...PRICE_STRUCTURE_PERMS],
  "/price-structure/targets": [...PRICE_STRUCTURE_PERMS],
  "/price-structure/versions": [...PRICE_STRUCTURE_PERMS],
} as const satisfies Record<string, readonly Permission[]>;

/**
 * Routes whose PAGE refuses without the gate — `notFound()` or
 * `requirePermission` at the top (2026-10). NOT the same question as
 * `NAV_ROUTE_GATES`, which decides what the SIDEBAR offers: the upload pages
 * render their history for every member and only their gated parts put them
 * in a sidebar, so they are absent here. These are the only paths a
 * brand-wide surface such as /activity must hide — a comment on one of them
 * would lead a viewer to a page that refuses them.
 */
export const PAGE_REFUSAL_GATES = {
  // ANY tab opens Configuration; with none it is a 404.
  "/admin/catalog": CONFIGURATION_TABS.map((t) => t.perm),
  // ANY tab opens Ads settings; with none it refuses in the shell.
  "/ads-settings": ADS_SETTINGS_TABS.map((t) => t.perm),
  "/admin/users": [TEAM_GATE],
  "/admin/audit": [AUDIT_GATE],
  // Every Price Structure page refuses a member holding none of its three grants.
  "/price-structure/overview": [PRICE_STRUCTURE_GATE],
  "/price-structure/plan": [PRICE_STRUCTURE_GATE],
  "/price-structure/cml": [PRICE_STRUCTURE_GATE],
  "/price-structure/products": [PRICE_STRUCTURE_GATE],
  "/price-structure/targets": [PRICE_STRUCTURE_GATE],
  "/price-structure/versions": [PRICE_STRUCTURE_GATE],
} as const satisfies Record<string, readonly Gate[]>;

/** The routes in `PAGE_REFUSAL_GATES` that refuse a holder of `has`. */
export function refusedRoutes(has: (perm: Permission) => boolean): string[] {
  return Object.entries(PAGE_REFUSAL_GATES)
    .filter(([, gates]) => !gates.some((g) => passes(g, has)))
    .map(([path]) => path);
}

/**
 * A comment anchor whose page refuses the holder of `has` — its thread is
 * theirs neither to read nor to post to (2026-10-31): an old `view` on one of
 * the refusing pages, and a Price Structure version for anyone holding none
 * of the module's three grants (2026-11-07). /activity
 * already hid these; the thread endpoint and the post path did not, so any
 * brand member could read the Team page's thread with one GET.
 */
export function viewAnchorRefused(
  anchorType: string,
  anchorId: string,
  has: (perm: Permission) => boolean,
): boolean {
  if (anchorType === "ps_version") return !PRICE_STRUCTURE_PERMS.some(has);
  return anchorType === "view" && refusedRoutes(has).includes(anchorId);
}
