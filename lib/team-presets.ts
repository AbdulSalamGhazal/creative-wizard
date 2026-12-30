import {
  ALL_PERMISSIONS,
  EDITOR_PRESET,
  VIEWER_PRESET,
  isPermission,
  presetPermissions,
  type RoleTier,
} from "@/lib/permissions";

/**
 * How a member's SAVED access reads as a preset — PURE, shared by the Team
 * page's row badge and the access editor so the two can't disagree about who
 * is "Custom" (the editor had this logic to itself; the row now needs it too).
 *
 * `admin` is a tier, never inferred from a checked set; below admin a NULL
 * set IS the tier's preset, and an explicit set is classified by what it
 * holds: exactly the editor preset → Editor, exactly the viewer's → Viewer, else Custom.
 */
export type AccessPreset = RoleTier | "custom";

export const PRESET_LABEL: Record<AccessPreset, string> = {
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
  custom: "Custom",
};

/** The access selector's longer wording — what each preset means. */
export const PRESET_DESCRIPTION: Record<AccessPreset, string> = {
  admin: "Full access — every permission, every brand",
  editor: "Every page except Pricing; edits creatives, campaigns, uploads, budgets and reports",
  viewer: "Every page except Pricing; changes nothing",
  custom: "You pick the pages and what they can change",
};

function setEquals(a: ReadonlySet<string>, b: readonly string[]): boolean {
  return a.size === b.length && b.every((x) => a.has(x));
}

/** Which preset a CHECKED set is (never admin — that is chosen, not inferred). */
export function classifyChecked(checked: ReadonlySet<string>): Exclude<AccessPreset, "admin"> {
  if (setEquals(checked, EDITOR_PRESET)) return "editor";
  if (setEquals(checked, VIEWER_PRESET)) return "viewer";
  return "custom";
}

/** The preset a member's saved `role` + `permissions` read as. */
export function presetOf(role: RoleTier, permissions: readonly string[] | null): AccessPreset {
  if (role === "admin") return "admin";
  if (permissions === null) return role;
  return classifyChecked(new Set(permissions.filter(isPermission)));
}

/** The member's EFFECTIVE granted set — mirrors the server's `resolvePermissions`. */
export function effectivePermissions(
  role: RoleTier,
  permissions: readonly string[] | null,
): Set<string> {
  if (role === "admin") return new Set(ALL_PERMISSIONS);
  if (permissions === null) return new Set(presetPermissions(role));
  return new Set(permissions.filter(isPermission));
}

/** What saving the editor would send. */
export interface AccessPayload {
  role: RoleTier;
  permissions: string[] | null;
}

/** `preset` + `checked` as saved access; `customTier` is the role a hand-picked
 *  set is stored under. */
export function accessPayload(
  preset: AccessPreset,
  checked: ReadonlySet<string>,
  customTier: RoleTier,
): AccessPayload {
  if (preset !== "custom") return { role: preset, permissions: null };
  return { role: customTier, permissions: [...checked].sort() };
}

/**
 * Has the manager changed anything? Judged against what the editor OPENED with
 * and what is stored, never the raw stored array alone: that may hold a retired
 * key (`price_structure.view`, kept by migration 0114) or be a preset picked by
 * hand, and the drawer then said "Unsaved changes" before anyone touched it.
 */
export function accessChanged(
  payload: AccessPayload,
  saved: { role: RoleTier; permissions: readonly string[] | null },
): boolean {
  const effective = effectivePermissions(saved.role, saved.permissions);
  const same = (p: AccessPayload) => JSON.stringify(p) === JSON.stringify(payload);
  if (same(accessPayload(presetOf(saved.role, saved.permissions), effective, saved.role))) return false;
  return saved.permissions === null || !same({ role: saved.role, permissions: [...effective].sort() });
}
