import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A } from "./config";

/**
 * Editing an exclusion rule (2026-12, Ads list 16.11): the note alone moves no
 * number; a new target releases the old target's rows and hides the new
 * one's, in one transaction, through the same engine — a manual exclusion is
 * never touched. The list shows what each rule hides in spend.
 */
const ADMIN = "11111111-1111-1111-1111-111111111111";
const actor = {
  id: ADMIN, email: "harness@test.local", name: "Harness", role: "admin" as const,
  permissions: null, allAccounts: true, avatarUrl: null,
};
vi.mock("@/lib/auth", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/auth")>();
  return {
    ...orig,
    auth: vi.fn(async () => actor),
    requireAuth: vi.fn(async () => actor),
    requirePermission: vi.fn(async () => actor),
  };
});
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(async () => ({ id: ACCOUNT_A, name: "Account A", slug: "a", statusWindowHours: 24 })),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { exclusionRules, performanceRecords } from "@/db/schema";
import {
  createExclusionRule,
  toggleExclusionRule,
  updateExclusionRule,
} from "@/app/actions/exclusion-rules";
import { listExclusionRules } from "@/db/queries/exclusion-rules";
import { CAMPAIGN_1, CAMPAIGN_2, resetAndSeed } from "./fixtures";

/** A rule's rows in an ad set (`n`), and the rows a rule COULD take (`total`, not manual). */
async function excludedIn(campaignId: string) {
  const [r] = (await db.execute(sql`
    select count(*) filter (where excluded_source = 'rule')::int as n,
           count(*) filter (where not excluded_from_aggregates or excluded_source = 'rule')::int as total
    from performance_records where campaign_id = ${campaignId}
  `)) as unknown as [{ n: number; total: number }];
  return r;
}
async function onlyRule() {
  const [r] = await db.select().from(exclusionRules).where(eq(exclusionRules.accountId, ACCOUNT_A));
  return r!;
}

beforeEach(async () => {
  await resetAndSeed();
});

describe("editing an exclusion rule", () => {
  it("a note change moves no number", async () => {
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    const before = await excludedIn(CAMPAIGN_1);
    const rule = await onlyRule();
    const res = await updateExclusionRule({
      id: rule.id,
      target: { kind: "campaign", campaignId: CAMPAIGN_1 },
      note: "test spend",
    });
    expect(res).toEqual({ ok: true, affected: before.n });
    expect((await onlyRule()).note).toBe("test spend");
    expect(await excludedIn(CAMPAIGN_1)).toEqual(before);
  });

  it("a new target releases the old rows and hides the new ones", async () => {
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    const rule = await onlyRule();
    const c2 = await excludedIn(CAMPAIGN_2);
    expect(c2.total).toBeGreaterThan(0);
    const res = await updateExclusionRule({
      id: rule.id,
      target: { kind: "campaign", campaignId: CAMPAIGN_2 },
    });
    expect(res).toEqual({ ok: true, affected: c2.total });
    expect((await excludedIn(CAMPAIGN_1)).n).toBe(0);
    expect(await excludedIn(CAMPAIGN_2)).toEqual({ n: c2.total, total: c2.total });
  });

  it("never releases a manual exclusion on the old target", async () => {
    const [rec] = await db
      .select({ id: performanceRecords.id })
      .from(performanceRecords)
      .where(eq(performanceRecords.campaignId, CAMPAIGN_1))
      .limit(1);
    await db
      .update(performanceRecords)
      .set({ excludedFromAggregates: true, excludedSource: "manual", excludedReason: "by hand" })
      .where(eq(performanceRecords.id, rec!.id));
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    const rule = await onlyRule();
    await updateExclusionRule({ id: rule.id, target: { kind: "campaign", campaignId: CAMPAIGN_2 } });
    const [after] = await db
      .select({ ex: performanceRecords.excludedFromAggregates, src: performanceRecords.excludedSource })
      .from(performanceRecords)
      .where(eq(performanceRecords.id, rec!.id));
    expect(after).toEqual({ ex: true, src: "manual" });
  });

  it("an inactive rule takes the new target without moving a number", async () => {
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    const rule = await onlyRule();
    await toggleExclusionRule({ id: rule.id, active: false });
    await updateExclusionRule({ id: rule.id, target: { kind: "campaign", campaignId: CAMPAIGN_2 } });
    expect((await excludedIn(CAMPAIGN_2)).n).toBe(0);
    expect((await onlyRule()).campaignId).toBe(CAMPAIGN_2);
  });

  it("refuses a target another rule already has", async () => {
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_2 } });
    const [first] = await db
      .select({ id: exclusionRules.id })
      .from(exclusionRules)
      .where(and(eq(exclusionRules.accountId, ACCOUNT_A), eq(exclusionRules.campaignId, CAMPAIGN_1)));
    const res = await updateExclusionRule({
      id: first!.id,
      target: { kind: "campaign", campaignId: CAMPAIGN_2 },
    });
    expect(res).toEqual({ ok: false, error: "A rule for that target already exists." });
    expect((await excludedIn(CAMPAIGN_1)).n).toBeGreaterThan(0);
  });

  it("the list says what each rule hides in spend", async () => {
    // The spend still counted in that ad set — what the rule is about to hide.
    const [{ s }] = (await db.execute(
      sql`select coalesce(sum(spend),0)::float8 as s from performance_records
          where campaign_id = ${CAMPAIGN_1} and not excluded_from_aggregates`,
    )) as unknown as [{ s: number }];
    expect(s).toBeGreaterThan(0);
    await createExclusionRule({ target: { kind: "campaign", campaignId: CAMPAIGN_1 } });
    const [row] = await listExclusionRules();
    expect(row!.excludedSpend).toBeCloseTo(s, 4);
  });
});
