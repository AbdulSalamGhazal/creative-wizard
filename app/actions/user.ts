"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { endSessions, requirePermission } from "@/lib/auth";
import { setSessionCookie } from "@/lib/auth-cookie";
import {
  accounts,
  apiTokens,
  commentReads,
  notificationRoutes,
  notifications,
  oauthCodes,
  oauthTokens,
  psUserState,
  userAccounts,
  userFilterPrefs,
  userTablePrefs,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/auth-password";
import { AUDIT_ACTIONS, logAudit, writeAudit } from "@/lib/audit";
import { isolate } from "@/lib/bidi";
import { isPermission } from "@/lib/permissions";
import { actionError } from "@/lib/action-error";
import { getActiveAccountId, listAllAccounts } from "@/lib/tenant";
import { teamGuard } from "@/lib/team-guard";
import {
  lockActiveAdminCount,
  managerScope,
  memberAccess,
  memberFootprint,
  teamMemberByEmail,
} from "@/db/queries/team";
import type { MemberFootprint } from "@/lib/team-member";
import { discardAvatar } from "@/lib/avatar-storage";
import { createNotifications } from "@/db/queries/notifications";
import { DIRECT_EVENT_TYPES, categoryForType } from "@/lib/notifications";
import {
  inviteSchema,
  setPasswordSchema,
  statusSchema,
  updateMemberSchema,
  userIdSchema,
} from "@/validators/user";

export interface UserMutationResult {
  ok: boolean;
  error?: string;
  /** The created member's id (invite only): the panel offers to open them. */
  userId?: string;
}

/**
 * Resolve the brands to grant: admins are ALWAYS all-brands; otherwise keep only
 * ids that name a real account (dedup). Returns the normalized flag + id list,
 * or an error string when a restricted grant names zero valid brands.
 */
async function resolveGrant(
  role: "admin" | "editor" | "viewer",
  allAccounts: boolean,
  accountIds: string[],
): Promise<{ allAccounts: boolean; accountIds: string[] } | { error: string }> {
  if (role === "admin" || allAccounts) {
    return { allAccounts: true, accountIds: [] };
  }
  const existing = await db.select({ id: accounts.id }).from(accounts);
  const valid = new Set(existing.map((r) => r.id));
  const ids = [...new Set(accountIds.filter((id) => valid.has(id)))];
  if (ids.length === 0) return { error: "Select at least one brand." };
  return { allAccounts: false, accountIds: ids };
}

/**
 * Create a user with a starter password. Admin shares the password with the
 * teammate out-of-band; teammate can change it from the user menu.
 */
export async function inviteUser(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = inviteSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
    }
    const { email, name, role, password } = parsed.data;
    const permissions =
      role === "admin" ? null : (parsed.data.permissions?.filter(isPermission) ?? null);
    const normalizedEmail = email.trim().toLowerCase();

    const grant = await resolveGrant(
      role,
      parsed.data.allAccounts,
      parsed.data.accountIds,
    );
    if ("error" in grant) return { ok: false, error: grant.error };

    // Below admin: no admins, and nothing the inviter doesn't hold (D1).
    const refusal = teamGuard(await managerScope(me), {
      kind: "invite",
      role,
      permissions,
      allAccounts: grant.allAccounts,
      accountIds: grant.accountIds,
    });
    if (refusal) return { ok: false, error: refusal };

    // A REMOVED person's address is free again (D4); a deactivated one is
    // still on the team, and the answer is to reactivate them, not clone them.
    const existing = await teamMemberByEmail(normalizedEmail);
    if (existing) {
      return {
        ok: false,
        error: existing.deactivatedAt
          ? `${existing.name} is on the team but deactivated — reactivate them instead of inviting again.`
          : "Email already on the team.",
      };
    }

    const hash = await hashPassword(password);
    const inserted = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          name,
          role,
          permissions,
          passwordHash: hash,
          allAccounts: grant.allAccounts,
          // A new member starts with explanation mode on (user decision,
          // 2026-12-28); they turn it off in the account menu.
          explanationMode: true,
        })
        .returning({ id: users.id });
      if (created && !grant.allAccounts && grant.accountIds.length) {
        await tx.insert(userAccounts).values(
          grant.accountIds.map((accountId) => ({ userId: created.id, accountId })),
        );
      }
      return created;
    });

    try {
      revalidatePath("/admin/users");
    } catch (err) {
      console.warn("revalidatePath after invite failed:", err);
    }
    if (inserted) {
      await logAudit({
        action: AUDIT_ACTIONS.USER_INVITE,
        entityType: "user",
        entityId: inserted.id,
        entityLabel: normalizedEmail,
        actorUserId: me.id,
        meta: {
          email: normalizedEmail,
          name,
          role,
          ...(permissions && { permissions }),
          allAccounts: grant.allAccounts,
          accountIds: grant.accountIds,
        },
      });
    }
    return { ok: true, userId: inserted?.id };
  } catch (err) {
    return {
      ok: false,
      error: actionError(err, "user"),
    };
  }
}

