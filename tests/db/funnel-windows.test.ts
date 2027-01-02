import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * The Funnel page compares the live window with the prior equal-length one.
 * Since 2026-11 (agent-04 perf pass) each pair is ONE scan: the overview's
 * totals group by window label. The page itself reads `funnelDays` (2027-01).
 * What this pins: the same numbers as one query per window, fewer reads, and
 * the empty-window case.
 *
 * Fixture (account A): C1 · ig 2026-01-01 + 2026-01-02 (spend 100 each),
 * C1 · fb 2026-01-01 (spend 200), C2 · ig 2026-01-03 (EXCLUDED, spend 1000).
 * Range 2026-01-02 → 2026-01-03, so the prior window is 2026-01-01.
 */
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { getActiveAccountId } from "@/lib/tenant";
import { db } from "@/lib/db";
import { campaignFunnel, funnelDays, funnelLastDay, funnelOverview, platformFunnel } from "@/db/queries/funnel";
import { CREATIVE_1, resetAndSeed } from "./fixtures";
import { creativeAngles, performanceRecords } from "@/db/schema";
import { funnelWindows, inRange, sumDays } from "@/lib/funnel-days";
import { funnelTotals } from "@/lib/funnel-totals";

const RANGE = { from: "2026-01-02", to: "2026-01-03" };
const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);

beforeAll(async () => {
  await resetAndSeed();
});
beforeEach(() => setAccount(ACCOUNT_A));

