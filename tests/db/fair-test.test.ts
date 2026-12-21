import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { getActiveAccountId } from "@/lib/tenant";
import { db } from "@/lib/db";
import { performanceRecords } from "@/db/schema";
import { fairTestFor, getFairTests } from "@/db/queries/fair-test";
import {
  BATCH_A,
  CAMPAIGN_1,
  CAMPAIGN_2,
  CREATIVE_1,
  CREATIVE_2,
  CREATIVE_B,
  PARENT_1,
  perf,
  resetAndSeed,
} from "./fixtures";

/**
 * THE FAIR TEST (2026-12, user rule): a Rate needs, in the dates shown and the
 * scope rated, the minimum spend AND spend on at least 5 separate days. This
 * module supplies spend, ROAS and those days per scope. On the shared fixture
 * plus two late rows:
 *
 *   A · C1 · instagram  2026-01-01  spend 100  value 500   (ad set 1)
 *   A · C1 · instagram  2026-01-02  spend 100  value 500
 *   A · C1 · instagram  2026-01-05  spend  50  value  50
 *   A · C1 · instagram  2026-01-06  spend 900  value   0
 *   A · C1 · facebook   2026-01-01  spend 200  value 1000  (ad set 2)
 *   A · C2 · instagram  2026-01-03  spend 1000 value 9999  (EXCLUDED)
 *   B · CB · instagram  2026-01-01  spend 777  value 700
 */

const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);

beforeAll(async () => {
  await resetAndSeed();
  const late = { accountId: ACCOUNT_A, batchId: BATCH_A, creativeId: CREATIVE_1, platform: "instagram" as const, campaignId: CAMPAIGN_1, impressions: 100, clicks: 10, conversions: 1, landingPageViews: 10 };
  await db.insert(performanceRecords).values([
    perf({ ...late, date: "2026-01-05", spend: 50, conversionValue: 50 }),
    perf({ ...late, date: "2026-01-06", spend: 900, conversionValue: 0 }),
  ]);
});
beforeEach(() => setAccount(ACCOUNT_A));

const ALL = ["2026-01-01", "2026-01-31"] as const;

describe("getFairTests — the block every Rate is judged on", () => {
  it("sums the RANGE, and counts its days with spend", async () => {
    const ft = await getFairTests(...ALL, false);
    const ig = fairTestFor(ft, CREATIVE_1, "instagram")!;
    expect(ig.spend).toBeCloseTo(1150, 4);
    expect(ig.roas).toBeCloseTo(1050 / 1150, 4); // Σvalue ÷ Σspend, never an average of days
    expect(ig.spendDays).toBe(4);
    const fb = fairTestFor(ft, CREATIVE_1, "facebook")!;
    expect(fb).toMatchObject({ spendDays: 1 });
    expect(fb.roas).toBeCloseTo(5, 4);
  });

  it("the dates decide it: a narrower range is a smaller block", async () => {
    const ig = fairTestFor(await getFairTests("2026-01-02", "2026-01-05", false), CREATIVE_1, "instagram")!;
    expect(ig.spend).toBeCloseTo(150, 4);
    expect(ig.spendDays).toBe(2);
  });

  it("the total counts a day spent on two platforms ONCE", async () => {
    const t = fairTestFor(await getFairTests(...ALL, false), CREATIVE_1, "total")!;
    expect(t.spend).toBeCloseTo(1350, 4);
    expect(t.roas).toBeCloseTo(2050 / 1350, 4);
    expect(t.spendDays).toBe(4); // 01-01 on IG and FB = one day
  });

  it("an ad set and a campaign are their own scopes", async () => {
    const ft = await getFairTests(...ALL, false);
    expect(ft.byAdSet.get(`${CREATIVE_1}|${CAMPAIGN_2}`)).toMatchObject({ spendDays: 1 });
    expect(ft.byAdSet.get(`${CREATIVE_1}|${CAMPAIGN_1}`)?.spend).toBeCloseTo(1150, 4);
    expect(ft.byCampaign.get(`${CREATIVE_1}|${PARENT_1}`)?.spendDays).toBe(4);
  });

  it("follows the Excluded switch, and stays inside the active brand", async () => {
    expect(fairTestFor(await getFairTests(...ALL, false), CREATIVE_2, "instagram")).toBeUndefined();
    const withExcluded = fairTestFor(await getFairTests(...ALL, true), CREATIVE_2, "instagram")!;
    expect(withExcluded.spend).toBeCloseTo(1000, 4);
    expect(fairTestFor(await getFairTests(...ALL, false), CREATIVE_B, "instagram")).toBeUndefined();
    setAccount(ACCOUNT_B);
    const b = fairTestFor(await getFairTests(...ALL, false), CREATIVE_B, "instagram")!;
    expect(b.spend).toBeCloseTo(777, 4);
  });
});