/**
 * Save a member from the drawer: name and job title, access (WHAT they can
 * do), brands (WHERE). ONE action, one transaction, one audit entry naming
 * each thing that changed, so a save can't land by halves. Only the sections
 * the manager changed are sent.
 *
 * `access.permissions: null` means "derive from the role preset"; an array is
 * a Custom grant. `brands.allAccounts` is every brand, later ones included;
 * otherwise at least one brand is required, and an admin is always all-brands.
 *
 * Guardrails: you can't edit your OWN access or brands (your name is fine),
 * you can't demote the last admin, and below admin the Team guard judges each
 * section (`teamGuard`, D1). All of it is judged before anything is written.
 */
export async function updateMember(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = updateMemberSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const { userId, profile } = parsed.data;
    if (userId === me.id) {
      if (parsed.data.access) return { ok: false, error: "You can't change your own access." };
      if (parsed.data.brands) return { ok: false, error: "You can't change your own brand access." };
    }

    const before = await memberAccess(userId);
    if (!before) return { ok: false, error: "User not found." };
    const scope = await managerScope(me);

    // Admins bypass every check, so an explicit set is meaningless for them:
    // store NULL. Otherwise keep only real catalog keys (drop stale/unknown).
    const access = parsed.data.access && {
      role: parsed.data.access.role,
      permissions:
        parsed.data.access.role === "admin"
          ? null
          : (parsed.data.access.permissions?.filter(isPermission) ?? null),
    };
    let grant: { allAccounts: boolean; accountIds: string[] } | undefined;
    if (parsed.data.brands) {
      const resolved = await resolveGrant(
        access?.role ?? before.role,
        parsed.data.brands.allAccounts,
        parsed.data.brands.accountIds,
      );
      if ("error" in resolved) return { ok: false, error: resolved.error };
      grant = resolved;
    }

    // Judged on the NORMALIZED sections: exactly what is about to be written.
    const refusal =
      (profile && teamGuard(scope, { kind: "profile", target: before })) ||
      (access && teamGuard(scope, { kind: "access", target: before, ...access })) ||
      (grant && teamGuard(scope, { kind: "brands", target: before, ...grant }));
    if (refusal) return { ok: false, error: refusal };

    // The audit's before and after: only what really changed.
    const from: Record<string, unknown> = {};
    const to: Record<string, unknown> = {};
    const jobTitle = profile ? profile.jobTitle || null : before.jobTitle;
    if (profile && profile.name !== before.name) {
      from.name = before.name;
      to.name = profile.name;
    }
    if (jobTitle !== before.jobTitle) {
      from.jobTitle = before.jobTitle;
      to.jobTitle = jobTitle;
    }
    if (access && !sameAccess(access, before)) {
      Object.assign(from, { role: before.role, permissions: before.permissions });
      Object.assign(to, access);
    }
    const beforeIds = [...before.accountIds].sort();
    if (
      grant &&
      (grant.allAccounts !== before.allAccounts ||
        JSON.stringify([...grant.accountIds].sort()) !== JSON.stringify(beforeIds))
    ) {
      Object.assign(from, { allAccounts: before.allAccounts, accountIds: beforeIds });
      Object.assign(to, { allAccounts: grant.allAccounts, accountIds: [...grant.accountIds].sort() });
    } else {
      grant = undefined;
    }
    if (Object.keys(to).length === 0) return { ok: true };

    // Resolved before the transaction: a read on `db` inside it would wait for
    // the connection the transaction holds.
    const accountId = await getActiveAccountId();
    const allBrands = grant ? await listAllAccounts() : [];
    // Which brands this NEWLY opens up. An all-brands member already had every
    // one; going from some to all grants everything they didn't have.
    const allIds = allBrands.map((a) => a.id);
    const had = new Set(before.allAccounts ? allIds : before.accountIds);
    const newlyGranted = grant
      ? (grant.allAccounts ? allIds : grant.accountIds).filter((id) => !had.has(id))
      : [];

    // Never let the last admin be demoted. The count and the write share one
    // transaction holding the admin rows FOR UPDATE: two admins demoting each
    // other at once used to both count 2 and both succeed (2026-10-31). The
    // loser re-reads after the winner commits and sees one admin left. ACTIVE
    // admins only (D4): a deactivated one can't get in.
    const lastAdmin = await db.transaction(async (tx) => {
      if (before.role === "admin" && access && access.role !== "admin") {
        if ((await lockActiveAdminCount(tx)) <= 1) return true;
      }
      await tx
        .update(users)
        .set({
          ...(profile && { name: profile.name, jobTitle }),
          ...access,
          ...(grant && { allAccounts: grant.allAccounts }),
        })
        .where(eq(users.id, userId));
      if (grant) {
        // Full replace: clear then re-insert the exact set (empty for all-brands).
        await tx.delete(userAccounts).where(eq(userAccounts.userId, userId));
        if (grant.accountIds.length > 0) {
          await tx
            .insert(userAccounts)
            .values(grant.accountIds.map((id) => ({ userId, accountId: id })));
        }
      }
      // A DIRECT notification: one obvious recipient, so it bypasses routing
      // entirely. Stamped to the GRANTED brand, so it shows up where it's
      // about, and written here, so it can't survive a failed grant.
      await createNotifications(
        tx,
        newlyGranted.map((id) => ({
          accountId: id,
          recipientUserId: userId,
          category: categoryForType(DIRECT_EVENT_TYPES.BRAND_GRANTED),
          type: DIRECT_EVENT_TYPES.BRAND_GRANTED,
          // The brand name is user-supplied: isolated, so an Arabic name
          // can't flip the English sentence (lib/bidi.ts, 2026-10-20).
          title: `You now have access to ${isolate(
            allBrands.find((a) => a.id === id)?.name ?? "a new brand",
          )}`,
          body: "Switch to it with the brand picker in the top bar.",
          href: "/",
          actorUserId: me.id,
          entityType: "account",
          entityId: id,
        })),
      );
      await writeAudit(tx, {
        accountId,
        action: AUDIT_ACTIONS.USER_UPDATE,
        entityType: "user",
        entityId: userId,
        entityLabel: before.email,
        actorUserId: me.id,
        meta: { from, to },
      });
      return false;
    });
    if (lastAdmin) return { ok: false, error: "Can't remove the last admin." };

    try {
      revalidatePath("/admin/users");
    } catch (err) {
      console.warn("revalidatePath after member update failed:", err);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "user") };
  }
}

