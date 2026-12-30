import { and, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import * as s from "@/db/schema";
import { DEFAULT_ROUTED_EVENTS } from "@/lib/notifications";
import type { BrandCopy, BrandDeletionSummary, BrandSetupStep } from "@/lib/brand-setup";

/**
 * A whole BRAND (Admin → Brands, 2026-12-25): when it last heard from its
 * store and its ads, what a new one still misses, what one brand can start
 * from another, and what goes when one is deleted.
 */

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface BrandActivity {
  /** Linked to a Salla store: orders arrive on their own. */
  salla: boolean;
  /** Its nightly catch-up failed. */
  sallaFailed: boolean;
  /** The newest order heard of: the feed's moment, else the newest order day. */
  lastOrderAt: string | null;
  lastAdsUploadAt: string | null;
}

/** `ids` are brands the caller has already checked the viewer may open. */
export async function brandActivity(ids: readonly string[]): Promise<Map<string, BrandActivity>> {
  if (ids.length === 0) return new Map();
  const list = [...ids];
  const [links, orders, uploads] = await Promise.all([
    db
      .select({
        id: s.storeConnections.accountId,
        at: s.storeConnections.lastEventAt,
        error: s.storeConnections.lastPullError,
      })
      .from(s.storeConnections)
      .where(inArray(s.storeConnections.accountId, list)),
    db
      .select({ id: s.storeOrders.accountId, day: max(s.storeOrders.orderDate) })
      .from(s.storeOrders)
      .where(inArray(s.storeOrders.accountId, list))
      .groupBy(s.storeOrders.accountId),
    db
      .select({ id: s.uploadBatches.accountId, at: max(s.uploadBatches.uploadedAt) })
      .from(s.uploadBatches)
      .where(and(inArray(s.uploadBatches.accountId, list), eq(s.uploadBatches.status, "active")))
      .groupBy(s.uploadBatches.accountId),
  ]);
  const link = new Map(links.map((l) => [l.id, l]));
  const day = new Map(orders.map((o) => [o.id, o.day]));
  const upload = new Map(uploads.map((u) => [u.id, u.at]));
  return new Map(
    list.map((id) => {
      const l = link.get(id);
      return [
        id,
        {
          salla: !!l,
          sallaFailed: !!l?.error,
          lastOrderAt: l?.at?.toISOString() ?? day.get(id) ?? null,
          lastAdsUploadAt: upload.get(id)?.toISOString() ?? null,
        },
      ];
    }),
  );
}

/** What a brand has never had yet — one EXISTS each, so a full brand costs nothing. */
export async function brandMissingSteps(acct: string): Promise<BrandSetupStep[]> {
  const has = (table: PgTable & { accountId: typeof s.products.accountId }) =>
    sql<boolean>`EXISTS (SELECT 1 FROM ${table} WHERE ${table.accountId} = ${acct})`;
  const [row] = await db
    .select({
      orders: has(s.storeOrders as never),
      product: sql<boolean>`(${has(s.storeProducts as never)} OR ${has(s.products as never)})`,
      costs: has(s.storeProductCosts as never),
      ads: has(s.uploadBatches as never),
      budget: sql<boolean>`(${has(s.budgetAllocations as never)} OR ${has(s.budgetPlanDays as never)})`,
    })
    .from(sql`(SELECT 1) AS one`);
  if (!row) return [];
  const order: BrandSetupStep[] = ["orders", "product", "costs", "ads", "budget"];
  return order.filter((step) => !row[step]);
}

// ── Starting from another brand ─────────────────────────────────────────────

/** Column names another brand has and `acct` doesn't: a header it already knows is never added again. */
const missingFrom = (acct: string) => sql`
  NOT EXISTS (
    SELECT 1 FROM ${s.platformFieldMappings} mine
    WHERE mine.account_id = ${acct}
      AND mine.platform = ${s.platformFieldMappings.platform}
      AND lower(mine.header_name) = lower(${s.platformFieldMappings.headerName})
  )`;

/** How many column names each of `from` could give `acct`. */
export async function missingColumnNames(
  acct: string,
  from: readonly string[],
): Promise<Map<string, number>> {
  if (from.length === 0) return new Map();
  const rows = await db
    .select({ id: s.platformFieldMappings.accountId, n: sql<number>`count(*)::int` })
    .from(s.platformFieldMappings)
    .where(and(inArray(s.platformFieldMappings.accountId, [...from]), missingFrom(acct)))
    .groupBy(s.platformFieldMappings.accountId);
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** Add `from`'s column names that `to` doesn't have, after its own. Returns how many. */
export async function copyColumnNames(
  exec: Exec,
  from: string,
  to: string,
  userId: string,
): Promise<number> {
  const m = s.platformFieldMappings;
  const [names, tops] = [
    await exec
      .select({ platform: m.platform, internalField: m.internalField, headerName: m.headerName, priority: m.priority })
      .from(m)
      .where(and(eq(m.accountId, from), missingFrom(to)))
      .orderBy(m.platform, m.priority),
    await exec.select({ platform: m.platform, top: max(m.priority) }).from(m).where(eq(m.accountId, to)).groupBy(m.platform),
  ];
  if (names.length === 0) return 0;
  const next = new Map(tops.map((t) => [t.platform, (t.top ?? -1) + 1]));
  const rows = await exec
    .insert(m)
    .values(
      names.map((n) => {
        const priority = next.get(n.platform) ?? 0;
        next.set(n.platform, priority + 1);
        return { ...n, priority, accountId: to, createdByUserId: userId };
      }),
    )
    .onConflictDoNothing()
    .returning({ id: m.id });
  return rows.length;
}

/**
 * A new brand starts from another: column names, rate rules, the active
 * window and the two rates — never its products, ads or orders.
 */
export async function copyBrandSettings(
  tx: Exec,
  from: string,
  to: string,
  userId: string,
): Promise<BrandCopy> {
  const [source] = await tx
    .select({
      statusWindowHours: s.accounts.statusWindowHours,
      usdToSarRate: s.accounts.usdToSarRate,
      deliveryRate: s.accounts.deliveryRate,
    })
    .from(s.accounts)
    .where(eq(s.accounts.id, from));
  if (source) await tx.update(s.accounts).set(source).where(eq(s.accounts.id, to));
  const rule = (t: typeof s.ratingRules | typeof s.platformRatingRules) => ({
    minSpend: t.minSpend,
    goodRoas: t.goodRoas,
    decentRoas: t.decentRoas,
  });
  const base = await tx.select(rule(s.ratingRules)).from(s.ratingRules).where(eq(s.ratingRules.accountId, from));
  if (base.length > 0) {
    await tx.insert(s.ratingRules).values(base.map((r) => ({ ...r, accountId: to, updatedByUserId: userId })));
  }
  const own = await tx
    .select({ platform: s.platformRatingRules.platform, ...rule(s.platformRatingRules) })
    .from(s.platformRatingRules)
    .where(eq(s.platformRatingRules.accountId, from));
  if (own.length > 0) {
    await tx.insert(s.platformRatingRules).values(own.map((r) => ({ ...r, accountId: to, updatedByUserId: userId })));
  }
  return { columnNames: await copyColumnNames(tx, from, to, userId) };
}

/** A new brand's admins hear about what goes wrong or moves its plan (list 4.8). */
export async function routeDefaultsToAdmins(tx: Exec, acct: string): Promise<void> {
  const admins = await tx
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(eq(s.users.role, "admin"), isNull(s.users.removedAt), isNull(s.users.deactivatedAt)));
  if (admins.length === 0) return;
  await tx
    .insert(s.notificationRoutes)
    .values(admins.flatMap((a) => DEFAULT_ROUTED_EVENTS.map((eventType) => ({ accountId: acct, eventType, userId: a.id }))))
    .onConflictDoNothing();
}

// ── Deleting a brand ────────────────────────────────────────────────────────

/** What an admin reads before typing the name. */
export async function brandDeletionSummary(acct: string): Promise<BrandDeletionSummary> {
  const count = (t: PgTable & { accountId: typeof s.products.accountId }) =>
    sql<number>`(SELECT count(*)::int FROM ${t} WHERE ${t.accountId} = ${acct})`;
  const [row] = await db
    .select({
      creatives: count(s.creatives as never),
      campaigns: count(s.parentCampaigns as never),
      adRecords: count(s.performanceRecords as never),
      spend: sql<string>`(SELECT COALESCE(sum(spend), 0) FROM ${s.performanceRecords} WHERE account_id = ${acct})`,
      orders: count(s.storeOrders as never),
      budgetMonths: sql<number>`(SELECT count(*)::int FROM (
        SELECT month FROM ${s.budgetAllocations} WHERE account_id = ${acct}
        UNION SELECT month FROM ${s.budgetTargets} WHERE account_id = ${acct}) planned)`,
      pricingSetups: count(s.psVersions as never),
      comments: count(s.comments as never),
      salla: sql<boolean>`EXISTS (SELECT 1 FROM ${s.storeConnections} WHERE account_id = ${acct})`,
    })
    .from(sql`(SELECT 1) AS one`);
  return { ...row!, spend: Number(row!.spend) };
}

/**
 * Everything a brand owns, CHILDREN FIRST — the fifth sanctioned exit from
 * `performance_records` (CLAUDE.md), and the only one that ends a brand.
 * `tests/db/brand-admin.test.ts` fails when a table with an `account_id` is
 * missing here.
 */
export const BRAND_TABLES = [
  s.auditEventEntities,
  s.auditEvents,
  s.commentReactions,
  s.commentReads,
  s.comments,
  s.notifications,
  s.notificationRoutes,
  s.performanceRecords,
  s.exclusionRules,
  s.campaignBudgetObservations,
  s.uploadValidationSessions,
  s.uploadBatches,
  s.campaigns,
  s.parentCampaigns,
  s.creativePlatformOverrides,
  s.creatives,
  s.landingPages,
  s.angles,
  s.storeProductAdLinks,
  s.products,
  s.storeProductCosts,
  s.storeProductSkus,
  s.storeProducts,
  s.storeOrderItems,
  s.storeOrders,
  s.storeUploadBatches,
  s.storeConnectorEvents,
  s.storeConnections,
  s.storeChannelMappings,
  s.storeSourceMappings,
  s.storeOrderFields,
  s.budgetExtraCosts,
  s.budgetPlanRevisions,
  s.budgetPlanDays,
  s.budgetDayWeights,
  s.budgetTargets,
  s.budgetAllocations,
  s.reportLinks,
  s.reportVersions,
  s.reports,
  s.psTrials,
  s.psLivePeriods,
  s.psUserState,
  s.psVersions,
  s.ratingRules,
  s.platformRatingRules,
  s.platformFieldMappings,
  s.summaryViews,
  s.userFilterPrefs,
  s.userTablePrefs,
  s.userCanvasPrefs,
  s.userAccounts,
] as const;

/**
 * Delete a brand and everything in it. Null when it is gone already, or the
 * last one left (the app has nowhere to stand without a brand).
 */
export async function deleteBrand(tx: Exec, acct: string): Promise<{ logoUrl: string | null } | null> {
  // Nobody uploads into it, or links it, while it goes.
  const [row] = await tx.select({ logoUrl: s.accounts.logoUrl }).from(s.accounts).where(eq(s.accounts.id, acct)).for("update");
  if (!row) return null;
  const [other] = await tx.select({ id: s.accounts.id }).from(s.accounts).where(ne(s.accounts.id, acct)).limit(1);
  if (!other) return null;
  for (const table of BRAND_TABLES) await tx.delete(table).where(eq(table.accountId, acct));
  await tx.delete(s.accounts).where(eq(s.accounts.id, acct));
  return row;
}
