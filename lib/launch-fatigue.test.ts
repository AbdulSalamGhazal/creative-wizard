import { describe, expect, it } from "vitest";
import {
  assessFatigue,
  combinePlatformFatigue,
  deriveWindowMetrics,
  FATIGUE_WINDOWS,
  windowState,
  worstDrop,
  type FatigueWindowSums,
} from "@/lib/launch-fatigue";

function win(p: Partial<FatigueWindowSums>): FatigueWindowSums {
  return {
    spend: 0,
    conversionValue: 0,
    clicks: 0,
    impressions: 0,
    conversions: 0,
    landingPageViews: 0,
    ...p,
  };
}

/** A window with a target ROAS via component sums. */
function w(spend: number, roas: number, extra: Partial<FatigueWindowSums> = {}) {
  return win({ spend, conversionValue: spend * roas, ...extra });
}

describe("deriveWindowMetrics", () => {
  it("recombines ratios from sums", () => {
    const m = deriveWindowMetrics(
      win({
        spend: 1000,
        conversionValue: 4000,
        clicks: 2000,
        impressions: 100_000,
        conversions: 100,
        landingPageViews: 1600,
      }),
    );
    expect(m.roas).toBeCloseTo(4);
    expect(m.ctr).toBeCloseTo(0.02);
    expect(m.cpa).toBeCloseTo(10);
    expect(m.cvr).toBeCloseTo(0.0625);
    expect(m.hasData).toBe(true);
  });

  it("null ratios when the denominator is zero", () => {
    const m = deriveWindowMetrics(win({ conversionValue: 500 }));
    expect(m.roas).toBeNull();
    expect(m.hasData).toBe(false);
  });
});

describe("assessFatigue", () => {
  it("flags a ≥30% ROAS decay to the latest window as fatigued", () => {
    // launch week 9×, days 8–30 6×, days 31–90 3× → drop vs latest = 66.7%
    const a = assessFatigue(w(1000, 9), w(3000, 6), w(5000, 3));
    expect(a.tier).toBe("fatigued");
    expect(a.latestWindow).toBe(3);
    expect(a.drop).toBeCloseTo(1 - 3 / 9);
  });

  it("uses the latest window WITH spend as the endpoint (paused after day 30)", () => {
    const a = assessFatigue(w(1000, 9), w(3000, 5), win({}));
    expect(a.latestWindow).toBe(2);
    expect(a.tier).toBe("fatigued"); // 9 → 5 = 44% drop
    expect(a.drop).toBeCloseTo(1 - 5 / 9);
  });

  it("holds when ROAS barely moves", () => {
    const a = assessFatigue(w(1000, 8), w(3000, 7.5), w(5000, 7.4));
    expect(a.tier).toBe("holding");
  });

  it("flags a rising ROAS as improving", () => {
    const a = assessFatigue(w(1000, 6), w(3000, 7), w(5000, 8));
    expect(a.tier).toBe("improving");
    expect(a.drop).toBeLessThan(0);
  });

  it("is 'new' when only the launch week has spend", () => {
    const a = assessFatigue(w(1000, 9), win({}), win({}));
    expect(a.tier).toBe("new");
    expect(a.latestWindow).toBe(1);
    expect(a.drop).toBeNull();
  });

  it("is 'new' when the launch week has no ROAS to anchor on", () => {
    const a = assessFatigue(win({ spend: 1000 }), w(3000, 6), w(5000, 5));
    expect(a.tier).toBe("new");
    expect(a.drop).toBeNull();
  });

  it("never judges below the spend floor", () => {
    const a = assessFatigue(w(40, 9), w(40, 2), w(30, 1));
    expect(a.tier).toBe("low");
    expect(a.drop).toBeNull();
  });
});

describe("windowState", () => {
  const w3 = FATIGUE_WINDOWS[2]; // days 31–90 → startDay 30, endDay 89

  it("is not_started before the window's first day", () => {
    expect(windowState(22, w3.startDay, w3.endDay)).toBe("not_started");
  });

  it("is in_progress once the window has begun but not fully elapsed", () => {
    expect(windowState(45, w3.startDay, w3.endDay)).toBe("in_progress");
    // The boundary days count as in-progress (inclusive on both ends).
    expect(windowState(30, w3.startDay, w3.endDay)).toBe("in_progress");
    expect(windowState(89, w3.startDay, w3.endDay)).toBe("in_progress");
  });

  it("is complete once the whole window is in the past", () => {
    expect(windowState(90, w3.startDay, w3.endDay)).toBe("complete");
  });
});

