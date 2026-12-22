import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A } from "./config";

/**
 * Analyzers → Fatigue (ex-Launches; one row per creative PER PLATFORM since
 * 2026-12, list 13.19a). W1-12, audit P-03, 2026-10-23: The query's `eff` CTE
 * derives each creative's launch day with a correlated MIN(date) subquery.
 * Referenced once, Postgres ≥ 12 INLINES the CTE, and every one of the ~37
 * references to `eff.eff_launch` then re-ran the subquery per joined row
 * (19,847 buffer hits vs 139 materialized, on 547 local rows). The plan must
 * keep the CTE materialized — a CTE Scan node — and the rows must not change.
 */
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { and, eq, gt, max, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { launchFatigue } from "@/db/queries/performance";
import { creatives, performanceRecords } from "@/db/schema";
import { CAMPAIGN_1, CREATIVE_1, CREATIVE_2, resetAndSeed } from "./fixtures";

beforeAll(async () => {
  await resetAndSeed();
});

describe("launchFatigue", () => {
  it("derives a launch from the first non-excluded day", async () => {
    const rows = await launchFatigue({});
    const c1 = rows.find((r) => r.creativeId === CREATIVE_1 && r.platform === "instagram")!;
    expect(c1.derived).toBe(true);
    expect(c1.launchDate).toBe("2026-01-01");
    expect(c1.daysSinceLaunch).toBeGreaterThan(0);
  });

  it("creativeIds keeps only that creative's rows (the creative page, list 4.16)", async () => {
    const rows = await launchFatigue({ creativeIds: [CREATIVE_1] });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.creativeId === CREATIVE_1)).toBe(true);
    const all = (await launchFatigue({})).filter((r) => r.creativeId === CREATIVE_1);
    expect(rows).toEqual(all);
  });

  it("is one row per platform, each with that platform's own sums", async () => {
    const c1 = (await launchFatigue({})).filter((r) => r.creativeId === CREATIVE_1);
    expect(c1.map((r) => r.platform).sort()).toEqual(["facebook", "instagram"]);
    // Seeded: instagram 100 + 100 (Jan 1–2), facebook 200 (Jan 1).
    expect(c1.find((r) => r.platform === "instagram")!.w1.spend).toBe(200);
    expect(c1.find((r) => r.platform === "facebook")!.w1.spend).toBe(200);
  });

  it("the last 7 days are each platform's own, ending on its latest spend day", async () => {
    const [last] = await db
      .select({ d: max(performanceRecords.date) })
      .from(performanceRecords)
      .where(
        and(
          eq(performanceRecords.accountId, ACCOUNT_A),
          eq(performanceRecords.platform, "instagram"),
          eq(performanceRecords.excludedFromAggregates, false),
          gt(performanceRecords.spend, "0"),
        ),
      );
    const lastDay = new Date(`${last!.d}T00:00:00Z`).getTime();
    const DAY = 86_400_000;
    // CREATIVE_1's instagram days are Jan 1 and Jan 2, 100 each.
    const expected = ["2026-01-01", "2026-01-02"].filter((d) => {
      const t = new Date(`${d}T00:00:00Z`).getTime();
      return t > lastDay - 7 * DAY && t <= lastDay;
    }).length * 100;
    const ig = (await launchFatigue({})).find(
      (r) => r.creativeId === CREATIVE_1 && r.platform === "instagram",
    )!;
    expect(ig.recent.spend).toBe(expected);
  });

  it("a platform that started after the typed launch date launches on its own first day", async () => {
    await db.update(creatives).set({ launchDate: "2026-01-01" }).where(eq(creatives.id, CREATIVE_1));
    await db.insert(performanceRecords).values({
      accountId: ACCOUNT_A, creativeId: CREATIVE_1, platform: "tiktok", campaignId: CAMPAIGN_1,
      date: "2026-02-01", spend: "50", impressions: 500, clicks: 20, conversions: 1,
      conversionValue: "80", landingPageViews: 40, rawPayload: {},
      uploadBatchId: "55555555-5555-5555-5555-555555555001",
    });
    try {
      const c1 = (await launchFatigue({})).filter((r) => r.creativeId === CREATIVE_1);
      const ig = c1.find((r) => r.platform === "instagram")!;
      const tt = c1.find((r) => r.platform === "tiktok")!;
      // The typed date holds where the platform ran from it…
      expect(ig).toMatchObject({ launchDate: "2026-01-01", derived: false });
      // …and a later platform is judged from ITS first day, said as estimated.
      expect(tt).toMatchObject({ launchDate: "2026-02-01", derived: true });
      expect(tt.w1.spend).toBe(50);
    } finally {
      await db
        .delete(performanceRecords)
        .where(and(eq(performanceRecords.creativeId, CREATIVE_1), eq(performanceRecords.platform, "tiktok")));
      await db.update(creatives).set({ launchDate: null }).where(eq(creatives.id, CREATIVE_1));
    }
  });

  it("runs the launch derivation ONCE — the CTE stays materialized", async () => {
    const spy = vi.spyOn(db, "execute");
    await launchFatigue({});
    const query = spy.mock.calls.at(-1)![0] as SQL;
    spy.mockRestore();
    const plan = (await db.execute(sql`EXPLAIN (FORMAT JSON) ${query}`)) as unknown as Array<{
      "QUERY PLAN": unknown;
    }>;
    const text = JSON.stringify(plan[0]!["QUERY PLAN"]);
    expect(text).toContain('"Node Type":"CTE Scan"');
    expect(text).toContain('"CTE Name":"eff"');
    // …and the derivation is ONE grouped scan, not a correlated MIN(date) per
    // creative (2026-11: 57,309 → 3,496 buffers on the 54k-row synthetic
    // brand, and the old cost estimate tripped Postgres's JIT).
    expect(text).not.toContain('"Parent Relationship":"SubPlan"');
  });

  it("derives no launch from excluded rows alone — with or without the toggle", async () => {
    // CREATIVE_2's only record is excluded, and it has no launch date.
    for (const includeExcluded of [false, true]) {
      const rows = await launchFatigue({ includeExcluded });
      expect(rows.find((r) => r.creativeId === CREATIVE_2)).toBeUndefined();
    }
  });

  it("leaves google out — Fatigue is a PLATFORMS_WITH_CREATIVES surface (2026-10-31)", async () => {
    const mine = async (platforms?: ("instagram" | "facebook")[]) =>
      (await launchFatigue({ platforms })).filter((r) => r.creativeId === CREATIVE_1);
    const before = await mine();
    // A google day inside the launch week: its spend and conversions came in
    // with no LP views behind them, moving ROAS, CvR and the verdict.
    await db.insert(performanceRecords).values({
      accountId: ACCOUNT_A, creativeId: CREATIVE_1, platform: "google", campaignId: CAMPAIGN_1,
      date: "2026-01-03", spend: "1000", impressions: 5000, clicks: 300, conversions: 50,
      conversionValue: "4000", landingPageViews: null, rawPayload: {},
      uploadBatchId: "55555555-5555-5555-5555-555555555001",
    });
    const after = await mine();
    expect(after.map((r) => r.platform)).not.toContain("google");
    expect(after.map((r) => r.w1)).toEqual(before.map((r) => r.w1));
    // An explicit pick still scopes to what was picked.
    expect((await mine(["instagram"])).map((r) => r.platform)).toEqual(["instagram"]);
  });
});
