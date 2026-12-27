import { and, asc, desc, eq, exists, ilike, inArray, lt, notInArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { auditEvents, campaigns, parentCampaigns, users } from "@/db/schema";
import { BUSINESS_TZ, shiftIso, type DateRangeValue } from "@/lib/date-presets";
import { adSetPath, campaignPath } from "@/lib/campaign";
import type { AuditAction, AuditEntityType } from "@/lib/audit";
import { getActiveAccountId } from "@/lib/tenant";

/** What the log can be narrowed by, whatever the category. */
export interface AuditScope {
  actorUserId?: string;
  /** Business days (KSA), both included. */
  range?: DateRangeValue | null;
  /** Part of the name of the thing the line is about. */
  q?: string;
}

export interface AuditFeedFilters extends AuditScope {
  category?: AuditEntityType;
  /** Cursor: only events strictly before this id. */
  beforeId?: number;
  /** Max rows. Hard-capped to avoid runaway lists. */
  limit?: number;
}

/**
 * Coming and going is noise in a log of changes (2026-12-25, list 3.6): these
 * two show only when "Sign-ins" is chosen. A FAILED sign-in always shows.
 */
const ROUTINE_AUTH: AuditAction[] = ["auth.signin", "auth.signout"];

const dayStart = (day: string) => sql`(${day}::date)::timestamp AT TIME ZONE ${sql.raw(`'${BUSINESS_TZ}'`)}`;

function scopeConds(acct: string, scope: AuditScope): SQL[] {
  const conds: SQL[] = [eq(auditEvents.accountId, acct)];
  if (scope.actorUserId) conds.push(eq(auditEvents.actorUserId, scope.actorUserId));
  if (scope.range) {
    conds.push(sql`${auditEvents.at} >= ${dayStart(scope.range.from)}`);
    conds.push(sql`${auditEvents.at} < ${dayStart(shiftIso(scope.range.to, 1))}`);
  }
  if (scope.q) conds.push(ilike(auditEvents.entityLabel, `%${scope.q.replace(/[\\%_]/g, "\\$&")}%`));
  return conds;
}

export interface AuditFeedRow {
  id: number;
  at: Date;
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  meta: Record<string, unknown> | null;
  actor: { id: string; name: string; email: string; avatarUrl: string | null } | null;
  /**
   * Where the entry's campaign or ad set lives TODAY (2026-11) — resolved from
   * the row's id, not from the label stored when the entry was written, so a
   * rename doesn't leave a dead link and a deleted one has none. NULL for
   * every other kind of entry (the feed derives those from the label).
   */
  livePath: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The current page of every campaign / ad set a page of entries names, by
 * `<entityType>:<entityId>` — two PK lookups for the whole page, each scoped
 * to the brand. `entity_id` is free text, so only uuid-shaped ids are asked.
 */
async function livePaths(
  acct: string,
  rows: ReadonlyArray<{ entityType: string; entityId: string | null }>,
): Promise<Map<string, string>> {
  const idsOf = (type: string) => [
    ...new Set(
      rows
        .filter((r) => r.entityType === type && r.entityId !== null && UUID.test(r.entityId))
        .map((r) => r.entityId as string),
    ),
  ];
  const adSetIds = idsOf("campaign");
  const parentIds = idsOf("parent_campaign");
  const [adSets, parents] = await Promise.all([
    adSetIds.length > 0
      ? db
          .select({ id: campaigns.id, name: campaigns.name })
          .from(campaigns)
          .where(and(eq(campaigns.accountId, acct), inArray(campaigns.id, adSetIds)))
      : [],
    parentIds.length > 0
      ? db
          .select({
            id: parentCampaigns.id,
            name: parentCampaigns.name,
            network: parentCampaigns.network,
          })
          .from(parentCampaigns)
          .where(and(eq(parentCampaigns.accountId, acct), inArray(parentCampaigns.id, parentIds)))
      : [],
  ]);
  const out = new Map<string, string>();
  for (const a of adSets) out.set(`campaign:${a.id}`, adSetPath(a.name));
  for (const p of parents) out.set(`parent_campaign:${p.id}`, campaignPath(p.network, p.name));
  return out;
}

/** One page of the log, newest first. */
export async function listAuditEvents(filters: AuditFeedFilters = {}): Promise<AuditFeedRow[]> {
  return readEvents(filters, Math.min(Math.max(filters.limit ?? 100, 1), 500));
}

/** The most lines one CSV holds. */
export const AUDIT_EXPORT_CAP = 10_000;

/** Every line of the filtered log for the CSV; one past the cap says there were more. */
export async function auditEventsForExport(
  filters: Omit<AuditFeedFilters, "limit" | "beforeId">,
): Promise<AuditFeedRow[]> {
  return readEvents(filters, AUDIT_EXPORT_CAP + 1, false);
}

async function readEvents(
  filters: AuditFeedFilters,
  limit: number,
  withPaths = true,
): Promise<AuditFeedRow[]> {
  const acct = await getActiveAccountId();
  const conds = scopeConds(acct, filters);
  if (filters.category) conds.push(eq(auditEvents.entityType, filters.category));
  if (filters.category !== "auth") conds.push(notInArray(auditEvents.action, ROUTINE_AUTH));
  if (filters.beforeId !== undefined) {
    conds.push(lt(auditEvents.id, filters.beforeId));
  }

  const rows = await db
    .select({
      id: auditEvents.id,
      at: auditEvents.at,
      action: auditEvents.action,
      entityType: auditEvents.entityType,
      entityId: auditEvents.entityId,
      entityLabel: auditEvents.entityLabel,
      meta: auditEvents.meta,
      actorId: users.id,
      actorName: users.name,
      actorEmail: users.email,
      actorAvatarUrl: users.avatarUrl,
    })
    .from(auditEvents)
    .leftJoin(users, eq(users.id, auditEvents.actorUserId))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(desc(auditEvents.id))
    .limit(limit);

  const paths = withPaths ? await livePaths(acct, rows) : new Map<string, string>();

  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    action: r.action as AuditAction,
    entityType: r.entityType,
    entityId: r.entityId,
    entityLabel: r.entityLabel,
    meta: (r.meta as Record<string, unknown> | null) ?? null,
    livePath: paths.get(`${r.entityType}:${r.entityId}`) ?? null,
    actor: r.actorId
      ? {
          id: r.actorId,
          name: r.actorName ?? "",
          email: r.actorEmail ?? "",
          avatarUrl: r.actorAvatarUrl ?? null,
        }
      : null,
  }));
}

