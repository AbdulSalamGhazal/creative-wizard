import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  auditEvents,
  campaigns,
  parentCampaigns,
  commentMentions,
  commentReactions,
  comments,
  creatives,
  landingPages,
  psVersions,
  users,
  reports,
} from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import {
  COMMENT_THREAD_LIMIT,
  REACTION_TOOLTIP_NAMES,
  anchorPathFor,
  monthAnchorLabel,
  type CommentAnchorType,
  type CommentReactionTally,
} from "@/lib/comments";
import { auth, can, type SessionUser } from "@/lib/auth";
import { viewAnchorRefused } from "@/lib/page-gates";

/** `db` or an open transaction — writers always pass their own `tx`. */
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Comment reads. Every one is account-scoped, like every other tenant query;
 * `anchor_id` has no FK, so the WRITE side re-validates the anchor against the
 * active account (see app/actions/comments.ts) and the read side simply never
 * crosses brands.
 */

export interface CommentRow {
  id: string;
  parentId: string | null;
  authorUserId: string | null;
  /** Null when the author's account is gone — rendered "Former member". */
  authorName: string | null;
  /** The author's profile photo, or null → initials. */
  authorAvatarUrl: string | null;
  body: string;
  viewQuery: string | null;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  /** Explicitly mentioned users, for highlighting and for the reply set. */
  mentions: Array<{ userId: string; name: string | null }>;
  /** Reaction tallies, aggregated per kind — never a query per comment. */
  reactions: CommentReactionTally[];
}

/**
 * One anchor's conversation: the newest `COMMENT_THREAD_LIMIT` top-level
 * comments and every reply under them, oldest-first within each thread.
 *
 * FOUR bounded queries — the thread ids, the comments, the mentions and the
 * reactions — never a query per thread or per comment (`lib/db.ts` is
 * `max: 1`, so fewer queries is the only lever).
 */
export async function listComments(
  anchorType: CommentAnchorType,
  anchorId: string,
): Promise<CommentRow[]> {
  const acct = await getActiveAccountId();
  const anchored = and(
    eq(comments.accountId, acct),
    eq(comments.anchorType, anchorType),
    eq(comments.anchorId, anchorId),
  );

  const roots = await db
    .select({ id: comments.id })
    .from(comments)
    .where(and(anchored, isNull(comments.parentId)))
    .orderBy(desc(comments.createdAt))
    .limit(COMMENT_THREAD_LIMIT);
  if (roots.length === 0) return [];

  const rootIds = roots.map((r) => r.id);
  const rows = await db
    .select({
      id: comments.id,
      parentId: comments.parentId,
      authorUserId: comments.authorUserId,
      authorName: users.name,
      authorAvatarUrl: users.avatarUrl,
      body: comments.body,
      viewQuery: comments.viewQuery,
      editedAt: comments.editedAt,
      deletedAt: comments.deletedAt,
      createdAt: comments.createdAt,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.authorUserId))
    .where(
      and(
        anchored,
        or(inArray(comments.id, rootIds), inArray(comments.parentId, rootIds)),
      ),
    )
    .orderBy(asc(comments.createdAt));

  const mentionRows = await db
    .select({
      commentId: commentMentions.commentId,
      userId: commentMentions.userId,
      name: users.name,
    })
    .from(commentMentions)
    .leftJoin(users, eq(users.id, commentMentions.userId))
    .where(
      inArray(
        commentMentions.commentId,
        rows.map((r) => r.id),
      ),
    );

  const byComment = new Map<string, Array<{ userId: string; name: string | null }>>();
  for (const m of mentionRows) {
    const list = byComment.get(m.commentId) ?? [];
    list.push({ userId: m.userId, name: m.name });
    byComment.set(m.commentId, list);
  }

  const reactions = await reactionsFor(
    rows.map((r) => r.id),
    acct,
  );

  return rows.map((r) => ({
    ...r,
    mentions: byComment.get(r.id) ?? [],
    // A soft-deleted comment shows NO reactions — the body is gone, so a row
    // of pills under "Comment deleted" would be reacting to nothing.
    reactions: r.deletedAt === null ? (reactions.get(r.id) ?? []) : [],
  }));
}