describe("funnelOverview — both windows' totals in one scan", () => {
  it("current and previous are each window's own weighted totals", async () => {
    const o = await funnelOverview(RANGE);
    expect(o.current).toMatchObject({ spend: 100, impressions: 1000, clicks: 100, conversions: 10 });
    expect(o.current.ctr).toBeCloseTo(0.1, 6);
    expect(o.current.cpm).toBeCloseTo(100, 6);
    expect(o.previous).toMatchObject({ spend: 300, impressions: 3000, clicks: 200, conversions: 30 });
    expect(o.previous.ctr).toBeCloseTo(200 / 3000, 6); // SUM/SUM, not a mean of ratios
    expect(o.deltas.spend.pct).toBeCloseTo(-2 / 3, 6);
  });

  it("an empty window reads as zeros and nulls — the same as an empty aggregate", async () => {
    const o = await funnelOverview({ from: "2026-01-01", to: "2026-01-01" }); // prior window: 2025-12-31
    expect(o.current.spend).toBe(300);
    expect(o.previous).toMatchObject({ spend: 0, impressions: 0, clicks: 0, conversions: 0, ctr: null, cpm: null, cvr: null });
  });

  it("the excluded row joins its window when the toggle is on — and stays in the brand", async () => {
    const o = await funnelOverview({ ...RANGE, includeExcluded: true });
    expect(o.current.spend).toBe(1100); // + C2's excluded 1000 on 2026-01-03
    setAccount(ACCOUNT_B);
    const b = await funnelOverview({ from: "2026-01-01", to: "2026-01-01" });
    expect(b.current.spend).toBe(777);
  });

  it("is ONE select", async () => {
    const spy = vi.spyOn(db, "select");
    await funnelOverview(RANGE);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("funnelDays — the page's one scan, added up in JS", () => {
  it("a window of its rows equals the database's own totals and rates", async () => {
    for (const includeExcluded of [false, true]) {
      const o = await funnelOverview({ ...RANGE, includeExcluded });
      const rows = await funnelDays({ from: "2026-01-01", to: RANGE.to, includeExcluded });
      const cur = sumDays(inRange(rows, RANGE))!;
      const prev = sumDays(inRange(rows, { from: "2026-01-01", to: "2026-01-01" }))!;
      for (const key of Object.keys(o.current) as Array<keyof typeof o.current>) {
        for (const [js, db_] of [[cur[key], o.current[key]], [prev[key], o.previous[key]]] as const) {
          if (db_ === null) expect(js, key).toBeNull();
          else expect(js, key).toBeCloseTo(db_, 6);
        }
      }
    }
  });

  it("is one select, a row per day and platform, and stays in the brand", async () => {
    const spy = vi.spyOn(db, "select");
    const rows = await funnelDays({ from: "2026-01-01", to: "2026-01-03" });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    expect(rows.map((r) => `${r.date} ${r.platform}`).sort()).toEqual([
      "2026-01-01 facebook",
      "2026-01-01 instagram",
      "2026-01-02 instagram",
    ]);
    setAccount(ACCOUNT_B);
    const other = await funnelDays({ from: "2026-01-01", to: "2026-01-03" });
    expect(sumDays(other)!.spend).toBe(777);
  });
});

describe("funnelLastDay — where an empty page sends the reader", () => {
  it("is the newest day the same filters and the Excluded rule would show", async () => {
    expect(await funnelLastDay({})).toBe("2026-01-02");
    expect(await funnelLastDay({ includeExcluded: true })).toBe("2026-01-03");
    expect(await funnelLastDay({ platforms: ["tiktok"] })).toBeNull();
  });
});

describe("Type and Angles apply on the Funnel (2026-12)", () => {
  const ALL = { from: "2026-01-01", to: "2026-01-03", includeExcluded: true };

  it("a type keeps only its creatives' rows", async () => {
    expect((await funnelOverview({ ...ALL, types: ["video"] })).current.spend).toBe(400); // C1
    expect((await funnelOverview({ ...ALL, types: ["image"] })).current.spend).toBe(1000); // C2
  });

  it("angles match by EXISTS: a creative with two chosen angles counts ONCE", async () => {
    await db.insert(creativeAngles).values([
      { creativeId: CREATIVE_1, angle: "Fit-A" },
      { creativeId: CREATIVE_1, angle: "Fit-B" },
    ]);
    const o = await funnelOverview({ ...ALL, angles: ["Fit-A", "Fit-B"] });
    expect(o.current.spend).toBe(400);
    expect((await funnelOverview({ ...ALL, angles: ["Nobody"] })).current.spend).toBe(0);
  });
});

describe("records that carry only some of the steps (2027-01)", () => {
  const MAY = { from: "2026-05-01", to: "2026-05-01" };

  beforeAll(async () => {
    setAccount(ACCOUNT_A);
    const [like] = await db
      .select({ campaignId: performanceRecords.campaignId, uploadBatchId: performanceRecords.uploadBatchId })
      .from(performanceRecords)
      .where(eq(performanceRecords.creativeId, CREATIVE_1))
      .limit(1);
    const record = (platform: "instagram" | "facebook" | "tiktok" | "snapchat", o: Record<string, number | null>) => ({
      ...like!,
      accountId: ACCOUNT_A,
      creativeId: CREATIVE_1,
      platform,
      date: MAY.from,
      spend: "10",
      impressions: 1000,
      clicks: 100,
      landingPageViews: 100,
      conversionValue: "50",
      rawPayload: {},
      ...o,
      conversions: o.conversions ?? 0,
    });
    await db.insert(performanceRecords).values([
      record("instagram", { addToCart: 20, addPayment: 10, conversions: 8 }),
      record("facebook", { addToCart: null, addPayment: null, conversions: 40 }),
      record("tiktok", { addToCart: 0, addPayment: 0, conversions: 5 }),
    ]);
  });

  it("count in a rate only where both sides are there, in SQL and in JS alike", async () => {
    const { current } = await funnelOverview(MAY);
    expect(current.conversions).toBe(53);
    expect(current.atcRate).toBeCloseTo(20 / 200, 6); // facebook's 100 LP views are out
    expect(current.purchaseRate).toBeCloseTo(13 / 10, 6); // tiktok's zeros, still read as zeros here
    const js = sumDays(await funnelDays(MAY))!;
    expect(js.atcRate).toBeCloseTo(current.atcRate!, 6);
    expect(js.purchaseRate).toBeCloseTo(current.purchaseRate!, 6);
  });

  it("a platform reporting only zeros leaves the step in the page's totals and its tables", async () => {
    const w = funnelWindows(await funnelDays(MAY), MAY, null);
    expect(w.silent).toEqual({ addToCart: ["tiktok"], addPayment: ["tiktok"] });
    const page = sumDays(w.now)!;
    expect(page.purchaseRate).toBeCloseTo(0.8, 6);

    const filters = { ...MAY, silent: w.silent };
    const tiktok = (await platformFunnel(filters)).find((r) => r.platform === "tiktok")!;
    expect(tiktok).toMatchObject({ conversions: 5, addToCart: null, atcRate: null, purchaseRate: null });
    for (const level of ["adset", "campaign"] as const) {
      const rows = await campaignFunnel(filters, level);
      if (rows.length === 0) continue; // the fixtures' ad set may have no campaign above it
      const total = funnelTotals(rows);
      for (const key of ["atcRate", "apRate", "purchaseRate", "addToCart", "conversions"] as const)
        expect(total[key], `${level} ${key}`).toBeCloseTo(page[key]!, 6);
    }
  });
});