describe("assessFatigue — the last 7 days against the best window (2026-12, list 13.6)", () => {
  it("catches an old winner the windows call holding", () => {
    // Windows: 3.0 → 3.0 → 3.0 (holding). Last 7 days: 1.5, 50% below best.
    const a = assessFatigue(w(500, 3), w(500, 3), w(500, 3), w(100, 1.5));
    expect(a.tier).toBe("fatigued");
    expect(a.caughtBy).toBe("recent");
    expect(a.bestRoas).toBeCloseTo(3);
    expect(a.recentDrop).toBeCloseTo(0.5);
    expect(a.drop).toBeCloseTo(0);
    expect(worstDrop(a)).toBeCloseTo(0.5);
  });

  it("measures against the BEST window, not the launch week", () => {
    // Best is day 8–30 at 4.0; the last 7 days at 3.0 are 25% below it — not fatigued.
    const a = assessFatigue(w(500, 3), w(500, 4), w(500, 3.2), w(100, 3));
    expect(a.bestRoas).toBeCloseTo(4);
    expect(a.recentDrop).toBeCloseTo(0.25);
    expect(a.tier).toBe("holding");
    expect(a.caughtBy).toBeNull();
  });

  it("needs spend in the last 7 days", () => {
    const a = assessFatigue(w(500, 3), w(500, 3), w(500, 3));
    expect(a.recentDrop).toBeNull();
    expect(a.tier).toBe("holding");
  });

  it("says when both tests caught it, and ranks by the worse drop", () => {
    // Windows: 4.0 → 2.0 (−50%). Last 7 days 1.0 vs best 4.0 (−75%).
    const a = assessFatigue(w(500, 4), w(500, 3), w(500, 2), w(100, 1));
    expect(a.caughtBy).toBe("both");
    expect(worstDrop(a)).toBeCloseTo(0.75);
  });

  it("never runs on a launch too new or too small to judge", () => {
    expect(assessFatigue(w(500, 3), win({}), win({}), w(100, 0.5)).tier).toBe("new");
    expect(assessFatigue(w(50, 3), w(40, 3), win({}), w(10, 0.5)).tier).toBe("low");
  });
});

describe("combinePlatformFatigue (the creative page's all-platforms line, list 4.16)", () => {
  const row = (
    launchDate: string,
    days: number,
    sums: [FatigueWindowSums, FatigueWindowSums, FatigueWindowSums, FatigueWindowSums],
    derived = false,
  ) => ({ w1: sums[0], w2: sums[1], w3: sums[2], recent: sums[3], launchDate, derived, daysSinceLaunch: days });

  it("is null for no platforms", () => {
    expect(combinePlatformFatigue([])).toBeNull();
  });

  it("ADDS each platform's windows, then judges the sum", () => {
    // Instagram holds at 4x; Facebook falls 4x → 1x. Summed: w1 ROAS 4,
    // w3 (400 + 100) / 200 = 2.5 → a 37.5% drop: fatigued on the windows.
    const ig = row("2026-10-01", 100, [w(100, 4), w(100, 4), w(100, 4), w(50, 4)]);
    const fb = row("2026-10-10", 91, [w(100, 4), w(100, 2), w(100, 1), w(50, 1)]);
    const all = combinePlatformFatigue([ig, fb])!;
    expect(all.w1.spend).toBe(200);
    expect(all.w3.conversionValue).toBe(500);
    expect(all.recent.spend).toBe(100);
    expect(all.assessment.w3.roas).toBe(2.5);
    expect(all.assessment.tier).toBe("fatigued");
    // The per-platform verdicts it is made of differ — the point of 4.16a.
    expect(assessFatigue(ig.w1, ig.w2, ig.w3, ig.recent).tier).toBe("holding");
  });

  it("takes the earliest platform's launch, and the oldest age", () => {
    const a = row("2026-11-05", 40, [w(100, 3), w(0, 0), w(0, 0), w(0, 0)], true);
    const b = row("2026-10-20", 56, [w(100, 3), w(0, 0), w(0, 0), w(0, 0)]);
    const all = combinePlatformFatigue([a, b])!;
    expect(all.launchDate).toBe("2026-10-20");
    expect(all.derived).toBe(false);
    expect(all.daysSinceLaunch).toBe(56);
  });
});
