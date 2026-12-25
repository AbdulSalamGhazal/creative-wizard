import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, EDITOR_PRESET, VIEWER_PRESET } from "@/lib/permissions";
import {
  accessChanged,
  accessPayload,
  classifyChecked,
  effectivePermissions,
  presetOf,
} from "@/lib/team-presets";

describe("presetOf — how saved access reads as a badge", () => {
  it("admin is a tier, whatever the array says", () => {
    expect(presetOf("admin", null)).toBe("admin");
    expect(presetOf("admin", [])).toBe("admin");
  });
  it("NULL permissions are the tier's preset", () => {
    expect(presetOf("editor", null)).toBe("editor");
    expect(presetOf("viewer", null)).toBe("viewer");
  });
  it("an explicit set is classified by what it holds, not by the tier", () => {
    expect(presetOf("viewer", [...EDITOR_PRESET])).toBe("editor");
    expect(presetOf("editor", [...VIEWER_PRESET])).toBe("viewer");
    // No page at all is nobody's preset.
    expect(presetOf("editor", [])).toBe("custom");
    expect(presetOf("editor", ["creative.edit"])).toBe("custom");
    // Stale keys don't make a set "custom" on their own.
    expect(presetOf("viewer", [...VIEWER_PRESET, "not.a.permission"])).toBe("viewer");
  });
  it("classifyChecked agrees with presetOf on a checked set", () => {
    expect(classifyChecked(new Set(EDITOR_PRESET))).toBe("editor");
    expect(classifyChecked(new Set(VIEWER_PRESET))).toBe("viewer");
    expect(classifyChecked(new Set(["audit.view"]))).toBe("custom");
  });
});

describe("effectivePermissions mirrors the server's resolvePermissions", () => {
  it("admin → everything; null → preset; array → filtered", () => {
    expect(effectivePermissions("admin", null)).toEqual(new Set(ALL_PERMISSIONS));
    expect(effectivePermissions("editor", null)).toEqual(new Set(EDITOR_PRESET));
    expect(effectivePermissions("viewer", ["audit.view", "bogus"])).toEqual(new Set(["audit.view"]));
  });
});

describe("accessChanged — is there anything to save?", () => {
  type Saved = { role: "admin" | "editor" | "viewer"; permissions: string[] | null };
  const opened = (u: Saved) =>
    accessPayload(
      presetOf(u.role, u.permissions),
      effectivePermissions(u.role, u.permissions),
      u.role === "admin" ? "editor" : u.role,
    );

  it("nothing, on opening any member", () => {
    const members: Saved[] = [
      { role: "admin", permissions: null },
      { role: "editor", permissions: null },
      { role: "viewer", permissions: [] },
      { role: "editor", permissions: ["creative.edit", "audit.view"] },
      // A retired key, which migration 0114 left in place.
      { role: "viewer", permissions: ["price_structure.view", "open.price_lab"] },
      // A preset picked by hand, under its own tier and another's.
      { role: "viewer", permissions: [...VIEWER_PRESET] },
      { role: "editor", permissions: [...VIEWER_PRESET] },
    ];
    for (const m of members) expect(accessChanged(opened(m), m), JSON.stringify(m)).toBe(false);
  });

  it("something, once a box, a role or the preset changes", () => {
    const viewer: Saved = { role: "viewer", permissions: null };
    expect(accessChanged({ role: "editor", permissions: null }, viewer)).toBe(true);
    expect(accessChanged(accessPayload("custom", new Set(VIEWER_PRESET), "viewer"), viewer)).toBe(true);
    const picked: Saved = { role: "viewer", permissions: ["price_structure.view", "open.price_lab"] };
    expect(accessChanged(accessPayload("custom", new Set(["open.ads"]), "viewer"), picked)).toBe(true);
    expect(accessChanged({ role: "admin", permissions: null }, picked)).toBe(true);
  });

  it("nothing again after a hand-picked preset was saved", () => {
    const saved: Saved = { role: "viewer", permissions: [...VIEWER_PRESET] };
    expect(accessChanged(accessPayload("custom", new Set(VIEWER_PRESET), "viewer"), saved)).toBe(false);
  });
});