/** Is `next` what is already stored? The order permissions are listed in says nothing. */
function sameAccess(
  next: { role: string; permissions: readonly string[] | null },
  saved: { role: string; permissions: readonly string[] | null },
): boolean {
  const key = (a: typeof next) => JSON.stringify([a.role, a.permissions && [...a.permissions].sort()]);
  return key(next) === key(saved);
}

/**
 * Set a password for a teammate — used to reset a forgotten password or to
 * give a passwordless legacy account a credential. An admin may set anyone's;
 * below admin the Team guard applies (`teamGuard`, D1): never an admin's, and
 * only for someone whose access is within the manager's own — a reset is a
 * takeover, so it must not hand the manager access they don't have.
 *
 * Ends every session the person has (D3): a reset is how a lost or stolen
 * session is recovered, so the old cookies must stop working with the old
 * password. Resetting your OWN password here keeps this device signed in.
 */
export async function adminSetPassword(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = setPasswordSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
    }
    const target = await memberAccess(parsed.data.userId);
    if (!target) return { ok: false, error: "User not found." };
    const refusal = teamGuard(await managerScope(me), { kind: "password", target });
    if (refusal) return { ok: false, error: refusal };

    const hash = await hashPassword(parsed.data.password);
    // Ends their sessions AND every API key and connected client of theirs.
    await endSessions(parsed.data.userId, new Date(), { passwordHash: hash });
    if (parsed.data.userId === me.id) await setSessionCookie(me.id);

    try {
      revalidatePath("/admin/users");
    } catch (err) {
      console.warn("revalidatePath after admin set-password failed:", err);
    }
    await logAudit({
      action: AUDIT_ACTIONS.USER_PASSWORD_RESET,
      entityType: "user",
      entityId: parsed.data.userId,
      entityLabel: target.email,
      actorUserId: me.id,
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: actionError(err, "user"),
    };
  }
}

