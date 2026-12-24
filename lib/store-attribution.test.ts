import { describe, expect, it } from "vitest";
import {
  appDrops,
  attributionPicture,
  dayRows,
  fullWeeksIn,
  historyFrom,
  noUtmFigure,
  noUtmJumps,
  pictureSeries,
  platformScores,
  scopeDays,
  scoreOf,
  scoreSeries,
  settledThrough,
  sumScores,
  type ClaimedDay,
} from "./store-attribution";
import { weekBucketsInRange } from "./budget";
import { shiftIso } from "./date-presets";
import type { UtmBucketDay } from "./store-utms";
import { NO_SOURCE, OTHER_SOURCE, UNMAPPED_SOURCE } from "@/store/sources";
import { UNMAPPED_CHANNEL } from "@/store/channels";

const o = (
  day: string,
  bucket: UtmBucketDay["bucket"],
  orders: number,
  channel: UtmBucketDay["channel"] = "website",
): UtmBucketDay => ({ day, bucket, channel, orders, revenue: orders * 100 });
const c = (day: string, platform: ClaimedDay["platform"], conversions: number) => ({
  day,
  platform,
  conversions,
  spend: conversions * 5,
});

describe("the picture", () => {
  const daily = [
    o("2026-12-01", "tiktok", 60),
    o("2026-12-01", NO_SOURCE, 30),
    o("2026-12-02", OTHER_SOURCE, 8),
    o("2026-12-02", UNMAPPED_SOURCE, 2),
  ];

  it("the most it can be is ad UTM + no UTM — other and unmapped sources stay out", () => {
    const p = attributionPicture(daily, [c("2026-12-01", "tiktok", 70), c("2026-12-02", "facebook", 35)]);
    expect(p).toEqual({
      orders: 100,
      claimed: 105,
      adUtm: 60,
      noUtm: 30,
      other: 8,
      unmapped: 2,
      ceiling: 90,
      overCeiling: 15,
    });
    expect(p.adUtm + p.noUtm + p.other + p.unmapped).toBe(p.orders);
  });

  it("is never negative when the claim is under it", () => {
    expect(attributionPicture(daily, [c("2026-12-01", "tiktok", 10)]).overCeiling).toBe(0);
  });

  it("the buckets add up to the range", () => {
    const pts = pictureSeries(daily, [c("2026-12-01", "tiktok", 70)], weekBucketsInRange("2026-12-01", "2026-12-14"));
    expect(pts.reduce((a, p) => a + p.orders, 0)).toBe(100);
    expect(pts.reduce((a, p) => a + p.claimed, 0)).toBe(70);
  });
});

describe("the platform score", () => {
  const range = { from: "2026-12-01", to: "2026-12-20" };
  const horizons = { tiktok: "2026-12-20", facebook: "2026-12-20" };

  it("has no score under 30 claimed orders", () => {
    expect(scoreOf(20, 29)).toBeNull();
    expect(scoreOf(15, 30)).toBe(50);
  });

  it("leaves out the last 7 days of ads data, and what a platform never uploaded", () => {
    expect(settledThrough("tiktok", horizons)).toBe("2026-12-13");
    expect(settledThrough("tiktok", { tiktok: "2026-12-05", facebook: "2026-12-20" })).toBe("2026-12-05");
    expect(settledThrough("google", horizons)).toBeNull();
  });

  it("scores the settled days only, while claimed and UTM orders cover the range", () => {
    const [row] = platformScores(
      [o("2026-12-10", "tiktok", 60), o("2026-12-19", "tiktok", 40)],
      [c("2026-12-10", "tiktok", 100), c("2026-12-19", "tiktok", 10)],
      range,
      horizons,
    );
    expect(row).toMatchObject({
      claimed: 110,
      utm: 100,
      delta: 10,
      score: 60,
      scoreUtm: 60,
      scoreClaimed: 100,
      scoreTo: "2026-12-13",
    });
  });

  it("reads each platform against its own past, then against the others", () => {
    const rows = platformScores(
      [
        o("2026-12-10", "tiktok", 60),
        o("2026-12-10", "facebook", 25),
        // The 13 settled days before Dec 1.
        o("2026-11-25", "tiktok", 80),
      ],
      [c("2026-12-10", "tiktok", 100), c("2026-12-10", "facebook", 50), c("2026-11-25", "tiktok", 100)],
      range,
      horizons,
    );
    const tt = rows.find((r) => r.platform === "tiktok")!;
    const fb = rows.find((r) => r.platform === "facebook")!;
    expect([tt.score, tt.before, tt.change]).toEqual([60, 80, -20]);
    expect([tt.others, tt.vsOthers]).toEqual([50, 10]);
    expect([fb.score, fb.before, fb.change]).toEqual([50, null, null]);
  });

  it("shares the orders without a UTM in proportion to UTM orders", () => {
    const rows = platformScores(
      [o("2026-12-02", "tiktok", 75), o("2026-12-02", "facebook", 25), o("2026-12-02", NO_SOURCE, 40)],
      [],
      range,
      horizons,
    );
    expect(rows.map((r) => [r.platform, r.estimate])).toEqual([
      ["facebook", 35],
      ["tiktok", 105],
    ]);
  });

  it("totals are component sums, never the mean of the scores", () => {
    const t = sumScores(
      platformScores(
        [o("2026-12-02", "tiktok", 90), o("2026-12-02", "facebook", 10)],
        [c("2026-12-02", "tiktok", 100), c("2026-12-02", "facebook", 300)],
        range,
        horizons,
      ),
    );
    expect(t.score).toBe(25);
    expect(t.delta).toBe(300);
  });

  it("website only drops app orders and unmapped channels", () => {
    const rows = [
      o("2026-12-02", "tiktok", 5),
      o("2026-12-02", "tiktok", 3, "application"),
      o("2026-12-02", "tiktok", 1, UNMAPPED_CHANNEL),
    ];
    expect(scopeDays(rows, "website").map((r) => r.orders)).toEqual([5]);
    expect(scopeDays(rows, "all")).toHaveLength(3);
  });

  it("a bucket has no point under the floor or when it is all still settling", () => {
    const pts = scoreSeries(
      [o("2026-12-01", "tiktok", 30), o("2026-12-08", "tiktok", 9), o("2026-12-15", "tiktok", 40)],
      [c("2026-12-01", "tiktok", 60), c("2026-12-08", "tiktok", 12), c("2026-12-15", "tiktok", 50)],
      weekBucketsInRange(range.from, range.to),
      ["tiktok"],
      horizons,
    );
    expect(pts.map((p) => p.values.tiktok)).toEqual([50, null, null, null]);
  });
});

