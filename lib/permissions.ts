import type { RoleTier } from "@/lib/enums";

/**
 * The permission catalog — the SINGLE SOURCE OF TRUTH for every grantable
 * capability in the app. Every UI (the Team page's grid, nav gating, button
 * gating) and every server check derives from this list; nothing re-lists
 * permission keys elsewhere (the project's "DERIVE, don't re-list" rule).
 *
 * Two kinds, grouped like the menu (2026-12-25, user decision: "some users
 * should not open the budget… it needs detailed access"):
 *  · `pages` — `open.*`: who may OPEN each page. Reading used to be free for
 *    every brand member; now each page has its own grant, and the three
 *    presets open what they always did (Pricing stays off below admin).
 *  · `perms` — what a member may CHANGE there.
 * A change grant never opens a page by itself; the Team grid ties the two
 * together (`needs`, see `withPermission`).
 *
 * To add a capability: add it under the right group here, then wire the
 * matching `requirePermission("<key>")` on the server action / route (a page:
 * `refusePage("<route>")` + its `PAGE_PERMS` entry in `lib/page-gates.ts`).
 * Adjust granularity only by splitting further — never merge.
 */
export const PERMISSION_GROUPS = [
  {
    key: "ads",
    label: "Advertisements",
    pages: [
      { key: "open.overview", label: "Overview" },
      { key: "open.library", label: "Library" },
      { key: "open.ads", label: "Ads" },
      { key: "open.campaigns", label: "Campaigns and ad sets" },
      { key: "open.canvas", label: "Canvas" },
      { key: "open.funnel", label: "Funnel" },
      { key: "open.landing_pages", label: "Landing pages" },
      { key: "open.compare", label: "Compare" },
      { key: "open.breakdown", label: "Breakdown" },
      { key: "open.fatigue", label: "Fatigue" },
    ],
    perms: [
      { key: "creative.create", label: "Add creatives" },
      { key: "creative.edit", label: "Edit creatives" },
      { key: "creative.delete", label: "Delete creatives and their records" },
      { key: "campaign.create", label: "Add campaigns and ad sets" },
      { key: "campaign.edit", label: "Edit campaigns and ad sets" },
      { key: "campaign.delete", label: "Delete campaigns and ad sets, and their records" },
      { key: "upload.import", label: "Upload ads" },
      { key: "upload.upsert", label: "Replace existing rows when uploading" },
      { key: "upload.rollback", label: "Undo an upload within 24 hours (ads and orders)" },
      { key: "upload.cleanup", label: "Delete ad records in bulk" },
      { key: "record.exclude", label: "Exclude records from totals" },
      { key: "catalog.products", label: "Manage products" },
      { key: "catalog.landing_pages", label: "Manage landing pages" },
      { key: "catalog.angles", label: "Manage angles" },
      { key: "config.rating", label: "Edit rate rules" },
      { key: "config.mappings", label: "Edit column names" },
    ],
  },
  {
    key: "budget",
    label: "Budget",
    pages: [
      { key: "open.budget_daily", label: "Daily" },
      { key: "open.budget_plan", label: "Plan" },
      { key: "open.budget_costs", label: "Extra costs" },
    ],
    perms: [{ key: "budget.manage", label: "Edit plans and extra costs" }],
  },
  {
    key: "store",
    label: "Store",
    pages: [
      { key: "open.orders", label: "Orders" },
      { key: "open.insights", label: "Insights" },
      { key: "open.attribution", label: "Attribution" },
      { key: "open.store_products", label: "Products" },
    ],
    perms: [
      { key: "store.upload", label: "Upload orders" },
      { key: "store.cleanup", label: "Delete orders in bulk" },
      { key: "config.store", label: "Edit products, costs, sources and order fields" },
    ],
  },
  {
    key: "pricing",
    label: "Pricing",
    // None is in the editor preset: Pricing is granted explicitly (user
    // decision, 2026-11-06). The one "Open Pricing" grant became one per page.
    pages: [
      { key: "open.price_results", label: "Results" },
      { key: "open.price_lab", label: "Lab" },
      { key: "open.price_plan", label: "Plan" },
    ],
    perms: [
      { key: "price_structure.edit", label: "Work in the Lab and Plan, save scenarios" },
      { key: "price_structure.versions", label: "Make live (change the live setup)" },
    ],
  },
  {
    key: "reports",
    label: "Reports",
    pages: [{ key: "open.reports", label: "Reports" }],
    perms: [
      { key: "reports.edit", label: "Create and change reports, save versions" },
      // Its own grant, in no preset: a public link is the one thing in the app
      // a person reads without signing in (user decision, 2026-12-30).
      { key: "reports.share", label: "Create public links" },
    ],
  },
  {
    key: "admin",
    label: "Admin",
    // Each of these opens its own page: there is nothing to read without it.
    pages: [],
    perms: [
      { key: "config.brands", label: "Manage brands and the active window" },
      { key: "users.manage", label: "Manage the team and its access" },
      { key: "audit.view", label: "View the audit log" },
      { key: "notify.manage", label: "Choose who is notified about what" },
    ],
  },
] as const;

type Group = (typeof PERMISSION_GROUPS)[number];

/** A page's own grant ("open.budget_plan"). */
export type PagePermission = Group["pages"][number]["key"];
/** Every permission key in the catalog, as a string-literal union. */
export type Permission = PagePermission | Group["perms"][number]["key"];

