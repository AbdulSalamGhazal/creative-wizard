import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  EDITOR_PRESET,
  PERMISSION_GROUPS,
  MEMBER_PAGES,
  VIEWER_PRESET,
  isPermission,
  presetPermissions,
  permissionLabel,
  resolvePermissions,
  withPermissions,
} from "@/lib/permissions";

describe("permission catalog", () => {
  it("ALL_PERMISSIONS is the flattened catalog with no duplicates", () => {
    const fromGroups = PERMISSION_GROUPS.flatMap((g) => [
      ...g.pages.map((p) => p.key as string),
      ...g.perms.map((p) => p.key as string),
    ]);
    expect([...ALL_PERMISSIONS]).toEqual(fromGroups);
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it("every permission has a non-empty label", () => {
    for (const g of PERMISSION_GROUPS) {
      expect(g.label.length).toBeGreaterThan(0);
      for (const p of [...g.pages, ...g.perms]) expect(p.label.length).toBeGreaterThan(0);
    }
  });

  it("isPermission accepts catalog keys and rejects others", () => {
    for (const p of ALL_PERMISSIONS) expect(isPermission(p)).toBe(true);
    expect(isPermission("not.a.perm")).toBe(false);
    expect(isPermission("")).toBe(false);
  });
});

describe("role presets", () => {
  it("every editor-preset perm exists in the catalog (derive integrity)", () => {
    for (const p of EDITOR_PRESET) expect(isPermission(p)).toBe(true);
  });

  it("editor preset matches today's requireEditor behavior exactly", () => {
    // Has: all creative + campaign mutations, import/upsert/cleanup, exclusion,
    // and the Store module's upload + order cleanup + field config (2026-07/08).
    expect([...EDITOR_PRESET].sort()).toEqual(
      [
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
      ].sort(),
    );
    // Lacks: rollback, catalog/config, user management, audit (admin-only today).
    for (const denied of [
      "upload.rollback",
      "catalog.products",
      "catalog.landing_pages",
      "catalog.angles",
      "config.rating",
      "config.mappings",
      "config.brands",
      "users.manage",
      "audit.view",
      // A public link leaves the team: its own grant, in no preset (2026-12-30).
      "reports.share",
    ]) {
      expect(EDITOR_PRESET).not.toContain(denied);
    }
  });

  it("a viewer opens every page but Pricing's, and changes nothing", () => {
    expect(VIEWER_PRESET).toHaveLength(18);
    expect(VIEWER_PRESET.every((p) => p.startsWith("open.") && !p.startsWith("open.price_"))).toBe(true);
  });

  it("presetPermissions: admin=all, editor=preset, viewer=its pages", () => {
    expect(presetPermissions("admin")).toEqual(ALL_PERMISSIONS);
    expect(presetPermissions("editor")).toEqual(EDITOR_PRESET);
    expect(presetPermissions("viewer")).toEqual(VIEWER_PRESET);
  });
});

describe("resolvePermissions", () => {
  it("admin resolves to everything regardless of explicit set", () => {
    expect(resolvePermissions("admin", null).size).toBe(ALL_PERMISSIONS.length);
    expect(resolvePermissions("admin", []).size).toBe(ALL_PERMISSIONS.length);
  });

  it("NULL explicit set falls back to the role preset", () => {
    const editor = resolvePermissions("editor", null);
    expect(editor.has("creative.create")).toBe(true);
    expect(editor.has("users.manage")).toBe(false);
    expect([...resolvePermissions("viewer", null)]).toEqual([...MEMBER_PAGES]);
  });

  it("a non-null explicit set overrides the role preset", () => {
    const custom = resolvePermissions("editor", ["upload.import"]);
    expect(custom.has("upload.import")).toBe(true);
    expect(custom.has("creative.create")).toBe(false); // editor preset ignored
  });

  it("filters out stale/unknown keys from an explicit set", () => {
    const custom = resolvePermissions("viewer", ["upload.import", "bogus.key"]);
    expect(custom.has("upload.import")).toBe(true);
    expect(custom.size).toBe(1);
  });
});

describe("a page and what is done on it stay coherent in the grid", () => {
  it("a change grant brings the page it is used on", () => {
    expect([...withPermissions(new Set(), ["budget.manage"], true)].sort()).toEqual(["budget.manage", "open.budget_plan"]);
    // Already on one of its pages: nothing is added.
    expect(withPermissions(new Set(["open.budget_costs"]), ["budget.manage"], true).has("open.budget_plan")).toBe(false);
  });
  it("closing the last page a grant is used on drops the grant", () => {
    const held = new Set(["open.budget_plan", "open.budget_costs", "budget.manage"]);
    expect(withPermissions(held, ["open.budget_costs"], false).has("budget.manage")).toBe(true);
    expect([...withPermissions(held, ["open.budget_costs", "open.budget_plan"], false)]).toEqual([]);
  });
  it("leaves what the manager can't reach as it was", () => {
    const held = new Set(["open.library", "creative.edit"]);
    const next = withPermissions(held, ["open.library"], false, (p) => p !== "creative.edit");
    expect([...next]).toEqual(["creative.edit"]);
    expect(withPermissions(new Set(), ["open.budget_plan"], true, () => false).size).toBe(0);
  });
  it("a page's words name its module", () => {
    expect(permissionLabel("open.budget_plan")).toBe("Open Budget · Plan");
    expect(permissionLabel("open.price_plan")).toBe("Open Pricing · Plan");
  });
});
