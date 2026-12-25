import { can, requireAuth, type SessionUser } from "@/lib/auth";
import { PAGE_PERMS, PRICE_STRUCTURE_PAGES, passes } from "@/lib/page-gates";

/**
 * What a member may do in Price Structure (2026-11-06, user decision):
 *  · `open.price_*`             — open Results, the Lab or Plan, read-only
 *                                 (one grant per page since 2026-12-25; it was
 *                                 one "Open Pricing" for all three).
 *  · `price_structure.edit`     — work in the Lab and Plan: scenarios (create,
 *                                 change, rename, delete) and a private trial
 *                                 on the live setup.
 *  · `price_structure.versions` — "Make live" (2026-12-25, was "Manage
 *                                 versions"; the stored key stayed): apply
 *                                 changes to the live setup, or choose another.
 * Neither change grant opens a page by itself. Admins hold all. The server is
 * the gate: the layout needs any page, each page its own, and each action the
 * capability it uses; the client only mirrors this to hide or disable controls.
 */
export interface PriceStructureAccess {
  edit: boolean;
  live: boolean;
}

const EDIT_PERM = "price_structure.edit";
const LIVE_PERM = "price_structure.versions";
const ANY_PAGE = PAGE_PERMS["/price-structure/lab"];

/** The member's capabilities, or null when they may not open the module at all. */
export function priceStructureAccess(user: Pick<SessionUser, "role" | "permissions">): PriceStructureAccess | null {
  if (!passes(PRICE_STRUCTURE_PAGES, (p) => can(user, p))) return null;
  return { edit: can(user, EDIT_PERM), live: can(user, LIVE_PERM) };
}

/** Signed in and allowed to open the module. Throws "Missing permission: …" otherwise. */
export async function requirePriceStructureAccess(): Promise<{ user: SessionUser; access: PriceStructureAccess }> {
  const user = await requireAuth();
  const access = priceStructureAccess(user);
  if (!access) throw new Error(`Missing permission: ${ANY_PAGE}`);
  return { user, access };
}

export const EDIT_REFUSED = `Missing permission: ${EDIT_PERM}`;
export const LIVE_REFUSED = `Missing permission: ${LIVE_PERM}`;
