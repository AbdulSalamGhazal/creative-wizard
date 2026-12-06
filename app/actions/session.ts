"use server";

import { cookies, headers } from "next/headers";
import { LAST_BRAND_COOKIE } from "@/lib/brand-path";
import { allowedAccountsForUser } from "@/lib/tenant";
import { redirect } from "next/navigation";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { users } from "@/db/schema";
import { clearSessionCookie, setSessionCookie } from "@/lib/auth-cookie";
import { DEACTIVATED_SIGNIN_MESSAGE } from "@/lib/team-lifecycle";
import { hashPassword, verifyPassword } from "@/lib/auth-password";
import { changePasswordSchema, signInSchema } from "@/validators/auth";
import { auth, endSessions, loadUserById, requireAuth } from "@/lib/auth";
import { AUDIT_ACTIONS, logAudit, type AuditAction } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { clientIp } from "@/lib/client-ip";
import {
  oldestAccountId,
  recentSignInFailures,
  SIGNIN_THROTTLE_MAX_FAILURES,
  SIGNIN_THROTTLE_WINDOW_MS,
} from "@/db/queries/auth";

/**
 * A bcrypt hash of a throwaway password, made once per instance at the real
 * cost, for `signIn` to compare against when the email has no account — so
 * both answers take the same time (audit round 6).
 */
let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword("no-such-account-timing-pad");
  return dummyHashPromise;
}

export interface SignInResult {
  ok: boolean;
  error?: string;
  /** Where the person lands: the brand this browser was last on, if they may
   *  open it, else their first brand (2026-11 — the brand is in the URL).
   *  Null when they have no brand at all. */
  brandSlug?: string | null;
}

export interface ChangePasswordResult {
  ok: boolean;
  error?: string;
}

/**
 * Verify email + password. No password set on the user → instruct to ask admin.
 *
 * THROTTLED (D2, 2026-10-23; per address since F1, 2026-10-24): after
 * SIGNIN_THROTTLE_MAX_FAILURES failed attempts for an email FROM ONE NETWORK
 * ADDRESS inside the window, the next attempt from that address is refused
 * before the user is looked up or a password verified, and audited as
 * `auth.signin_throttled`. Per (email, address) so a stranger elsewhere
 * trying your email can't lock you out; with no address the count is per
 * email across every address (the strictest key). Unknown emails are
 * throttled exactly the same way, so the refusal says nothing about whether
 * an account exists. Throttled attempts don't count as failures, so the wait
 * ends when the window slides past the fifth failure.
 *
 * Every anonymous auth event is filed under the OLDEST brand (D2): there is
 * no session, so the active-brand lookup inside `logAudit` would throw and
 * the row would be lost — which is how no failed sign-in was ever recorded.
 */