/** How many lines each category holds under the same person, days and search. */
export async function auditCategoryCounts(
  scope: AuditScope = {},
): Promise<Array<{ category: string; count: number; routine: number }>> {
  const acct = await getActiveAccountId();
  return db
    .select({
      category: auditEvents.entityType,
      count: sql<number>`count(*)::int`,
      /** Of those, the sign-ins and sign-outs the open log leaves out. */
      routine: sql<number>`count(*) FILTER (WHERE ${inArray(auditEvents.action, ROUTINE_AUTH)})::int`,
    })
    .from(auditEvents)
    .where(and(...scopeConds(acct, scope)))
    .groupBy(auditEvents.entityType);
}

/** Signed in and failed, and how many people did something else, under the same person, days and search. */
export async function auditTotals(
  scope: AuditScope = {},
): Promise<{ people: number; signedIn: number; failed: number }> {
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({
      people: sql<number>`count(DISTINCT ${auditEvents.actorUserId}) FILTER (WHERE ${notInArray(auditEvents.action, ROUTINE_AUTH)})::int`,
      signedIn: sql<number>`count(*) FILTER (WHERE ${auditEvents.action} = 'auth.signin')::int`,
      failed: sql<number>`count(*) FILTER (WHERE ${auditEvents.action} = 'auth.signin_failed')::int`,
    })
    .from(auditEvents)
    .where(and(...scopeConds(acct, scope)));
  return row ?? { people: 0, signedIn: 0, failed: 0 };
}

/** Lines per person as the list would show them, most first; whoever is chosen, everyone stays listed. */
export async function auditPersonCounts(
  filters: Pick<AuditFeedFilters, "range" | "q" | "category"> = {},
): Promise<Array<{ id: string; name: string; email: string; avatarUrl: string | null; count: number }>> {
  const acct = await getActiveAccountId();
  const conds = scopeConds(acct, { range: filters.range, q: filters.q });
  if (filters.category) conds.push(eq(auditEvents.entityType, filters.category));
  if (filters.category !== "auth") conds.push(notInArray(auditEvents.action, ROUTINE_AUTH));
  const count = sql<number>`count(*)::int`;
  return db
    .select({ id: users.id, name: users.name, email: users.email, avatarUrl: users.avatarUrl, count })
    .from(auditEvents)
    .innerJoin(users, eq(users.id, auditEvents.actorUserId))
    .where(and(...conds))
    .groupBy(users.id)
    .orderBy(desc(count), asc(users.name));
}

/** Everyone with a line in this brand's log, people who left included. */
export async function auditActors(): Promise<Array<{ id: string; name: string; email: string }>> {
  const acct = await getActiveAccountId();
  return db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(
      exists(
        db
          .select({ one: sql`1` })
          .from(auditEvents)
          .where(and(eq(auditEvents.accountId, acct), eq(auditEvents.actorUserId, users.id))),
      ),
    )
    .orderBy(asc(users.name));
}