/**
 * Reaction tallies for a set of comments, grouped per kind: ONE query, however
 * many comments and reactors there are. `mine` is resolved from the SESSION
 * user here rather than taken from the caller, so a client cannot ask whose
 * reaction it is seeing.
 *
 * Names are capped at `REACTION_TOOLTIP_NAMES` for the tooltip — a pill with 40
 * reactors has no business shipping 40 names to the browser, and the count is
 * what the UI actually renders.
 */
export async function reactionsFor(
  commentIds: string[],
  accountId: string,
): Promise<Map<string, CommentReactionTally[]>> {
  const out = new Map<string, CommentReactionTally[]>();
  if (commentIds.length === 0) return out;
  const me = await auth();

  const rows = await db
    .select({
      commentId: commentReactions.commentId,
      kind: commentReactions.kind,
      userId: commentReactions.userId,
      name: users.name,
      createdAt: commentReactions.createdAt,
    })
    .from(commentReactions)
    .leftJoin(users, eq(users.id, commentReactions.userId))
    .where(
      and(
        eq(commentReactions.accountId, accountId),
        inArray(commentReactions.commentId, commentIds),
      ),
    )
    .orderBy(asc(commentReactions.createdAt));

  for (const row of rows) {
    const list = out.get(row.commentId) ?? [];
    let tally = list.find((t) => t.kind === row.kind);
    if (!tally) {
      tally = { kind: row.kind, count: 0, mine: false, names: [] };
      list.push(tally);
      out.set(row.commentId, list);
    }
    tally.count += 1;
    if (me && row.userId === me.id) tally.mine = true;
    if (tally.names.length < REACTION_TOOLTIP_NAMES && row.name) tally.names.push(row.name);
  }
  return out;
}

/** How many live comments an anchor carries — the header button's badge. */
export async function commentCount(
  anchorType: CommentAnchorType,
  anchorId: string,
): Promise<number> {
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(comments)
    .where(
      and(
        eq(comments.accountId, acct),
        eq(comments.anchorType, anchorType),
        eq(comments.anchorId, anchorId),
        isNull(comments.deletedAt),
      ),
    );
  return row?.n ?? 0;
}

/** One comment, account-scoped. Used by edit/delete and the /go resolver. */
export async function getComment(id: string, accountId: string, exec: Exec = db) {
  const [row] = await exec
    .select({
      id: comments.id,
      accountId: comments.accountId,
      authorUserId: comments.authorUserId,
      anchorType: comments.anchorType,
      anchorId: comments.anchorId,
      viewQuery: comments.viewQuery,
      parentId: comments.parentId,
      body: comments.body,
      deletedAt: comments.deletedAt,
    })
    .from(comments)
    .where(and(eq(comments.id, id), eq(comments.accountId, accountId)))
    .limit(1);
  return row ?? null;
}

/**
 * Everyone already party to a thread: its root author, everyone who replied,
 * and everyone mentioned anywhere in it. TWO queries, both keyed on the root.
 */
export async function threadParticipants(
  exec: Exec,
  accountId: string,
  rootId: string,
): Promise<string[]> {
  const rows = await exec
    .select({ id: comments.id, authorUserId: comments.authorUserId })
    .from(comments)
    .where(
      and(
        eq(comments.accountId, accountId),
        or(eq(comments.id, rootId), eq(comments.parentId, rootId)),
      ),
    );
  if (rows.length === 0) return [];

  const mentioned = await exec
    .select({ userId: commentMentions.userId })
    .from(commentMentions)
    .where(
      inArray(
        commentMentions.commentId,
        rows.map((r) => r.id),
      ),
    );

  return [
    ...new Set(
      [
        ...rows.map((r) => r.authorUserId),
        ...mentioned.map((m) => m.userId),
      ].filter((id): id is string => id !== null),
    ),
  ];
}

