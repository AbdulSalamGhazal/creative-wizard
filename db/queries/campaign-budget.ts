/**
 * Campaign budgets (2026-12) — the query layer. The contract is in
 * docs/decisions/campaigns.md ("Budgets"); the arithmetic is the pure model in
 * lib/campaign-budget-model.ts.
 *
 * Writers: `insertBudgetObservations` (the upload commit, inside its
 * transaction) and `deleteBudgetObservationsForBatch` (rollback). Nothing
 * else writes `campaign_budget_observations`; the campaign's setup is written
 * by the campaign actions (app/actions/campaign.ts).
 */
import { and, asc, eq, gte, inArray, or } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  campaignBudgetObservations,
  campaigns,
  parentCampaigns,
  performanceRecords,
  uploadBatches,
} from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { campaignStatusFor, campaignStatusMap } from "@/db/queries/campaign-status";
import { parentKey, type AdNetwork } from "@/lib/campaign";
import {
  isBudgetSetUp,
  type BudgetLevel,
  type BudgetSetup,
  type BudgetType,
} from "@/lib/campaign-budget";
import {
  buildBudgetModel,
  type BudgetModel,
  type ObservationIn,
  type SpendIn,
} from "@/lib/campaign-budget-model";
import type { BudgetLevels, BudgetObservationDraft } from "@/csv/budgets";
import { sumSpend } from "@/lib/metrics";

type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

const setupOf = (r: {
  budgetLevel: BudgetLevel | null;
  budgetType: BudgetType | null;
  budgetEndDate: string | null;
}): BudgetSetup => ({ level: r.budgetLevel, type: r.budgetType, endDate: r.budgetEndDate });

/**
 * Every campaign of the brand → its budget level, or null while its setup is
 * incomplete. Feeds the upload pipeline's budget check (E070).
 */
export async function budgetLevelsForUpload(acct: string): Promise<BudgetLevels> {
  const rows = await db
    .select({
      network: parentCampaigns.network,
      name: parentCampaigns.name,
      budgetLevel: parentCampaigns.budgetLevel,
      budgetType: parentCampaigns.budgetType,
      budgetEndDate: parentCampaigns.budgetEndDate,
    })
    .from(parentCampaigns)
    .where(eq(parentCampaigns.accountId, acct));
  return new Map(
    rows.map((r) => [
      parentKey(r.network, r.name),
      isBudgetSetUp(setupOf(r)) ? r.budgetLevel : null,
    ]),
  );
}

/** A draft with the budget it replaces — the upload preview's "changes". */
export interface BudgetChangePreview extends BudgetObservationDraft {
  previous: number | null;
}

/**
 * The latest recorded budget of each draft's owner (any date up to the
 * draft's), so the confirm step can say "$200 → $400". Drafts whose budget
 * is unchanged are dropped: the preview lists CHANGES, the first recording
 * of an owner included.
 */
export async function budgetChangesPreview(
  acct: string,
  drafts: readonly BudgetObservationDraft[],
): Promise<BudgetChangePreview[]> {
  if (drafts.length === 0) return [];
  const parents = await db
    .select({ id: parentCampaigns.id, network: parentCampaigns.network, name: parentCampaigns.name })
    .from(parentCampaigns)
    .where(
      and(
        eq(parentCampaigns.accountId, acct),
        inArray(parentCampaigns.name, [...new Set(drafts.map((d) => d.campaign))]),
      ),
    );
  const idByKey = new Map(parents.map((p) => [parentKey(p.network, p.name), p.id]));
  const ids = [...new Set(drafts.flatMap((d) => idByKey.get(parentKey(d.network, d.campaign)) ?? []))];
  const latest = ids.length
    ? await db
        .select({
          parentId: campaignBudgetObservations.parentId,
          adsetName: campaignBudgetObservations.adsetName,
          level: campaignBudgetObservations.level,
          date: campaignBudgetObservations.date,
          amount: campaignBudgetObservations.amount,
        })
        .from(campaignBudgetObservations)
        .where(
          and(
            eq(campaignBudgetObservations.accountId, acct),
            inArray(campaignBudgetObservations.parentId, ids),
          ),
        )
        .orderBy(asc(campaignBudgetObservations.date), asc(campaignBudgetObservations.createdAt))
    : [];
  const out: BudgetChangePreview[] = [];
  for (const d of drafts) {
    const pid = idByKey.get(parentKey(d.network, d.campaign));
    let previous: number | null = null;
    for (const o of latest) {
      if (o.parentId !== pid || o.level !== d.level || (o.adsetName ?? null) !== d.adsetName) continue;
      if (o.date > d.date) break;
      previous = Number(o.amount);
    }
    if (previous !== d.amount) out.push({ ...d, previous });
  }
  return out;
}

