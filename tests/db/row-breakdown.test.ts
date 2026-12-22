import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { campaigns } from "@/db/schema";
import { portfolioAdSetsUnder, portfolioRowBreakdown } from "@/db/queries/portfolio";
import { creativeRowBreakdown } from "@/db/queries/summary";
import {
  CAMPAIGN_1,
  CAMPAIGN_2,
  CREATIVE_1,
  CREATIVE_2,
  PARENT_1,
  PARENT_2,
  USER,
  resetAndSeed,
} from "./fixtures";

/**
 * "With ad sets" and "Break down by" (2026-12, Ads list 5.4–5.6, 5.13, 3.19,
 * 18.16). The fixture: CREATIVE_1 spends IG 100 on Jan 1 and Jan 2 (Camp One ›
 * Broad) and FB 200 on Jan 1 (Camp Two › Broad); CREATIVE_2's IG 1000 on Jan 3
 * is EXCLUDED. Jan 1–3 2026 is Thu–Sat, so all three fall in the week of
 * Sunday Dec 28 2025.
 */
const RANGE = { from: "2026-01-01", to: "2026-01-31" };
const EMPTY_AD_SET = "44444444-4444-4444-4444-444444444099";

beforeEach(async () => {
  await resetAndSeed();
  vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_A);
});

describe("portfolioAdSetsUnder — every ad set under its campaign", () => {
  it("lists an ad set with no record in the range, with no numbers", async () => {
    await db.insert(campaigns).values({
      id: EMPTY_AD_SET,
      accountId: ACCOUNT_A,
      parentId: PARENT_1,
      adsetName: "Lookalike",
      name: "Camp One ➤ Lookalike (IG)",
      platform: "instagram",
      objective: "Sales",
      createdByUserId: USER,
    });
    const rows = await portfolioAdSetsUnder({ ...RANGE }, [PARENT_1]);
    expect(rows.map((r) => r.campaignId).sort()).toEqual([CAMPAIGN_1, EMPTY_AD_SET].sort());
    const ran = rows.find((r) => r.campaignId === CAMPAIGN_1)!;
    expect(ran.spend).toBeCloseTo(200, 4);
    expect(ran.hasData).toBeUndefined();
    const empty = rows.find((r) => r.campaignId === EMPTY_AD_SET)!;
    expect(empty.hasData).toBe(false);
    expect(empty.spend).toBe(0);
  });

  it("keeps a listed campaign's ad sets whatever the search said", async () => {
    // The search picked the campaign; it never drops one of its ad sets.
    const rows = await portfolioAdSetsUnder({ ...RANGE, q: "no such name" }, [PARENT_2]);
    expect(rows.map((r) => r.campaignId)).toEqual([CAMPAIGN_2]);
  });

  it("reads only the active brand's registry", async () => {
    vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_B);
    expect(await portfolioAdSetsUnder({ ...RANGE }, [PARENT_1])).toEqual([]);
  });
});

describe("portfolioRowBreakdown — one row per period", () => {
  it("splits an ad set by day, with weighted ratios per day", async () => {
    const days = await portfolioRowBreakdown({ ...RANGE }, { level: "adset", id: CAMPAIGN_1 }, "day");
    expect(days.map((d) => d.key)).toEqual(["2026-01-01", "2026-01-02"]);
    expect(days[0]!.spend).toBeCloseTo(100, 4);
    expect(days[0]!.ctr).toBeCloseTo(100 / 1000, 6);
  });

  it("weeks start on Sunday; the periods add up to the row", async () => {
    const weeks = await portfolioRowBreakdown({ ...RANGE }, { level: "adset", id: CAMPAIGN_1 }, "week");
    expect(weeks.map((w) => w.key)).toEqual(["2025-12-28"]);
    expect(weeks[0]!.spend).toBeCloseTo(200, 4);
    const months = await portfolioRowBreakdown({ ...RANGE }, { level: "campaign", id: PARENT_1 }, "month");
    expect(months.map((m) => m.key)).toEqual(["2026-01-01"]);
    expect(months[0]!.spend).toBeCloseTo(200, 4);
  });

  it("honours the Excluded switch and the active brand", async () => {
    const hidden = await portfolioRowBreakdown({ ...RANGE }, { level: "campaign", id: PARENT_1 }, "day");
    expect(hidden.map((d) => d.key)).toEqual(["2026-01-01", "2026-01-02"]);
    const shown = await portfolioRowBreakdown(
      { ...RANGE, includeExcluded: true },
      { level: "campaign", id: PARENT_1 },
      "day",
    );
    expect(shown.map((d) => d.key)).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]);
    vi.mocked(getActiveAccountId).mockResolvedValue(ACCOUNT_B);
    expect(await portfolioRowBreakdown({ ...RANGE }, { level: "campaign", id: PARENT_1 }, "day")).toEqual([]);
  });
});

describe("creativeRowBreakdown — the Ads row's split", () => {
  const base = { creativeId: CREATIVE_1, ...RANGE, platforms: ["instagram", "facebook"] as const };

  it("splits by day with a block per platform and a Total", async () => {
    const days = await creativeRowBreakdown({ ...base, platforms: [...base.platforms], by: "day" });
    expect(days.map((d) => d.key)).toEqual(["2026-01-01", "2026-01-02"]);
    expect(days[0]!.total.spend).toBeCloseTo(300, 4);
    expect(days[0]!.perPlatform.instagram?.spend).toBeCloseTo(100, 4);
    expect(days[0]!.perPlatform.facebook?.spend).toBeCloseTo(200, 4);
    // Weighted: (100 + 100) clicks / (1000 + 2000) impressions.
    expect(days[0]!.total.ctr).toBeCloseTo(200 / 3000, 6);
  });

  it("splits by ad set, biggest spend first (ties by name), named", async () => {
    const sets = await creativeRowBreakdown({ ...base, platforms: [...base.platforms], by: "adset" });
    expect(sets.map((s) => s.key)).toEqual([CAMPAIGN_1, CAMPAIGN_2]);
    expect(sets.map((s) => s.total.spend)).toEqual([200, 200]);
    expect(sets[0]!.name).toBe("Camp One ➤ Broad (IG)");
  });

  it("leaves excluded records out unless asked", async () => {
    const opts = { creativeId: CREATIVE_2, ...RANGE, platforms: ["instagram" as const], by: "day" as const };
    expect(await creativeRowBreakdown(opts)).toEqual([]);
    const shown = await creativeRowBreakdown({ ...opts, includeExcluded: true });
    expect(shown.map((d) => d.key)).toEqual(["2026-01-03"]);
  });
});