// ─── The member lifecycle (D4, 2026-11-06) ──────────────────────────────────
//
// Three writes, one shape each: who may do it is `teamGuard` (never yourself,
// never the last active admin), what it changes is a stamp on `users`, and
// every one is audited. `auth()` reads the stamps, so a deactivated or removed
// person's cookies, MCP tokens and OAuth grants all stop at their next request.

/**
 * Deactivate (`active: false`) or reactivate (`active: true`) a member.
 * REVERSIBLE: the row, its memberships, permissions and photo all stay; only
 * sign-in is shut. Deactivating also ends every session the person has, so
 * an open tab doesn't outlive the decision.
 */
export async function setUserStatus(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = statusSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const { userId, active } = parsed.data;
    if (userId === me.id) {
      return { ok: false, error: "You can't deactivate your own account." };
    }
    const target = await memberAccess(userId);
    if (!target) return { ok: false, error: "User not found." };
    const refusal = teamGuard(await managerScope(me), { kind: "status", target });
    if (refusal) return { ok: false, error: refusal };

    const wasActive = target.deactivatedAt === null;
    if (wasActive === active) return { ok: true }; // already so — nothing to write

    const lastAdmin = await db.transaction(async (tx) => {
      if (!active && target.role === "admin") {
        if ((await lockActiveAdminCount(tx)) <= 1) return true;
      }
      const now = new Date();
      await tx
        .update(users)
        .set(
          active
            ? { deactivatedAt: null }
            : { deactivatedAt: now, sessionsRevokedAt: now },
        )
        .where(eq(users.id, userId));
      return false;
    });
    if (lastAdmin) return { ok: false, error: "Can't deactivate the last admin." };

    try {
      revalidatePath("/admin/users");
    } catch (err) {
      console.warn("revalidatePath after status change failed:", err);
    }
    await logAudit({
      action: active ? AUDIT_ACTIONS.USER_REACTIVATE : AUDIT_ACTIONS.USER_DEACTIVATE,
      entityType: "user",
      entityId: userId,
      entityLabel: target.email,
      actorUserId: me.id,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "user") };
  }
}

/**
 * End every session a member has (D3's stamp, from the Team page). Their
 * password is unchanged; they simply sign in again. Your own sessions end
 * from the account menu ("Sign out everywhere"), which keeps this device.
 */
export async function endUserSessions(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = userIdSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const { userId } = parsed.data;
    if (userId === me.id) {
      return { ok: false, error: "Use “Sign out everywhere” in your account menu for your own sessions." };
    }
    const target = await memberAccess(userId);
    if (!target) return { ok: false, error: "User not found." };
    const refusal = teamGuard(await managerScope(me), { kind: "sessions", target });
    if (refusal) return { ok: false, error: refusal };

    await endSessions(userId, new Date());
    // No revalidation: nothing the Team page shows has changed (W2-1).
    await logAudit({
      action: AUDIT_ACTIONS.USER_SESSIONS_END,
      entityType: "user",
      entityId: userId,
      entityLabel: target.email,
      actorUserId: me.id,
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "user") };
  }
}