/**
 * Everyone who has already commented on this ANCHOR — any thread on it, the
 * authors only (a mention elsewhere on the page is not participation). ONE
 * bounded query, inside the caller's transaction; deleted comments still
 * count, because having said something is not undone by removing it.
 */
export async function anchorParticipants(
  exec: Exec,
  accountId: string,
  anchorType: CommentAnchorType,
  anchorId: string,
): Promise<string[]> {
  const rows = await exec
    .selectDistinct({ authorUserId: comments.authorUserId })
    .from(comments)
    .where(
      and(
        eq(comments.accountId, accountId),
        eq(comments.anchorType, anchorType),
        eq(comments.anchorId, anchorId),
      ),
    );
  return rows
    .map((r) => r.authorUserId)
    .filter((id): id is string => id !== null);
}

/**
 * The CURRENT path of what a comment is about — looked up at click time, which
 * is the whole reason the `/go/comment/[id]` resolver exists: creatives and
 * campaigns are addressed by NAME, and a rename would rot a stored link.
 *
 * Inside a transaction, PASS THE `tx`. Production's pool is ONE connection
 * (`lib/db.ts`): a transaction holds it, so a lookup through the global `db`
 * waits for a connection that never frees — `toggleReaction` hung exactly this
 * way on every creative and campaign comment (2026-10).
 */
export async function resolveAnchorPath(
  anchorType: CommentAnchorType,
  anchorId: string,
  accountId: string,
  exec: Exec = db,
): Promise<{ path: string; label: string } | null> {
  // The path itself comes from `anchorPathFor` — the one builder the Activity
  // feed uses too, so a deep link and a feed header can never disagree.
  // A retired page comment (2026-11-07) has no page to open on — the
  // resolver sends it to "All comments" instead.
  if (anchorType === "view") return null;
  if (anchorType === "budget_month") {
    const path = anchorPathFor("budget_month", anchorId, null);
    return path ? { path, label: monthAnchorLabel(anchorId) } : null;
  }
  if (anchorType === "ps_version") {
    const [row] = await exec
      .select({ name: psVersions.name })
      .from(psVersions)
      .where(and(eq(psVersions.id, anchorId), eq(psVersions.accountId, accountId)))
      .limit(1);
    const path = row ? anchorPathFor("ps_version", anchorId, row.name) : null;
    return row && path ? { path, label: row.name } : null;
  }
  if (anchorType === "report") {
    const [row] = await exec
      .select({ name: reports.name })
      .from(reports)
      .where(and(eq(reports.id, anchorId), eq(reports.accountId, accountId)))
      .limit(1);
    const path = row ? anchorPathFor("report", anchorId, row.name) : null;
    return row && path ? { path, label: row.name } : null;
  }
  if (anchorType === "landing_page") {
    // Addressed by its CODE, labelled by its name.
    const [row] = await exec
      .select({ name: landingPages.name, code: landingPages.code })
      .from(landingPages)
      .where(and(eq(landingPages.id, anchorId), eq(landingPages.accountId, accountId)))
      .limit(1);
    const path = row ? anchorPathFor("landing_page", anchorId, row.code) : null;
    return row && path ? { path, label: row.name } : null;
  }
  if (anchorType === "creative") {
    const [row] = await exec
      .select({ name: creatives.name })
      .from(creatives)
      .where(and(eq(creatives.id, anchorId), eq(creatives.accountId, accountId)))
      .limit(1);
    const path = row ? anchorPathFor("creative", anchorId, row.name) : null;
    return row && path ? { path, label: row.name } : null;
  }
  if (anchorType === "parent_campaign") {
    // A CAMPAIGN — addressed by its network + name.
    const [row] = await exec
      .select({ name: parentCampaigns.name, network: parentCampaigns.network })
      .from(parentCampaigns)
      .where(and(eq(parentCampaigns.id, anchorId), eq(parentCampaigns.accountId, accountId)))
      .limit(1);
    const path = row ? anchorPathFor("parent_campaign", anchorId, row.name, row.network) : null;
    return row && path ? { path, label: row.name } : null;
  }
  // `campaign` — an AD SET, addressed by its full stored name.
  const [row] = await exec
    .select({ name: campaigns.name })
    .from(campaigns)
    .where(and(eq(campaigns.id, anchorId), eq(campaigns.accountId, accountId)))
    .limit(1);
  const path = row ? anchorPathFor("campaign", anchorId, row.name) : null;
  return row && path ? { path, label: row.name } : null;
}

