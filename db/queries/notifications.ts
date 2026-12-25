import { and, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { notificationRoutes, notifications, userAccounts, users } from "@/db/schema";
import { auth, can, type SessionUser } from "@/lib/auth";
import { passes, pathGate, viewAnchorRefused } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";
import { getActiveAccountId } from "@/lib/tenant";
import {
  BELL_RECENT_LIMIT,
  BELL_UNREAD_CAP,
  EVENT_TYPES,
  NOTIFICATIONS_PAGE_SIZE,
  categoryForType,
  type EventType,
  type NotificationCategory,
} from "@/lib/notifications";

/** The four Unicode isolate controls (LRI, RLI, FSI, PDI) — see lib/bidi.ts. */
const BIDI_ISOLATES = "\u2066\u2067\u2068\u2069";

/** `db` or an open transaction — producers always pass their own `tx`. */
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Notification reads and writes.
 *
 * THE RULE OF THIS MODULE: every read and every mutation of `notifications` is
 * scoped to `recipient_user_id = the session user` AND `account_id = the active
 * brand`. An id alone never identifies a row to act on — a notification is
 * personal, so someone else's id must simply match nothing rather than 403.
 */

/** The signed-in user + active brand, as every self-scoped query needs them. */
async function self(): Promise<{ userId: string; accountId: string } | null> {
  const user = await auth();
  if (!user) return null;
  return { userId: user.id, accountId: await getActiveAccountId() };
}

/** The scope predicate. Nothing in this file reads a row without it. */
function mine(userId: string, accountId: string) {
  return and(
    eq(notifications.recipientUserId, userId),
    eq(notifications.accountId, accountId),
  );
}

export interface NotificationRow {
  id: string;
  category: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  actorName: string | null;
  /** The actor's profile photo, or null → initials. */
  actorAvatarUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  readAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
}

const ROW = {
  id: notifications.id,
  category: notifications.category,
  type: notifications.type,
  title: notifications.title,
  body: notifications.body,
  href: notifications.href,
  actorName: users.name,
  actorAvatarUrl: users.avatarUrl,
  entityType: notifications.entityType,
  entityId: notifications.entityId,
  readAt: notifications.readAt,
  archivedAt: notifications.archivedAt,
  createdAt: notifications.createdAt,
};

// ── Producer side ───────────────────────────────────────────────────────────

export interface NewNotification {
  accountId: string;
  recipientUserId: string;
  category: NotificationCategory;
  type: string;
  title: string;
  body?: string | null;
  href?: string | null;
  actorUserId?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  /**
   * "Tell them about this ONCE, ever." A row whose key already exists in the
   * brand is skipped (the partial unique index on (account_id, dedupe_key)).
   * Namespace every key by producer — `reaction:<comment>:<actor>:<kind>` is
   * the first user (2026-10-20); phase-3 alerts will add their own prefix.
   */
  dedupeKey?: string | null;
}

/**
 * The rows whose recipient is CURRENTLY a member of the row's brand — an
 * all-brands user, or one with a `user_accounts` row for it. Routes and
 * thread participation outlive membership (a removed member keeps both), so
 * this is checked at WRITE time, on the caller's transaction: it sees a
 * membership granted earlier in that same transaction (2026-11-01).
 */
async function toCurrentMembers(tx: Exec, rows: NewNotification[]): Promise<NewNotification[]> {
  const userIds = [...new Set(rows.map((r) => r.recipientUserId))];
  const accountIds = [...new Set(rows.map((r) => r.accountId))];
  const members = await tx
    .select({
      userId: users.id,
      allAccounts: users.allAccounts,
      accountId: userAccounts.accountId,
      role: users.role,
      permissions: users.permissions,
    })
    .from(users)
    .leftJoin(
      userAccounts,
      and(eq(userAccounts.userId, users.id), inArray(userAccounts.accountId, accountIds)),
    )
    // A removed person gets nothing more; a deactivated one keeps receiving,
    // so the feed is whole when they are reactivated (D4).
    .where(and(inArray(users.id, userIds), isNull(users.removedAt)));
  const everywhere = new Set(members.filter((m) => m.allAccounts).map((m) => m.userId));
  const of = new Set(
    members.filter((m) => m.accountId !== null).map((m) => `${m.userId}\u0001${m.accountId}`),
  );
  // …and only someone the thing's page would let IN (2026-11-07): a comment
  // notification is stamped with its anchor, and a closed
  // page's thread is for those it is open to — a reply, a follow-up or a
  // reaction must not reach someone whose grant was removed since.
  const holder = new Map(
    members.map((m) => [m.userId, { role: m.role as SessionUser["role"], permissions: m.permissions }]),
  );
  return rows.filter((r) => {
    if (!(everywhere.has(r.recipientUserId) || of.has(`${r.recipientUserId}\u0001${r.accountId}`))) {
      return false;
    }
    const who = holder.get(r.recipientUserId);
    if (!who) return true;
    const has = (p: Permission) => can(who, p);
    if (r.entityType && r.entityId && viewAnchorRefused(r.entityType, r.entityId, has)) return false;
    // Nor a link that would refuse them ("/" sends each to a page of theirs).
    return !r.href || r.href === "/" || passes(pathGate(r.href), has);
  });
}

/**
 * Insert notifications. ONE insert whatever the recipient count — producers
 * run inside the transaction of the thing they describe, and `lib/db.ts` holds
 * a single connection, so a round-trip per recipient would serialize. A
 * recipient who is no longer a member of the row's brand is dropped first
 * (one membership read): every producer — routes, thread participants,
 * mentions, reactions — funnels through here.
 */
export async function createNotifications(
  tx: Exec,
  input: NewNotification[],
): Promise<number> {
  if (input.length === 0) return 0;
  const rows = await toCurrentMembers(tx, input);
  if (rows.length === 0) return 0;
  const values = rows.map((r) => ({
    accountId: r.accountId,
    recipientUserId: r.recipientUserId,
    category: r.category,
    type: r.type,
    title: r.title,
    body: r.body ?? null,
    href: r.href ?? null,
    actorUserId: r.actorUserId ?? null,
    entityType: r.entityType ?? null,
    entityId: r.entityId ?? null,
    dedupeKey: r.dedupeKey ?? null,
  }));
  if (!values.some((v) => v.dedupeKey !== null)) {
    await tx.insert(notifications).values(values);
    return rows.length;
  }
  // A keyed row that already exists is skipped — the index predicate names
  // the PARTIAL unique index, so unkeyed (NULL) rows never conflict.
  const written = await tx
    .insert(notifications)
    .values(values)
    .onConflictDoNothing({
      target: [notifications.accountId, notifications.dedupeKey],
      where: isNotNull(notifications.dedupeKey),
    })
    .returning({ id: notifications.id });
  return written.length;
}

export interface NotifyInput {
  title: string;
  body?: string | null;
  href?: string | null;
  /** The person who caused it — deliberately EXCLUDED from the recipients. */
  actorUserId?: string | null;
  entity?: { type: string; id: string } | null;
  /** Whoever hears of this same act through THAT event is not told twice. */
  unlessTold?: EventType;
  /** Tell each person this ONCE, ever (`NewNotification.dedupeKey`, per recipient). */
  onceKey?: string;
}

/**
 * Fan an event out to its configured recipients, inside the caller's
 * transaction — so the notification and the write it describes commit or roll
 * back together.
 *
 * TWO queries: read the routes, insert the rows. No routes (or only the actor
 * routed) → nothing is written and nothing is logged: silence is the
 * configured outcome, not a failure.
 */
export async function notifyRoutes(
  tx: Exec,
  accountId: string,
  eventType: EventType,
  input: NotifyInput,
): Promise<number> {
  const { unlessTold } = input;
  const routes = await tx
    .select({ userId: notificationRoutes.userId, eventType: notificationRoutes.eventType })
    .from(notificationRoutes)
    .where(
      and(
        eq(notificationRoutes.accountId, accountId),
        inArray(notificationRoutes.eventType, unlessTold ? [eventType, unlessTold] : [eventType]),
      ),
    );
  const told = new Set(routes.filter((r) => r.eventType === unlessTold).map((r) => r.userId));
  const routed = routes.filter((r) => r.eventType === eventType && !told.has(r.userId));

  // You don't get told about the thing you just did.
  const recipients = [
    ...new Set(
      routed.map((r) => r.userId).filter((id) => id !== (input.actorUserId ?? null)),
    ),
  ];
  if (recipients.length === 0) return 0;

  return createNotifications(
    tx,
    recipients.map((recipientUserId) => ({
      accountId,
      recipientUserId,
      category: categoryForType(eventType),
      type: eventType,
      title: input.title,
      body: input.body ?? null,
      href: input.href ?? null,
      actorUserId: input.actorUserId ?? null,
      entityType: input.entity?.type ?? null,
      entityId: input.entity?.id ?? null,
      dedupeKey: input.onceKey ? `${input.onceKey}:${recipientUserId}` : null,
    })),
  );
}

// ── Reader side (always self-scoped) ────────────────────────────────────────

/** Unread, unarchived, for this user in this brand — served by the partial index. */
export async function unreadCount(): Promise<number> {
  const who = await self();
  if (!who) return 0;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(notifications)
    .where(
      and(
        mine(who.userId, who.accountId),
        isNull(notifications.readAt),
        isNull(notifications.archivedAt),
      ),
    );
  return row?.n ?? 0;
}

/**
 * The bell's popover (2026-10-20): EVERY unread item up to `BELL_UNREAD_CAP`
 * (newest first), then the newest READ ones to fill up to
 * `BELL_RECENT_LIMIT` — so what opening the bell marks read is exactly what it
 * listed. Archived rows never show. Two bounded queries (the second only when
 * there is room to fill).
 */
export async function bellNotifications(): Promise<NotificationRow[]> {
  const who = await self();
  if (!who) return [];
  const live = and(mine(who.userId, who.accountId), isNull(notifications.archivedAt));
  const unread = await db
    .select(ROW)
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    .where(and(live, isNull(notifications.readAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(BELL_UNREAD_CAP);
  const room = BELL_RECENT_LIMIT - unread.length;
  if (room <= 0) return unread;
  const read = await db
    .select(ROW)
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.actorUserId))
    .where(and(live, isNotNull(notifications.readAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(room);
  return [...unread, ...read].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export type NotificationTab = "all" | "unread" | "archived";

export interface NotificationListResult {
  rows: NotificationRow[];
  total: number;
  page: number;
  pageSize: number;
  /** Unread in the CURRENT tab's scope — drives the "Mark all read" affordance. */
  unread: number;
}

/**
 * The /notifications list — server-paginated, never an unbounded read.
 *
 * Archived rows are hidden from All and Unread and fully searchable in
 * Archived: "clear" is a move, not a delete, so the row has to remain findable.
 */
export async function listNotifications(opts: {
  tab: NotificationTab;
  categories?: string[];
  q?: string;
  page?: number;
}): Promise<NotificationListResult> {
  const pageSize = NOTIFICATIONS_PAGE_SIZE;
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const who = await self();
  if (!who) return { rows: [], total: 0, page, pageSize, unread: 0 };

  const filters = [mine(who.userId, who.accountId)];
  if (opts.tab === "archived") filters.push(isNotNull(notifications.archivedAt));
  else filters.push(isNull(notifications.archivedAt));
  if (opts.tab === "unread") filters.push(isNull(notifications.readAt));
  if (opts.categories && opts.categories.length > 0) {
    filters.push(inArray(notifications.category, opts.categories));
  }
  const q = opts.q?.trim();
  if (q) {
    const like = `%${q}%`;
    // Titles carry Unicode ISOLATES around names (lib/bidi.ts, 2026-10-20):
    // match against the title WITHOUT them, or "Sara mentioned" would never
    // find "\u2068Sara\u2069 mentioned".
    filters.push(
      or(
        sql`translate(${notifications.title}, ${BIDI_ISOLATES}, '') ILIKE ${like}`,
        ilike(notifications.body, like),
      )!,
    );
  }
  const where = and(...filters);

  const [rows, [count], [unread]] = await Promise.all([
    db
      .select(ROW)
      .from(notifications)
      .leftJoin(users, eq(users.id, notifications.actorUserId))
      .where(where)
      .orderBy(desc(notifications.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(where),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(
          mine(who.userId, who.accountId),
          isNull(notifications.readAt),
          isNull(notifications.archivedAt),
        ),
      ),
  ]);

  return {
    rows,
    total: count?.n ?? 0,
    page,
    pageSize,
    unread: unread?.n ?? 0,
  };
}

// ── Routing config ──────────────────────────────────────────────────────────

/** Every configured route in the active brand, as eventType → user ids. */
export async function routeRecipients(): Promise<Record<string, string[]>> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      eventType: notificationRoutes.eventType,
      userId: notificationRoutes.userId,
    })
    .from(notificationRoutes)
    .where(eq(notificationRoutes.accountId, acct));
  const out: Record<string, string[]> = {};
  for (const r of rows) (out[r.eventType] ??= []).push(r.userId);
  return out;
}

export interface BrandMember {
  id: string;
  name: string;
  email: string;
  role: string;
  avatarUrl: string | null;
}

/**
 * Everyone who can SEE the active brand, and is therefore routable in it:
 * admins (always all-brands), all-brands users, and the members listed in
 * `user_accounts`. Mirrors `lib/account-access.ts` — membership says WHERE.
 */
export async function brandMembers(): Promise<BrandMember[]> {
  const acct = await getActiveAccountId();
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(
      and(
        // Someone who can't sign in isn't routable or mentionable (D4).
        isNull(users.deactivatedAt),
        isNull(users.removedAt),
        or(
          eq(users.role, "admin"),
          eq(users.allAccounts, true),
          inArray(
            users.id,
            db
              .select({ id: userAccounts.userId })
              .from(userAccounts)
              .where(eq(userAccounts.accountId, acct)),
          ),
        ),
      ),
    )
    .orderBy(users.name);
}

/** A member as "Who is told" shows them: the events whose page is closed to them. */
export interface RoutableMember {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  closed: EventType[];
}

export async function routableMembers(): Promise<RoutableMember[]> {
  const members = await brandMembers();
  if (members.length === 0) return [];
  const holders = await db
    .select({ id: users.id, role: users.role, permissions: users.permissions })
    .from(users)
    .where(inArray(users.id, members.map((m) => m.id)));
  const holder = new Map(holders.map((h) => [h.id, h]));
  return members.map(({ id, name, email, avatarUrl }) => ({
    id,
    name,
    email,
    avatarUrl,
    closed: EVENT_TYPES.filter(
      (e) => {
        const who = holder.get(id);
        return !who || !passes(pathGate(e.page), (p) => can(who, p));
      },
    ).map((e) => e.key),
  }));
}

/** One person, one event, on or off. */
export async function setRoute(
  accountId: string,
  eventType: EventType,
  userId: string,
  on: boolean,
): Promise<void> {
  if (on) {
    await db.insert(notificationRoutes).values({ accountId, eventType, userId }).onConflictDoNothing();
    return;
  }
  await db
    .delete(notificationRoutes)
    .where(
      and(
        eq(notificationRoutes.accountId, accountId),
        eq(notificationRoutes.eventType, eventType),
        eq(notificationRoutes.userId, userId),
      ),
    );
}
