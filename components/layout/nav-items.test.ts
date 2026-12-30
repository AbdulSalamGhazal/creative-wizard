import { describe, expect, it } from "vitest";
import {
  NAV_ITEMS,
  isActive,
  NAV_SECTIONS,
  navSections,
  sectionForPath,
  visibleNavItems,
} from "@/components/layout/nav-items";
import { ALL_PERMISSIONS, EDITOR_PRESET, VIEWER_PRESET } from "@/lib/permissions";

const labels = (perms: Iterable<string>) =>
  visibleNavItems(perms).map((i) => i.label);

describe("visibleNavItems", () => {
  it("a viewer sees the pages, and nothing of Admin or settings", () => {
    const seen = labels(VIEWER_PRESET);
    expect(seen).toContain("Overview");
    expect(seen).toContain("Library");
    expect(seen).toContain("Campaigns");
    // Everything gated is hidden.
    expect(seen).not.toContain("Upload ads");
    expect(seen).not.toContain("Brands");
    expect(seen).not.toContain("Team");
    expect(seen).not.toContain("Audit log");
  });

  it("the editor preset unlocks Ads settings (Exclusions), not Brands, Team or Audit", () => {
    const seen = labels(EDITOR_PRESET);
    // Upload ads is a button on Ads now (15.1), in no sidebar.
    expect(seen).not.toContain("Upload ads");
    // D18: editors hold record.exclude, so Ads settings → Exclusions is
    // theirs — the page "Excluded by rule" sends them to (16.12, 2026-12).
    expect(seen).toContain("Ads settings");
    expect(seen).not.toContain("Brands");
    expect(seen).not.toContain("Team"); // users.manage not in preset
    expect(seen).not.toContain("Audit log");
  });

  it("a user with every permission (admin) sees all items", () => {
    expect(labels(ALL_PERMISSIONS)).toEqual(NAV_ITEMS.map((i) => i.label));
  });

  it("a single grant reveals exactly the items it unlocks", () => {
    expect(labels(["users.manage"])).toContain("Team");
    expect(labels(["users.manage"])).not.toContain("Audit log");
    expect(labels(["audit.view"])).toContain("Audit log");
    expect(labels(["audit.view"])).not.toContain("Team");
  });

  it("a hub shows what is left in it, and leads to the first of them", () => {
    const hub = visibleNavItems(["open.fatigue"]);
    expect(hub.map((i) => i.label)).toEqual(["Analyzers"]);
    expect(hub[0]!.href).toBe("/trends/fatigue");
    expect(hub[0]!.children!.map((c) => c.label)).toEqual(["Fatigue"]);
    expect(labels([])).toEqual([]);
  });

  it("every gated item's perms are real catalog keys (derive integrity)", () => {
    const all = new Set<string>(ALL_PERMISSIONS);
    for (const item of NAV_ITEMS) {
      for (const p of [...(item.perms ?? []), ...(item.children ?? []).flatMap((c) => c.perms)]) expect(all.has(p)).toBe(true);
    }
  });
});

describe("the nav's order and the current page's section", () => {
  it("sections read Advertisements · Budget · Store · Pricing · Reports · Admin", () => {
    expect(NAV_SECTIONS.map((s) => s.label)).toEqual([
      "Advertisements",
      "Budget",
      "Store",
      "Pricing",
      "Reports",
      "Admin",
    ]);
  });

  it("Advertisements reads Overview · Library · Ads · Campaigns · Canvas · Funnel · Landing pages · Analyzers · Ads settings", () => {
    expect(NAV_ITEMS.filter((i) => i.group === "ads").map((i) => i.label)).toEqual([
      // Dashboard + Changes merged (1.24, 2026-12).
      "Overview",
      "Library",
      "Ads",
      "Campaigns",
      // The level under a campaign — its own item (user decision, 2026-11).
      "Canvas",
      "Funnel",
      // Out of Analyzers, under Funnel (10.1, 2026-12).
      "Landing pages",
      "Analyzers",
      // Upload ads left for a button on Ads (15.1); the settings sit last.
      "Ads settings",
    ]);
  });

  it("Analyzers holds Compare · Breakdown · Fatigue (2026-12)", () => {
    const hub = NAV_ITEMS.find((i) => i.label === "Analyzers")!;
    expect(hub.children?.map((c) => c.label)).toEqual(["Compare", "Breakdown", "Fatigue"]);
    expect(hub.href).toBe("/compare");
    for (const c of hub.children!.slice(1)) expect(c.href.startsWith("/trends/")).toBe(true);
  });

  const all = navSections(ALL_PERMISSIONS);
  it.each([
    ["/overview", "ads"],
    ["/library/Hook%2001", "ads"],
    ["/compare", "ads"],
    ["/trends/breakdown", "ads"],
    ["/budget", "budget"],
    ["/budget/costs", "budget"],
    ["/store/uploads/new", "store"],
    ["/price-structure/plan", "pricing"],
    ["/admin/users", "admin"],
  ])("%s opens %s", (path, key) => {
    expect(sectionForPath(all, path)).toBe(key);
  });

  it("a page outside the nav has no section (the caller opens the first)", () => {
    expect(sectionForPath(all, "/notifications")).toBeNull();
    expect(sectionForPath(all, "/account")).toBeNull();
  });

  it("a section the viewer can't see is never the answer", () => {
    // A viewer has no Admin section; /admin/users finds nothing to open.
    expect(sectionForPath(navSections([]), "/admin/users")).toBeNull();
  });
});

describe("Campaigns owns the ad-set routes (2026-12, Ads list 5.6)", () => {
  it("lights Campaigns on the Ad sets only view and on an ad set's page", () => {
    expect(isActive("/ad-sets", "/campaigns")).toBe(true);
    expect(isActive("/ad-sets/Some%20ad%20set", "/campaigns")).toBe(true);
    expect(isActive("/ad-setsx", "/campaigns")).toBe(false);
  });
});
