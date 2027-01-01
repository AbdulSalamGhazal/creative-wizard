import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * CAMPAIGN BUDGETS (2026-12), against a real database at production pool
 * size (a `db` query inside a transaction would hang the test):
 *  · an upload's budgets are written inside its transaction, read back per
 *    owner, carried forward day to day, and measured against RAW spend;
 *  · rollback takes a batch's budgets with its records; deleting the last
 *    row of an ad set takes its budgets;
 *  · the setup action is brand-scoped, refuses Google ad-set budgets, and
 *    feeds the upload's level map;
 *  · nothing crosses brands.
 */
const USER = "11111111-1111-1111-1111-111111111111";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({ id: USER, role: "admin" })),
  requireAuth: vi.fn(async () => ({ id: USER, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER, role: "admin" })),
  can: vi.fn(() => true),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { campaignBudgetObservations, parentCampaigns } from "@/db/schema";
import {
  attachBudgets,
  budgetChangesPreview,
  budgetLevelsForUpload,
  campaignBudgetView,
  campaignsNeedingBudgetSetup,
  insertBudgetObservations,
} from "@/db/queries/campaign-budget";
import { setCampaignBudgetSetup, deleteCampaign, updateCampaign } from "@/app/actions/campaign";
import { rollbackBatch } from "@/app/actions/rollback";
import {
  portfolioAdSetsUnder,
  portfolioCampaignList,
  portfolioParentCampaignList,
} from "@/db/queries/portfolio";
import { parentKey } from "@/lib/campaign";
import type { BudgetObservationDraft } from "@/csv/budgets";
import {
  BATCH_A,
  CAMPAIGN_1,
  PARENT_1,
  PARENT_2,
  PARENT_B,
  resetAndSeed,
  seedAdSet,
} from "./fixtures";

const RANGE = { from: "2026-01-01", to: "2026-01-03" };

const draft = (over: Partial<BudgetObservationDraft> = {}): BudgetObservationDraft => ({
  network: "meta",
  campaign: "Camp One",
  adsetName: "Broad",
  level: "adset",
  date: "2026-01-01",
  amount: 150,
  ...over,
});

const record = (drafts: BudgetObservationDraft[], batchId: string | null = BATCH_A) =>
  db.transaction((tx) => insertBudgetObservations(tx, ACCOUNT_A, USER, batchId, drafts));

const observationsOf = (parentId: string) =>
  db
    .select()
    .from(campaignBudgetObservations)
    .where(eq(campaignBudgetObservations.parentId, parentId));

beforeEach(async () => {
  await resetAndSeed();
});