/** Flat list of every permission key (derived — order follows the catalog). */
export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap(
  (g): Permission[] => [...g.pages.map((p) => p.key), ...g.perms.map((p) => p.key)],
);

const ALL_PERMISSIONS_SET: ReadonlySet<string> = new Set(ALL_PERMISSIONS);

/** Type guard: is `value` a permission key in the catalog? */
export function isPermission(value: string): value is Permission {
  return ALL_PERMISSIONS_SET.has(value);
}

const LABELS: ReadonlyMap<string, string> = new Map(
  PERMISSION_GROUPS.flatMap((g) => [
    // A page's own label repeats across modules ("Plan"), so it names its
    // module wherever it stands alone.
    ...g.pages.map((p) => [p.key, `Open ${g.label} · ${p.label}`] as const),
    ...g.perms.map((p) => [p.key, p.label] as const),
  ]),
);

/** A permission's words where it stands alone — a refusal, an audit line. */
export function permissionLabel(perm: string): string {
  return LABELS.get(perm) ?? perm;
}

/**
 * The pages a change grant is used ON — any one is enough. Absent = it is used
 * on a page of its own (uploads, settings, Admin) or in several places.
 */
const NEEDS: Partial<Record<Permission, readonly PagePermission[]>> = {
  "creative.create": ["open.library"],
  "creative.edit": ["open.library"],
  "creative.delete": ["open.library"],
  "catalog.products": ["open.library"],
  "catalog.angles": ["open.library"],
  "campaign.create": ["open.campaigns"],
  "campaign.edit": ["open.campaigns"],
  "campaign.delete": ["open.campaigns"],
  "catalog.landing_pages": ["open.landing_pages"],
  "budget.manage": ["open.budget_plan", "open.budget_costs"],
  "price_structure.edit": ["open.price_lab", "open.price_plan"],
  "price_structure.versions": ["open.price_lab"],
  "reports.edit": ["open.reports"],
  "reports.share": ["open.reports"],
};

/**
 * `checked` with `perms` switched on or off, kept coherent: a change grant
 * brings the first page it is used on, and closing a page drops the changes
 * that then have nowhere to happen. What `reach` refuses stays as it was.
 */
export function withPermissions(
  checked: ReadonlySet<string>,
  perms: readonly Permission[],
  on: boolean,
  reach: (perm: Permission) => boolean = () => true,
): Set<string> {
  const next = new Set(checked);
  for (const perm of perms) {
    if (!reach(perm)) continue;
    if (on) next.add(perm);
    else next.delete(perm);
  }
  for (const [key, pages] of Object.entries(NEEDS) as Array<[Permission, readonly PagePermission[]]>) {
    if (!next.has(key) || pages.some((p) => next.has(p))) continue;
    const page = pages[0]!;
    if (on && perms.includes(key) && reach(page)) next.add(page);
    else if (!on && pages.some((p) => perms.includes(p)) && reach(key)) next.delete(key);
  }
  return next;
}

/** The coarse role tier stored on `users.role` — derived from `roleEnum`. */
export type { RoleTier };

/**
 * The pages every member opens unless someone decides otherwise: all but
 * Pricing's, which was always granted by hand.
 */
export const MEMBER_PAGES: readonly PagePermission[] = PERMISSION_GROUPS.flatMap(
  (g): PagePermission[] => (g.key === "pricing" ? [] : g.pages.map((p) => p.key)),
);

/**
 * The `editor` preset mirrors today's `requireEditor` capabilities EXACTLY, so
 * existing editors are unaffected on deploy (they have NULL `permissions`, which
 * falls back to this set): all creative + campaign mutations, data import /
 * upsert / cleanup, and record exclusion. It deliberately does NOT include
 * rollback, catalog/config, user management, or audit — all admin-only today.
 */
export const EDITOR_PRESET: readonly Permission[] = [
  ...MEMBER_PAGES,
  "creative.create",
  "creative.edit",
  "creative.delete",
  "campaign.create",
  "campaign.edit",
  "campaign.delete",
  "upload.import",
  "upload.upsert",
  "upload.cleanup",
  "record.exclude",
  "store.upload",
  "store.cleanup",
  "config.store",
  "budget.manage",
  "reports.edit",
];

/** The `viewer` preset — every page but Pricing, and nothing to change. */
export const VIEWER_PRESET: readonly Permission[] = MEMBER_PAGES;

/**
 * The permissions a role tier implies when a user has NO explicit set
 * (`users.permissions IS NULL`). Admins get everything (they also bypass checks
 * in `can()`); editors get the editor preset; viewers open pages and change nothing.
 */
export function presetPermissions(role: RoleTier): readonly Permission[] {
  if (role === "admin") return ALL_PERMISSIONS;
  if (role === "editor") return EDITOR_PRESET;
  return VIEWER_PRESET;
}

/**
 * Resolve a user's effective permission set from their stored tier + optional
 * explicit override. NULL/absent `permissions` → the role preset; a non-null
 * array → that exact explicit set. Admins are handled by the caller (`can()`
 * bypasses), but this returns ALL_PERMISSIONS for them too for UI display.
 */
export function resolvePermissions(
  role: RoleTier,
  permissions: readonly string[] | null | undefined,
): Set<Permission> {
  if (role === "admin") return new Set(ALL_PERMISSIONS);
  if (permissions == null) return new Set(presetPermissions(role));
  return new Set(permissions.filter(isPermission));
}