export async function signIn(formData: FormData): Promise<SignInResult> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      ok: false,
      error:
        first?.path[0] === "email"
          ? "Please enter a valid email address."
          : "Please enter your password.",
    };
  }
  const email = parsed.data.email.trim().toLowerCase();
  const password = parsed.data.password;
  const ip = clientIp(await headers());

  // Generic message on lookup miss + wrong password so we don't leak which
  // emails exist.
  const genericError = "Wrong email or password.";
  // The user's wording (F1). The minutes derive from the window, so the two
  // can't drift apart.
  const throttledError = `Too many attempts — try again in ${SIGNIN_THROTTLE_WINDOW_MS / 60_000} minutes.`;

  const accountId = (await oldestAccountId()) ?? undefined;
  const auditAnonymous = (
    action: AuditAction,
    entityId: string | null,
    meta: Record<string, unknown>,
  ) =>
    logAudit({
      action,
      entityType: "auth",
      entityId,
      entityLabel: email,
      actorUserId: null,
      // `ip` is what the throttle counts by; absent when the host gave none.
      meta: { email, ...(ip ? { ip } : {}), ...meta },
      accountId,
    });

  if ((await recentSignInFailures(email, ip)) >= SIGNIN_THROTTLE_MAX_FAILURES) {
    await auditAnonymous(AUDIT_ACTIONS.AUTH_SIGNIN_THROTTLED, null, {});
    return { ok: false, error: throttledError };
  }

  // A REMOVED person's row keeps its email for history but is nobody's
  // sign-in (D4): it reads exactly like an unknown address.
  const [row] = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(and(sql`LOWER(${users.email}) = ${email}`, isNull(users.removedAt)))
    .limit(1);

  if (!row) {
    // Spend the same bcrypt time a real account would, so an unknown address
    // can't be told from a known one by how fast the answer comes back.
    await verifyPassword(password, await dummyHash());
    await auditAnonymous(AUDIT_ACTIONS.AUTH_SIGNIN_FAILED, null, { reason: "user_not_found" });
    return { ok: false, error: genericError };
  }
  if (!row.passwordHash) {
    await auditAnonymous(AUDIT_ACTIONS.AUTH_SIGNIN_FAILED, row.id, { reason: "no_password_set" });
    return {
      ok: false,
      error:
        "This account has no password set yet. Ask an admin to set one for you.",
    };
  }
  const ok = await verifyPassword(password, row.passwordHash);
  if (!ok) {
    await auditAnonymous(AUDIT_ACTIONS.AUTH_SIGNIN_FAILED, row.id, { reason: "bad_password" });
    return { ok: false, error: genericError };
  }
  // Only AFTER the password: a stranger learns nothing about who is on the
  // team, and the person themself learns why the door is shut (D4).
  if (row.deactivatedAt) {
    await auditAnonymous(AUDIT_ACTIONS.AUTH_SIGNIN_FAILED, row.id, { reason: "deactivated" });
    return { ok: false, error: DEACTIVATED_SIGNIN_MESSAGE };
  }

  await setSessionCookie(row.id);
  // The Team page's "last sign-in" (D4) — one stamp per successful sign-in.
  await db.update(users).set({ lastSignInAt: new Date() }).where(eq(users.id, row.id));
  await logAudit({
    action: AUDIT_ACTIONS.AUTH_SIGNIN,
    entityType: "auth",
    entityId: row.id,
    entityLabel: email,
    actorUserId: row.id,
    meta: { email },
  });
  // The brand is in the URL (2026-11): hand the form the brand to land in,
  // so `next=/library` opens `/urjwan/library` directly.
  const me = await loadUserById(row.id);
  const allowed = me ? await allowedAccountsForUser(me) : [];
  const last = (await cookies()).get(LAST_BRAND_COOKIE)?.value;
  const brandSlug = (allowed.find((a) => a.slug === last) ?? allowed[0])?.slug ?? null;
  return { ok: true, brandSlug };
}

/**
 * Sign out — THIS DEVICE (F2, 2026-10-24, user decision): clears this
 * browser's cookie and nothing else; the person's other sessions keep
 * working. Ending them all is `signOutEverywhere`, a separate menu item.
 */
export async function signOut(): Promise<void> {
  // Capture identity before clearing the cookie so the audit row has an actor.
  const me = await auth();
  if (me) {
    await logAudit({
      action: AUDIT_ACTIONS.AUTH_SIGNOUT,
      entityType: "auth",
      entityId: me.id,
      entityLabel: me.email,
      actorUserId: me.id,
    });
  }
  await clearSessionCookie();
  redirect("/signin");
}

/**
 * Sign out EVERYWHERE (D3, 2026-10-23; its own menu item since F2): every
 * session this person has, on every device, ends — the stamp in
 * `endSessions` signs out every cookie issued before now, this one included.
 */
export async function signOutEverywhere(): Promise<void> {
  const me = await auth();
  if (me) {
    // Audit FIRST: it resolves the brand through the session being ended.
    await logAudit({
      action: AUDIT_ACTIONS.AUTH_SIGNOUT_EVERYWHERE,
      entityType: "auth",
      entityId: me.id,
      entityLabel: me.email,
      actorUserId: me.id,
    });
    await endSessions(me.id, new Date());
  }
  await clearSessionCookie();
  redirect("/signin");
}

/**
 * Self-service password change for the signed-in user. Ends the person's
 * OTHER sessions (D3): every cookie issued before now is signed out, and this
 * device is re-issued a fresh one so it stays signed in.
 */
export async function changePassword(input: unknown): Promise<ChangePasswordResult> {
  try {
    const me = await requireAuth();
    const parsed = changePasswordSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
    }
    const { currentPassword, newPassword } = parsed.data;

    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, me.id))
      .limit(1);
    if (!row?.passwordHash) {
      return {
        ok: false,
        error:
          "No password is set on this account yet. Ask an admin to set one first.",
      };
    }
    const ok = await verifyPassword(currentPassword, row.passwordHash);
    if (!ok) {
      return { ok: false, error: "Current password is incorrect." };
    }
    const newHash = await hashPassword(newPassword);
    // Ends the other sessions AND every API key and connected client.
    await endSessions(me.id, new Date(), { passwordHash: newHash });
    // Signed at or after the stamp above, so this device stays signed in.
    await setSessionCookie(me.id);

    await logAudit({
      action: AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE,
      entityType: "user",
      entityId: me.id,
      entityLabel: me.email,
      actorUserId: me.id,
    });

    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "session") };
  }
}