/**
 * Record an upload's budgets — inside the commit's transaction (`tx`, never
 * `db`: production's pool is one connection). A campaign deleted since
 * validation simply records nothing for it; its rows are refused elsewhere.
 */
export async function insertBudgetObservations(
  tx: Exec,
  acct: string,
  userId: string,
  batchId: string | null,
  drafts: readonly BudgetObservationDraft[],
): Promise<number> {
  if (drafts.length === 0) return 0;
  const parents = await tx
    .select({ id: parentCampaigns.id, network: parentCampaigns.network, name: parentCampaigns.name })
    .from(parentCampaigns)
    .where(
      and(
        eq(parentCampaigns.accountId, acct),
        inArray(parentCampaigns.name, [...new Set(drafts.map((d) => d.campaign))]),
      ),
    );
  const idByKey = new Map(parents.map((p) => [parentKey(p.network, p.name), p.id]));
  const values = drafts.flatMap((d) => {
    const parentId = idByKey.get(parentKey(d.network, d.campaign));
    return parentId
      ? [
          {
            accountId: acct,
            parentId,
            adsetName: d.adsetName,
            level: d.level,
            date: d.date,
            amount: d.amount.toString(),
            uploadBatchId: batchId,
            recordedByUserId: userId,
          },
        ]
      : [];
  });
  if (values.length === 0) return 0;
  await tx.insert(campaignBudgetObservations).values(values);
  return values.length;
}

/** Rollback: a batch's budgets go with its records (same transaction). */
export async function deleteBudgetObservationsForBatch(
  tx: Exec,
  acct: string,
  batchId: string,
): Promise<void> {
  await tx
    .delete(campaignBudgetObservations)
    .where(
      and(
        eq(campaignBudgetObservations.accountId, acct),
        eq(campaignBudgetObservations.uploadBatchId, batchId),
      ),
    );
}

/**
 * Deleting ONE ad set: its budgets go too — unless a sibling of the same name
 * (Meta's other platform row) still carries them.
 */
export async function deleteAdSetBudgetsIfOrphaned(
  tx: Exec,
  acct: string,
  parentId: string,
  adsetName: string,
): Promise<void> {
  const [sibling] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(
      and(
        eq(campaigns.accountId, acct),
        eq(campaigns.parentId, parentId),
        eq(campaigns.adsetName, adsetName),
      ),
    )
    .limit(1);
  if (sibling) return;
  await tx
    .delete(campaignBudgetObservations)
    .where(
      and(
        eq(campaignBudgetObservations.accountId, acct),
        eq(campaignBudgetObservations.parentId, parentId),
        eq(campaignBudgetObservations.adsetName, adsetName),
      ),
    );
}

/**
 * Renaming an ad set: its budget history follows it. The history is keyed by
 * the ad set's NAME inside its campaign, so a rename that left the rows behind
 * orphaned them under the old name — a phantom owner the campaign's total then
 * counted a second time once the next upload recorded the new name. They stay
 * put only when a sibling of the old name (Meta's other platform row) still
 * carries them. Call it AFTER the ad set's own row is renamed, in its
 * transaction.
 */