describe("recording and reading a budget", () => {
  it("carries the budget forward and measures it against RAW spend", async () => {
    expect(await record([draft()])).toBe(1);
    const view = (await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!;
    expect(view.level).toBe("adset");
    const broad = view.owners.find((o) => o.ownerName === "Broad")!;
    expect(broad.current).toBe(150);
    // 100 + 100 + the EXCLUDED 1000 — a budget is measured against what the
    // platform spent, so exclusions never apply here.
    expect(broad.spend).toBe(1200);
    expect(broad.budget).toBe(450);
    expect(broad.band).toBe("capped");
    expect(view.daily.map((d) => d.budget)).toEqual([150, 150, 150]);
    expect(view.changes).toHaveLength(1);
  });

  it("a daily budget reads only the range; a lifetime one still counts spend to date (audit, 2026-12-05)", async () => {
    await record([draft()]);
    const LATER = { from: "2026-01-02", to: "2026-01-03" };
    const daily = (await campaignBudgetView(PARENT_1, LATER, "2026-01-03"))!;
    const full = (await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!;
    const broad = (v: typeof daily) => v.owners.find((o) => o.ownerName === "Broad")!;
    expect(broad(daily).spend).toBeLessThan(broad(full).spend);
    expect(daily.daily.map((d) => d.date)).toEqual(["2026-01-02", "2026-01-03"]);

    await setCampaignBudgetSetup({ ids: [PARENT_1], budget: { level: "adset", type: "lifetime", endDate: "2026-02-01" } });
    const life = (await campaignBudgetView(PARENT_1, LATER, "2026-01-03"))!;
    expect(broad(life).spend).toBe(broad(full).spend); // 01-01 included
  });

  it("previews only the budgets a file changes", async () => {
    await record([draft()]);
    const preview = await budgetChangesPreview(ACCOUNT_A, [
      draft({ date: "2026-01-02" }), // unchanged → not listed
      draft({ campaign: "Camp Two", date: "2026-01-02", amount: 80 }), // first recording
    ]);
    expect(preview).toEqual([
      expect.objectContaining({ campaign: "Camp Two", amount: 80, previous: null }),
    ]);
    const changed = await budgetChangesPreview(ACCOUNT_A, [draft({ date: "2026-01-02", amount: 300 })]);
    expect(changed).toEqual([expect.objectContaining({ amount: 300, previous: 150 })]);
  });

  it("never records for, or reads, another brand's campaign", async () => {
    // "Camp B" is Account B's: an Account A upload naming it records nothing.
    expect(await record([draft({ campaign: "Camp B" })])).toBe(0);
    expect(await observationsOf(PARENT_B)).toHaveLength(0);
    expect(await campaignBudgetView(PARENT_B, RANGE, "2026-01-03")).toBeNull();
  });

  it("both lists carry the CBO / ABO setup and filter by it", async () => {
    await setCampaignBudgetSetup({
      ids: [PARENT_1],
      budget: { level: "campaign", type: "lifetime", endDate: "2026-02-01" },
    });
    await setCampaignBudgetSetup({
      ids: [PARENT_2],
      budget: { level: "adset", type: "daily", endDate: null },
    });
    const parents = async (budget?: "campaign" | "adset" | "needed" | "set") =>
      (await portfolioParentCampaignList({ ...RANGE, budget })).rows;
    const adSets = async (budget?: "campaign" | "adset" | "needed" | "set") =>
      (await portfolioCampaignList({ ...RANGE, budget })).rows;

    const cbo = { budgetLevel: "campaign", budgetType: "lifetime", budgetEndDate: "2026-02-01" };
    const abo = { budgetLevel: "adset", budgetType: "daily", budgetEndDate: null };
    expect((await parents()).find((r) => r.campaignId === PARENT_1)).toMatchObject(cbo);
    expect((await parents()).find((r) => r.campaignId === PARENT_2)).toMatchObject(abo);
    expect((await adSets()).find((r) => r.parentId === PARENT_1)).toMatchObject(cbo);
    expect((await portfolioAdSetsUnder({ ...RANGE }, [PARENT_1]))[0]).toMatchObject(cbo);

    const ids = (rows: Array<{ parentId: string }>) => new Set(rows.map((r) => r.parentId));
    for (const list of [parents, adSets]) {
      expect(ids(await list("campaign")).has(PARENT_1)).toBe(true);
      expect(ids(await list("campaign")).has(PARENT_2)).toBe(false);
      expect(ids(await list("adset")).has(PARENT_1)).toBe(false);
      expect(ids(await list("set")).has(PARENT_1)).toBe(true);
      expect(ids(await list("needed")).has(PARENT_1)).toBe(false);
    }

    // An incomplete setup (no end date) is "needed" at both levels, whatever it half-says.
    await db
      .update(parentCampaigns)
      .set({ budgetEndDate: null })
      .where(eq(parentCampaigns.id, PARENT_1));
    for (const list of [parents, adSets]) {
      const needed = (await list("needed")).find((r) => r.parentId === PARENT_1);
      expect(needed).toMatchObject({ budgetLevel: null, budgetType: null });
      expect(ids(await list("campaign")).has(PARENT_1)).toBe(false);
    }
  });

  it("lists budget figures on the Campaigns list rows", async () => {
    await record([draft()]);
    const { rows } = await portfolioParentCampaignList({ ...RANGE, includeExcluded: false });
    const withBudget = await attachBudgets(rows, "campaign", RANGE, "2026-01-03");
    const one = withBudget.find((r) => r.campaignId === PARENT_1)!;
    expect(one.budget).toBe(150);
    expect(one.budgetUsed).toBeCloseTo(1200 / 450);
    expect(withBudget.find((r) => r.campaignId === PARENT_2)!.budget).toBeNull();
  });
});

describe("leaving with a batch or an ad set", () => {
  it("rollback removes the batch's budgets", async () => {
    await record([draft()]);
    await record([draft({ date: "2026-01-02", amount: 175 })], null); // a budget with no batch
    expect((await rollbackBatch(BATCH_A)).ok).toBe(true);
    const left = await observationsOf(PARENT_1);
    expect(left.map((o) => Number(o.amount))).toEqual([175]);
  });

  it("deleting an ad set takes its budgets — it had no sibling of its name", async () => {
    await record([draft()]);
    expect((await deleteCampaign(CAMPAIGN_1)).ok).toBe(true);
    expect(await observationsOf(PARENT_1)).toHaveLength(0);
  });

  it("renaming an ad set carries its budget history to the new name", async () => {
    await record([draft()]);
    const res = await updateCampaign({
      id: CAMPAIGN_1,
      adset: "Broad v2",
      platform: "instagram",
      objective: "Sales",
    });
    expect(res.ok).toBe(true);
    // One owner under the new name — no phantom left under the old one.
    expect((await observationsOf(PARENT_1)).map((o) => o.adsetName)).toEqual(["Broad v2"]);
    const view = (await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!;
    expect(view.owners.map((o) => o.ownerName)).toEqual(["Broad v2"]);
    expect(view.owners[0]!.current).toBe(150);
  });

  it("a rename leaves the history with a sibling that still has the old name", async () => {
    await seedAdSet({
      id: "44444444-4444-4444-4444-4444444440f1",
      accountId: ACCOUNT_A,
      campaign: "Camp One",
      adset: "Broad",
      platform: "facebook",
    });
    await record([draft()]);
    const res = await updateCampaign({
      id: CAMPAIGN_1,
      adset: "Broad v2",
      platform: "instagram",
      objective: "Sales",
    });
    expect(res.ok).toBe(true);
    expect((await observationsOf(PARENT_1)).map((o) => o.adsetName)).toEqual(["Broad"]);
  });
});

describe("the setup", () => {
  it("feeds the upload's level map, null while incomplete", async () => {
    await seedAdSet({
      id: "44444444-4444-4444-4444-444444444901",
      accountId: ACCOUNT_A,
      campaign: "No Setup",
      adset: "Broad",
      platform: "instagram",
    });
    const levels = await budgetLevelsForUpload(ACCOUNT_A);
    expect(levels.get(parentKey("meta", "Camp One"))).toBe("adset");
    expect(levels.get(parentKey("meta", "No Setup"))).toBeNull();
    expect(levels.has(parentKey("meta", "Camp B"))).toBe(false);
    expect(await campaignsNeedingBudgetSetup()).toBe(1);
  });

  it("sets many campaigns at once, and only the brand's own", async () => {
    const res = await setCampaignBudgetSetup({
      ids: [PARENT_1, PARENT_2],
      budget: { level: "campaign", type: "lifetime", endDate: "2026-02-01" },
    });
    expect(res).toMatchObject({ ok: true, updated: 2 });
    const [p] = await db.select().from(parentCampaigns).where(eq(parentCampaigns.id, PARENT_2));
    expect(p).toMatchObject({ budgetLevel: "campaign", budgetType: "lifetime", budgetEndDate: "2026-02-01" });

    const foreign = await setCampaignBudgetSetup({
      ids: [PARENT_B],
      budget: { level: "campaign", type: "daily" },
    });
    expect(foreign.ok).toBe(false);
    const [b] = await db
      .select()
      .from(parentCampaigns)
      .where(and(eq(parentCampaigns.id, PARENT_B), eq(parentCampaigns.accountId, ACCOUNT_B)));
    expect(b!.budgetType).toBe("daily");
    expect(b!.budgetLevel).toBe("adset");
  });

  it("a level change starts a new history — switching back never revives the old one (audit, 2026-12-05)", async () => {
    await record([draft()]);
    const there = await setCampaignBudgetSetup({ ids: [PARENT_1], budget: { level: "campaign", type: "daily" } });
    expect(there.ok).toBe(true);
    const back = await setCampaignBudgetSetup({ ids: [PARENT_1], budget: { level: "adset", type: "daily" } });
    expect(back.ok).toBe(true);

    const view = (await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!;
    expect(view.owners.find((o) => o.ownerName === "Broad")!.current).toBeNull();
    expect(view.changes).toEqual([]);
    expect(await observationsOf(PARENT_1)).toHaveLength(1); // still stored

    // The next upload starts the new history.
    await record([draft({ date: "2026-01-02", amount: 90 })]);
    const after = (await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!;
    expect(after.owners.find((o) => o.ownerName === "Broad")!.current).toBe(90);
  });

  it("a type-only change keeps the history", async () => {
    await record([draft()]);
    await setCampaignBudgetSetup({ ids: [PARENT_1], budget: { level: "adset", type: "lifetime", endDate: "2026-02-01" } });
    const [p] = await db.select().from(parentCampaigns).where(eq(parentCampaigns.id, PARENT_1));
    expect(p!.budgetLevelSince).toBeNull();
    expect((await campaignBudgetView(PARENT_1, RANGE, "2026-01-03"))!.owners[0]!.current).toBe(150);
  });

  it("refuses a lifetime budget without its end date, and ad-set budgets on Google", async () => {
    const noEnd = await setCampaignBudgetSetup({
      ids: [PARENT_1],
      budget: { level: "adset", type: "lifetime" },
    });
    expect(noEnd.ok).toBe(false);

    const google = await seedAdSet({
      id: "44444444-4444-4444-4444-444444444902",
      accountId: ACCOUNT_A,
      campaign: "Search",
      adset: "Brand",
      platform: "google",
    });
    const refused = await setCampaignBudgetSetup({
      ids: [google.parentId],
      budget: { level: "adset", type: "daily" },
    });
    expect(refused.ok).toBe(false);
  });
});