/**
 * Remove a member from the team for good. Their sign-in is deleted (password
 * cleared, every session ended), their memberships, API tokens, OAuth grants,
 * saved preferences and notifications are purged, and the email is free to
 * invite again. The `users` row itself STAYS, stamped `removed_at`, so every
 * creative, upload, comment and audit event they left keeps its name —
 * removal never rewrites history (the same choice the comment thread made
 * with its SET NULL "Former member": history outlives the account).
 */
export async function removeUser(input: unknown): Promise<UserMutationResult> {
  try {
    const me = await requirePermission("users.manage");
    const parsed = userIdSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const { userId } = parsed.data;
    if (userId === me.id) {
      return { ok: false, error: "You can't remove yourself from the team." };
    }
    const target = await memberAccess(userId);
    if (!target) return { ok: false, error: "User not found." };
    const refusal = teamGuard(await managerScope(me), { kind: "remove", target });
    if (refusal) return { ok: false, error: refusal };

    // What stays behind, for the audit row — resolved BEFORE the transaction
    // (prod's pool is one connection; nothing may run on `db` inside it).
    const kept = await memberFootprint(userId);

    const lastAdmin = await db.transaction(async (tx) => {
      if (target.role === "admin" && target.deactivatedAt === null) {
        if ((await lockActiveAdminCount(tx)) <= 1) return true;
      }
      const now = new Date();
      // Credentials and reach, gone. Each table below cascades on a hard
      // delete of the row; the row stays, so each is cleared by hand.
      await tx.delete(userAccounts).where(eq(userAccounts.userId, userId));
      await tx.delete(apiTokens).where(eq(apiTokens.userId, userId));
      await tx.delete(oauthCodes).where(eq(oauthCodes.userId, userId));
      await tx.delete(oauthTokens).where(eq(oauthTokens.userId, userId));
      await tx.delete(userFilterPrefs).where(eq(userFilterPrefs.userId, userId));
      await tx.delete(userTablePrefs).where(eq(userTablePrefs.userId, userId));
      await tx.delete(notifications).where(eq(notifications.recipientUserId, userId));
      await tx.delete(notificationRoutes).where(eq(notificationRoutes.userId, userId));
      await tx.delete(commentReads).where(eq(commentReads.userId, userId));
      await tx.delete(psUserState).where(eq(psUserState.userId, userId));
      await tx
        .update(users)
        .set({
          removedAt: now,
          sessionsRevokedAt: now,
          passwordHash: null,
          role: "viewer",
          permissions: [],
          allAccounts: false,
          avatarUrl: null,
        })
        .where(eq(users.id, userId));
      return false;
    });
    if (lastAdmin) return { ok: false, error: "Can't remove the last admin." };

    // The photo file: best effort, after the commit, like every avatar change.
    if (target.avatarUrl) await discardAvatar(target.avatarUrl);

    try {
      revalidatePath("/admin/users");
    } catch (err) {
      console.warn("revalidatePath after remove failed:", err);
    }
    await logAudit({
      action: AUDIT_ACTIONS.USER_REMOVE,
      entityType: "user",
      entityId: userId,
      entityLabel: target.email,
      actorUserId: me.id,
      meta: {
        email: target.email,
        name: target.name,
        role: target.role,
        wasDeactivated: target.deactivatedAt !== null,
        kept,
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "user") };
  }
}

/**
 * READ-ONLY: what a member would leave behind, for the Remove dialog's
 * preview (ux-standards "Economy": preview → acknowledge → type the name).
 * Returns zeros rather than refusing for someone who is already gone — the
 * dialog's Remove button is what the guard refuses.
 */
export async function memberRemovalPreview(
  input: unknown,
): Promise<{ ok: true; kept: MemberFootprint } | { ok: false; error: string }> {
  try {
    await requirePermission("users.manage");
    const parsed = userIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    return { ok: true, kept: await memberFootprint(parsed.data.userId) };
  } catch (err) {
    return { ok: false, error: actionError(err, "user") };
  }
}
