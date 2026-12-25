import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { NAV_ITEMS, visibleNavItems, type NavItem } from "@/components/layout/nav-items";
import {
  ALL_PERMISSIONS,
  EDITOR_PRESET,
  VIEWER_PRESET,
  type Permission,
} from "@/lib/permissions";
import {
  ADS_SETTINGS_TABS,
  AUDIT_GATE,
  BRANDS_GATE,
  LANDING_PAGES_TABS,
  NAV_ROUTE_GATES,
  PAGE_PERMS,
  PRICE_STRUCTURE_ROUTES,
  TEAM_GATE,
  UPLOAD_ORDERS_ACTIONS,
  UPLOAD_ORDERS_TABS,
  passes,
} from "@/lib/page-gates";

/**
 * D18 (2026-10): the sidebar is DERIVED from the page and tab gates, and this
 * compares the two. Before, the nav's lists were hand-copied: editors (who
 * all hold `record.exclude`) had no route to Configuration → Exclusions, and
 * a `catalog.products`-only user saw "Configuration" and landed on a 404.
 */

const ROOT = process.cwd();
const src = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
/** Every page the menu can offer: an item, or a hub's children. */
const NAV_PAGES: ReadonlyArray<Pick<NavItem, "href" | "perms">> = NAV_ITEMS.flatMap(
  (i): ReadonlyArray<Pick<NavItem, "href" | "perms">> => i.children ?? [i],
);
const navFor = (perms: readonly string[]) =>
  new Set(visibleNavItems(perms).flatMap((i) => (i.children ?? [i]).map((c) => c.href)));

/** What a holder of `perms` can open or act on, per gated route — read from
 *  the gates the PAGES themselves filter with. */
function pageAccess(perms: readonly string[]): Record<string, boolean> {
  const set = new Set(perms);
  const has = (p: Permission) => set.has(p);
  return {
    "/admin/brands": has(BRANDS_GATE),
    "/ads-settings": ADS_SETTINGS_TABS.some((t) => passes(t.perm, has)),
    "/admin/users": has(TEAM_GATE),
    "/admin/audit": has(AUDIT_GATE),
    // Every module page: its own grant.
    ...Object.fromEntries(Object.entries(PAGE_PERMS).map(([route, perm]) => [route, has(perm)])),
  };
}