export async function moveAdSetBudgetsOnRename(
  tx: Exec,
  acct: string,
  parentId: string,
  from: string,
  to: string,
): Promise<void> {
  if (from === to) return;
  const [sibling] = await tx
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(
      and(
        eq(campaigns.accountId, acct),
        eq(campaigns.parentId, parentId),
        eq(campaigns.adsetName, from),
      ),
    )
    .limit(1);
  if (sibling) return;
  await tx
    .update(campaignBudgetObservations)
    .set({ adsetName: to })
    .where(
      and(
        eq(campaignBudgetObservations.accountId, acct),
        eq(campaignBudgetObservations.parentId, parentId),
        eq(campaignBudgetObservations.adsetName, from),
      ),
    );
}

export interface CampaignBudgetView extends BudgetModel {
  network: AdNetwork;
}

/**
 * Campaigns' budgets, as their pages and the lists show them: the setup,
 * each owner's latest budget and utilization over the range, the daily
 * series and the change log. Only observations at a campaign's CURRENT level
 * are read — a campaign switched from ad-set budgets to CBO starts a new
 * history (the old rows stay stored). Three reads for any number of
 * campaigns; the arithmetic is `buildBudgetModel`, per campaign.
 */
export async function campaignBudgetViews(
  parentIds: readonly string[],
  range: { from?: string; to?: string },
  today: string,
): Promise<Map<string, CampaignBudgetView>> {
  const out = new Map<string, CampaignBudgetView>();
  if (parentIds.length === 0) return out;
  const acct = await getActiveAccountId();
  const ids = [...new Set(parentIds)];
  const [parents, adSetRows, obsRows, spendRows, statuses] = await Promise.all([
    db
      .select({
        id: parentCampaigns.id,
        network: parentCampaigns.network,
        budgetLevel: parentCampaigns.budgetLevel,
        budgetType: parentCampaigns.budgetType,
        budgetEndDate: parentCampaigns.budgetEndDate,
        budgetLevelSince: parentCampaigns.budgetLevelSince,
      })
      .from(parentCampaigns)
      .where(and(eq(parentCampaigns.accountId, acct), inArray(parentCampaigns.id, ids))),
    db
      .select({ id: campaigns.id, parentId: campaigns.parentId, adsetName: campaigns.adsetName })
      .from(campaigns)
      .where(and(eq(campaigns.accountId, acct), inArray(campaigns.parentId, ids))),
    db
      .select({
        parentId: campaignBudgetObservations.parentId,
        level: campaignBudgetObservations.level,
        adsetName: campaignBudgetObservations.adsetName,
        date: campaignBudgetObservations.date,
        amount: campaignBudgetObservations.amount,
        createdAt: campaignBudgetObservations.createdAt,
        fileName: uploadBatches.fileName,
      })
      .from(campaignBudgetObservations)
      .leftJoin(uploadBatches, eq(uploadBatches.id, campaignBudgetObservations.uploadBatchId))
      .where(
        and(
          eq(campaignBudgetObservations.accountId, acct),
          inArray(campaignBudgetObservations.parentId, ids),
        ),
      ),
    // RAW spend — no exclusion filter: the budget is the platform's, and so is
    // what it spent against it (as Budget's actual spend, by decision). Per ad
    // set NAME, so Meta's IG and FB rows of one ad set fold into its budget.
    db
      .select({
        parentId: campaigns.parentId,
        adsetName: campaigns.adsetName,
        date: performanceRecords.date,
        spend: sumSpend,
      })
      .from(performanceRecords)
      .innerJoin(campaigns, eq(campaigns.id, performanceRecords.campaignId))
      .where(
        and(
          eq(performanceRecords.accountId, acct),
          inArray(campaigns.parentId, ids),
          // A DAILY budget reads nothing before the range: its utilization and
          // its line are in-range, and an ad set whose last spend is earlier
          // draws no day either way. A LIFETIME one is spend to date — all of
          // it (audit, 2026-12-05: every list render read all-time spend).
          range.from
            ? or(
                gte(performanceRecords.date, range.from),
                inArray(
                  campaigns.parentId,
                  db
                    .select({ id: parentCampaigns.id })
                    .from(parentCampaigns)
                    .where(
                      and(
                        eq(parentCampaigns.accountId, acct),
                        inArray(parentCampaigns.id, ids),
                        eq(parentCampaigns.budgetType, "lifetime"),
                      ),
                    ),
                ),
              )
            : undefined,
        ),
      )
      .groupBy(campaigns.parentId, campaigns.adsetName, performanceRecords.date),
    // The lists' own status (cached per request — no new scan): only a LIVE
    // ad set's budget is part of the campaign's current one.
    campaignStatusMap(),
  ]);

  for (const p of parents) {
    const setup = setupOf(p);
    const level = setup.level;
    if (level === null) {
      out.set(p.id, {
        network: p.network,
        ...buildBudgetModel({ setup, ownerNames: [], observations: [], spend: [], range, today }),
      });
      continue;
    }
    const owner = (adsetName: string | null) => (level === "campaign" ? "" : (adsetName ?? ""));
    const since = p.budgetLevelSince;
    const observations: ObservationIn[] = obsRows
      .filter(
        (o) =>
          o.parentId === p.id &&
          o.level === level &&
          (level === "campaign" ? o.adsetName === null : o.adsetName !== null) &&
          // A level change starts a new history: switching back never revives
          // the old rows (audit, 2026-12-05).
          (since === null || o.createdAt >= since),
      )
      .map((o) => ({
        ownerName: owner(o.adsetName),
        date: o.date,
        amount: Number(o.amount),
        createdAt: o.createdAt.toISOString(),
        fileName: o.fileName ?? null,
      }));
    const spend: SpendIn[] = spendRows
      .filter((s) => s.parentId === p.id)
      .map((s) => ({ ownerName: owner(s.adsetName), date: s.date, spend: Number(s.spend ?? 0) }));
    const own = adSetRows.filter((a) => a.parentId === p.id);
    const ownerNames = level === "campaign" ? [""] : [...new Set(own.map((a) => a.adsetName))];
    // An ad-set NAME is live when any of its rows is (Meta's IG and FB share it).
    const liveOwners =
      level === "campaign"
        ? undefined
        : new Set(own.filter((a) => campaignStatusFor(statuses, a.id) === "active").map((a) => a.adsetName));
    out.set(p.id, {
      network: p.network,
      ...buildBudgetModel({ setup, ownerNames, observations, spend, range, today, liveOwners }),
    });
  }
  return out;
}

