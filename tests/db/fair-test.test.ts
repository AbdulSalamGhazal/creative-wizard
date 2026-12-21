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
 * THE FAIR TEST (2026-12, user rule): the Rate is judged on a creative's FIRST
 * 5 days of spend in the scope rated — never the page's range. On the shared
 * fixture plus two late rows:
 *
 *   A · C1 · instagram  2026-01-01  spend 100  value 500   ← first day
 *   A · C1 · instagram  2026-01-02  spend 100  value 500
 *   A · C1 · instagram  2026-01-05  spend  50  value  50   ← day 5: IN
 *   A · C1 · instagram  2026-01-06  spend 900  value   0   ← day 6: OUT
 *   A · C1 · facebook   2026-01-01  spend 200  value 1000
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

describe("getFairTests — the block every Rate is judged on", () => {
  it("a platform's window is its first spend day + 4 days; day 6 is out", async () => {
    const ft = await getFairTests(false);
    const ig = fairTestFor(ft, CREATIVE_1, "instagram")!;
    expect(ig.spend).toBeCloseTo(250, 4);
    expect(ig.roas).toBeCloseTo(1050 / 250, 4); // Σvalue ÷ Σspend, never an average of days
    const fb = fairTestFor(ft, CREATIVE_1, "facebook")!;
    expect(fb.spend).toBeCloseTo(200, 4);
    expect(fb.roas).toBeCloseTo(5, 4);
  });

  it("the total starts at the first day on ANY creative platform", async () => {
    const t = fairTestFor(await getFairTests(false), CREATIVE_1, "total")!;
    expect(t.spend).toBeCloseTo(450, 4);
    expect(t.roas).toBeCloseTo(2050 / 450, 4);
  });

  it("an ad set and a campaign are their own scopes", async () => {
    const ft = await getFairTests(false);
    expect(ft.byAdSet.get(`${CREATIVE_1}|${CAMPAIGN_2}`)?.spend).toBeCloseTo(200, 4);
    expect(ft.byAdSet.get(`${CREATIVE_1}|${CAMPAIGN_1}`)?.spend).toBeCloseTo(250, 4);
    expect(ft.byCampaign.get(`${CREATIVE_1}|${PARENT_1}`)?.spend).toBeCloseTo(250, 4);
  });

  it("follows the Excluded switch, and stays inside the active brand", async () => {
    expect(fairTestFor(await getFairTests(false), CREATIVE_2, "instagram")).toBeUndefined();
    const withExcluded = fairTestFor(await getFairTests(true), CREATIVE_2, "instagram")!;
    expect(withExcluded.spend).toBeCloseTo(1000, 4);
    expect(fairTestFor(await getFairTests(false), CREATIVE_B, "instagram")).toBeUndefined();
    setAccount(ACCOUNT_B);
    const b = fairTestFor(await getFairTests(false), CREATIVE_B, "instagram")!;
    expect(b.spend).toBeCloseTo(777, 4);
  });
});