describe("every gated nav item reads its page's gates", () => {
  it("a gated item's perms ARE its route's derived gate", () => {
    for (const item of NAV_PAGES) {
      const gate = NAV_ROUTE_GATES[item.href as keyof typeof NAV_ROUTE_GATES];
      expect(gate, `${item.href} has perms but no NAV_ROUTE_GATES entry`).toBeDefined();
      expect([...item.perms!].sort()).toEqual([...gate].sort());
    }
  });

  it("the nav source never hand-lists a permission", () => {
    expect(src("components/layout/nav-items.ts")).not.toMatch(/perms:\s*\[\s*"/);
  });

  it("each page filters with the same table the nav derives from", () => {
    expect(src("app/[brand]/(dashboard)/admin/brands/page.tsx")).toContain("can(user, BRANDS_GATE)");
    expect(src("app/[brand]/(dashboard)/notifications/page.tsx")).toContain("can(user, ROUTING_GATE)");
    expect(src("app/[brand]/(dashboard)/library/page.tsx")).toContain("LIBRARY_TABS");
    expect(src("app/[brand]/(dashboard)/ads-settings/page.tsx")).toContain("ADS_SETTINGS_TABS");
    expect(src("app/[brand]/(dashboard)/landing-pages/page.tsx")).toContain("LANDING_PAGES_TABS");
    expect(src("app/[brand]/(dashboard)/store/uploads/page.tsx")).toContain("UPLOAD_ORDERS_TABS");
    expect(src("app/[brand]/(dashboard)/admin/users/page.tsx")).toContain("requirePermission(TEAM_GATE)");
    expect(src("app/[brand]/(dashboard)/admin/audit/page.tsx")).toContain("requirePermission(AUDIT_GATE)");
    // The module's layout needs any of its pages; each page checks its own.
    expect(src("app/[brand]/(dashboard)/price-structure/layout.tsx")).toContain("requirePriceStructureAccess()");
    expect(PRICE_STRUCTURE_ROUTES).toHaveLength(3);
  });

  it("every permission an upload page checks is in its nav gate", () => {
    const checked = (rel: string) =>
      [...src(rel).matchAll(/\bcan\([^,]+,\s*"([a-z_.]+)"\)/g)].map((m) => m[1]!);
    for (const p of checked("app/[brand]/(dashboard)/uploads/page.tsx"))
      expect(NAV_ROUTE_GATES["/uploads"] as readonly string[]).toContain(p);
    for (const p of checked("app/[brand]/(dashboard)/store/uploads/page.tsx"))
      expect(NAV_ROUTE_GATES["/store/uploads"] as readonly string[]).toContain(p);
  });
});

describe("Uploads and fields left the sidebar for a button on Orders (1.14)", () => {
  it("is in no nav section, and the button and the palette read the page's own gate", () => {
    expect(NAV_ITEMS.some((i) => i.href.startsWith("/store/uploads"))).toBe(false);
    expect(src("app/[brand]/(dashboard)/store/orders/page.tsx")).toContain('NAV_ROUTE_GATES["/store/uploads"]');
    expect(src("components/layout/command-palette-dialog.tsx")).toContain('NAV_ROUTE_GATES["/store/uploads"]');
  });
  it("whoever has something to do there passes the gate", () => {
    const gate = new Set<string>(NAV_ROUTE_GATES["/store/uploads"]);
    for (const p of UPLOAD_ORDERS_ACTIONS) expect(gate.has(p)).toBe(true);
    for (const t of UPLOAD_ORDERS_TABS) if (t.perm) expect(gate.has(t.perm)).toBe(true);
  });
});

describe("Upload ads left the sidebar for a button on Ads (15.1)", () => {
  it("is in no nav section, and the button reads the page's own gate", () => {
    expect(NAV_ITEMS.some((i) => i.href === "/uploads")).toBe(false);
    expect(src("app/[brand]/(dashboard)/summary/page.tsx")).toContain('NAV_ROUTE_GATES["/uploads"]');
  });
  it("the Landing pages registry tab keeps the Library tab's gate", () => {
    expect(LANDING_PAGES_TABS.find((t) => t.key === "pages")!.perm).toEqual([
      "catalog.landing_pages",
      "upload.import",
    ]);
  });
});

describe("the sidebar shows a gated page exactly to whoever can use it", () => {
  const people: Array<[string, readonly string[]]> = [
    ["viewer", VIEWER_PRESET],
    ["editor", EDITOR_PRESET],
    ["admin", ALL_PERMISSIONS],
    ...ALL_PERMISSIONS.map((p): [string, readonly string[]] => [`only ${p}`, [p]]),
  ];
  for (const [who, perms] of people) {
    it(who, () => {
      const nav = navFor(perms);
      for (const [route, canUse] of Object.entries(pageAccess(perms))) {
        expect(nav.has(route), `${who}: ${route}`).toBe(canUse);
      }
    });
  }
});

describe("the five people the brief names", () => {
  it("only record.exclude: Ads settings (its Exclusions tab), nothing else gated", () => {
    const nav = navFor(["record.exclude"]);
    expect(nav.has("/ads-settings")).toBe(true);
    expect(nav.has("/admin/brands")).toBe(false);
    expect(nav.has("/admin/users")).toBe(false);
  });
  it("only catalog.products: no Admin page (its page lives in the Library)", () => {
    const nav = navFor(["catalog.products"]);
    expect(nav.has("/admin/brands")).toBe(false);
    expect(nav.has("/library")).toBe(false);
  });
  it("editor: Ads settings (Exclusions); Brands is not theirs", () => {
    const nav = navFor(EDITOR_PRESET);
    expect(nav.has("/ads-settings")).toBe(true);
    expect(nav.has("/admin/brands")).toBe(false);
  });
  it("viewer: every page but Pricing's, no settings and no Admin", () => {
    const nav = navFor(VIEWER_PRESET);
    for (const [route, perm] of Object.entries(PAGE_PERMS)) {
      expect(nav.has(route), route).toBe(!perm.startsWith("open.price_"));
    }
    for (const route of ["/ads-settings", "/admin/brands", "/admin/users", "/admin/audit"]) {
      expect(nav.has(route)).toBe(false);
    }
  });
  it("admin: everything", () => {
    expect(navFor(ALL_PERMISSIONS).size).toBe(NAV_PAGES.length);
  });
});

describe("every page checks who may open it, before it reads anything (2026-12-25)", () => {
  const DIR = "app/[brand]/(dashboard)";
  const pages = (readdirSync(path.join(ROOT, DIR), { recursive: true }) as string[])
    .filter((f) => f.endsWith("page.tsx"))
    .map((f) => ({ file: f, body: src(`${DIR}/${f}`) }));
  // Everyone's own pages, and the ones whose tabs or grant decide (above).
  const OTHER = [
    "account/api/page.tsx",
    "activity/page.tsx",
    "notifications/page.tsx",
    "ads-settings/page.tsx",
    "admin/brands/page.tsx",
    "admin/users/page.tsx",
    "admin/audit/page.tsx",
    "uploads/new/page.tsx",
    "store/uploads/new/page.tsx",
    "page.tsx", // the brand's front door: sends you to the first page you can open
  ];
  const renders = pages.filter((p) => /return \(\s*<|return <[A-Z]/.test(p.body.slice(p.body.search(/export default/))));
  it("finds the pages", () => expect(renders.length).toBeGreaterThan(30));
  for (const { file, body } of renders.filter((p) => !OTHER.includes(p.file))) {
    it(file, () => {
      const fn = body.slice(body.search(/export default async function/));
      const first = fn.search(/\bawait\b/);
      expect(fn.slice(first)).toMatch(/^await refusePage\(\s*"/);
      const route = /refusePage\(\s*"([^"]+)"/.exec(fn)![1]!;
      expect(Object.keys(PAGE_PERMS)).toContain(route);
      // A page under a module's address uses that page's grant, not a neighbour's.
      const at = `/${file.replace(/\/?page\.tsx$/, "")}`;
      if (!/^\/(ad-sets|uploads|store\/uploads)/.test(at)) expect(at.startsWith(route), `${at} vs ${route}`).toBe(true);
    });
  }
});