/** Does this anchor exist IN THIS BRAND? The FK the column can't have. */
export async function anchorBelongsToAccount(
  anchorType: CommentAnchorType,
  anchorId: string,
  accountId: string,
): Promise<{ ok: true; label: string } | { ok: false }> {
  const resolved = await resolveAnchorPath(anchorType, anchorId, accountId);
  return resolved ? { ok: true, label: resolved.label } : { ok: false };
}

/**
 * Of `userIds`, the NAMES of those the anchor's page would refuse (2026-11-07):
 * mentioning someone who can't open the page would notify them about a thread
 * they can't read — refused out loud, like a non-member.
 */
export async function mentionsRefusedByAnchor(
  anchorType: CommentAnchorType,
  anchorId: string,
  userIds: readonly string[],
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = await db
    .select({ name: users.name, role: users.role, permissions: users.permissions })
    .from(users)
    .where(inArray(users.id, [...new Set(userIds)]));
  return rows
    .filter((u) => {
      const holder = { role: u.role as SessionUser["role"], permissions: u.permissions };
      return viewAnchorRefused(anchorType, anchorId, (p) => can(holder, p));
    })
    .map((u) => u.name);
}

/** Insert a comment's mention rows. One statement, or none. */
export async function insertMentions(
  tx: Exec,
  commentId: string,
  userIds: string[],
): Promise<void> {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  await tx
    .insert(commentMentions)
    .values(unique.map((userId) => ({ commentId, userId })));
}

/** The user ids currently recorded as mentioned on one comment. */
export async function mentionsOf(exec: Exec, commentId: string): Promise<string[]> {
  const rows = await exec
    .select({ userId: commentMentions.userId })
    .from(commentMentions)
    .where(eq(commentMentions.commentId, commentId));
  return rows.map((r) => r.userId);
}

/**
 * Replace one comment's mention rows with `userIds` — the edit path's writer.
 * Removing a mention removes the ROW (the "@Name" is gone from the body, so
 * nothing should highlight), but it never retracts a notification that was
 * already delivered: you cannot un-tell someone.
 */
export async function replaceMentions(
  exec: Exec,
  commentId: string,
  userIds: string[],
): Promise<void> {
  await exec.delete(commentMentions).where(eq(commentMentions.commentId, commentId));
  await insertMentions(exec, commentId, userIds);
}

/**
 * Who performed the MOST RECENT delete of a comment, from the audit trail.
 *
 * `comments` records THAT a comment was deleted, not who did it — and no
 * column was added for that. The delete action instead writes its audit row
 * INSIDE the delete's own transaction, which makes the audit trail a reliable
 * answer here: a committed delete always has its row, and the latest row wins
 * (delete → restore → someone else deletes = that someone).
 */
export async function lastCommentDeleter(
  exec: Exec,
  commentId: string,
  accountId: string,
): Promise<string | null> {
  const [row] = await exec
    .select({ actorUserId: auditEvents.actorUserId })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.accountId, accountId),
        eq(auditEvents.entityType, "comment"),
        eq(auditEvents.entityId, commentId),
        eq(auditEvents.action, "comment.delete"),
      ),
    )
    .orderBy(desc(auditEvents.id))
    .limit(1);
  return row?.actorUserId ?? null;
}