describe("the weekly flags", () => {
  // Sunday 2026-11-01 … four base weeks, then the week of Nov 29.
  const week = { from: "2026-11-29", to: "2026-12-05" };
  const base = [0, 7, 14, 21].flatMap((n) => [
    o(shiftIso("2026-11-01", n), NO_SOURCE, 30),
    o(shiftIso("2026-11-01", n), "tiktok", 70),
  ]);

  it("reads full Sunday–Saturday weeks only", () => {
    expect(fullWeeksIn({ from: "2026-11-30", to: "2026-12-20" })).toEqual([
      { from: "2026-12-06", to: "2026-12-12" },
      { from: "2026-12-13", to: "2026-12-19" },
    ]);
    expect(fullWeeksIn({ from: "2026-11-30", to: "2026-12-05" })).toEqual([]);
  });

  it("flags a no-UTM share 5 points above the four weeks before, and not 4", () => {
    const at = (blank: number) =>
      noUtmJumps([...base, o(week.from, NO_SOURCE, blank), o(week.from, "tiktok", 100 - blank)], week);
    expect(at(35)).toEqual([{ ...week, share: 0.35, before: 0.3 }]);
    expect(at(34)).toEqual([]);
  });

  it("never flags on a handful of orders", () => {
    expect(noUtmJumps([...base, o(week.from, NO_SOURCE, 20)], week)).toEqual([]);
  });

  it("flags app orders only when they fall clearly more than the website's", () => {
    const history = [0, 7, 14, 21].flatMap((n) => [
      o(shiftIso("2026-11-01", n), "tiktok", 100),
      o(shiftIso("2026-11-01", n), "tiktok", 100, "application"),
    ]);
    const at = (app: number, web: number) =>
      appDrops([...history, o(week.from, "tiktok", web), o(week.from, "tiktok", app, "application")], week);
    expect(at(60, 95)).toHaveLength(1);
    expect(at(60, 95)[0]!.app).toBeCloseTo(-0.4);
    // Everything fell together — a slow week, not a broken app.
    expect(at(60, 65)).toEqual([]);
    expect(at(85, 110)).toEqual([]);
  });

  it("the history reaches four weeks back, or the range's own length", () => {
    expect(historyFrom({ from: "2026-12-01", to: "2026-12-07" })).toBe("2026-11-03");
    expect(historyFrom({ from: "2026-12-01", to: "2027-01-29" })).toBe("2026-10-02");
  });

  it("a share per channel is over that channel's own orders", () => {
    const rows = [o(week.from, NO_SOURCE, 6, "application"), o(week.from, "tiktok", 4, "application"), o(week.from, "tiktok", 90)];
    expect(noUtmFigure(rows, week, "application")).toEqual({ orders: 10, noUtm: 6, share: 0.6 });
    expect(noUtmFigure(rows, week).share).toBeCloseTo(0.06);
  });
});

describe("the day table", () => {
  it("a day EITHER side has data on is a row, newest first, and both views agree", () => {
    const { byChannel, byPlatform } = dayRows(
      [
        o("2026-12-01", "tiktok", 5),
        o("2026-12-01", NO_SOURCE, 3, "application"),
        o("2026-12-01", OTHER_SOURCE, 2, UNMAPPED_CHANNEL),
      ],
      [c("2026-12-01", "tiktok", 9), c("2026-12-02", "facebook", 4)],
    );
    expect(byChannel).toEqual([
      { day: "2026-12-02", storeOrders: 0, website: 0, application: 0, unmapped: 0, claimed: 4, revenue: 0, spend: 20 },
      { day: "2026-12-01", storeOrders: 10, website: 5, application: 3, unmapped: 2, claimed: 9, revenue: 1000, spend: 45 },
    ]);
    expect(byPlatform).toEqual([
      { day: "2026-12-02", storeByPlatform: {}, claimedByPlatform: { facebook: 4 }, unattributed: 0, storeOrders: 0 },
      { day: "2026-12-01", storeByPlatform: { tiktok: 5 }, claimedByPlatform: { tiktok: 9 }, unattributed: 5, storeOrders: 10 },
    ]);
  });
});