/** One campaign's budget — its page's read (`campaignBudgetViews` of one). */
export async function campaignBudgetView(
  parentId: string,
  range: { from?: string; to?: string },
  today: string,
): Promise<CampaignBudgetView | null> {
  return (await campaignBudgetViews([parentId], range, today)).get(parentId) ?? null;
}

/**
 * The Campaigns and Ad sets lists' Budget / Used columns (2026-12): each row
 * gets its budget figures, read in one batch for the listed campaigns. A
 * campaign row carries its total; an ad-set row its own budget (ad-set
 * level), or its campaign's shared one under CBO (`budgetShared`).
 */
export async function attachBudgets<
  R extends { parentId: string; adsetName: string; budget?: number | null },
>(rows: R[], level: "adset" | "campaign", range: { from: string; to: string }, today: string): Promise<R[]> {
  const views = await campaignBudgetViews(
    rows.map((r) => r.parentId),
    range,
    today,
  );
  return rows.map((r) => {
    const view = views.get(r.parentId);
    if (!view || view.level === null) return r;
    const shared = level === "adset" && view.level === "campaign";
    const fig =
      level === "campaign" || shared
        ? view.total
        : view.owners.find((o) => o.ownerName === r.adsetName);
    if (!fig) return r;
    return {
      ...r,
      budget: fig.current,
      budgetUsed: fig.utilization,
      budgetBand: fig.band,
      budgetSpend: fig.spend,
      budgetBase: fig.budget,
      budgetShared: shared,
    };
  });
}

/** How many of the brand's campaigns still need a budget setup. */
export async function campaignsNeedingBudgetSetup(): Promise<number> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      budgetLevel: parentCampaigns.budgetLevel,
      budgetType: parentCampaigns.budgetType,
      budgetEndDate: parentCampaigns.budgetEndDate,
    })
    .from(parentCampaigns)
    .where(eq(parentCampaigns.accountId, acct));
  return rows.filter((r) => !isBudgetSetUp(setupOf(r))).length;
}
