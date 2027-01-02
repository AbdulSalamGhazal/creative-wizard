import { describe, expect, it } from "vitest";
import {
  chartDates,
  compareDates,
  daysOf,
  funnelWindows,
  inRange,
  missedConversions,
  notReporting,
  parseCompare,
  readDates,
  silentSteps,
  stageCost,
  stepBlame,
  stretch,
  stepsOf,
  sumDays,
  type FunnelDayRow,
} from "@/lib/funnel-days";

/** One record: its step pairs follow from which counts it carries. */
const row = (date: string, platform: string, o: Partial<FunnelDayRow> = {}): FunnelDayRow => {
  const c = {
    spend: 10,
    conversionValue: 40,
    impressions: 1000,
    clicks: 100,
    landingPageViews: 80,
    addToCart: 20,
    addPayment: 10,
    conversions: 5,
    ...o,
  };
  const both = (a: number | null, b: number | null) => (a === null || b === null ? null : a);
  return {
    date,
    platform,
    atcOut: both(c.addToCart, c.landingPageViews),
    atcIn: both(c.landingPageViews, c.addToCart),
    atcSpend: c.addToCart === null ? null : c.spend,
    apOut: both(c.addPayment, c.addToCart),
    apIn: both(c.addToCart, c.addPayment),
    apSpend: c.addPayment === null ? null : c.spend,
    buyOut: both(c.conversions, c.addPayment),
    buyIn: both(c.addPayment, c.conversions),
    ...c,
  };
};

describe("sumDays", () => {
  it("is total over total, never a mean of days", () => {
    const t = sumDays([
      row("2026-12-01", "instagram", { impressions: 1000, clicks: 100 }),
      row("2026-12-02", "instagram", { impressions: 9000, clicks: 90 }),
    ])!;
    expect(t.ctr).toBeCloseTo(190 / 10000, 9);
    expect(t.days).toBe(2);
    expect(t.roas).toBe(4);
    expect(t.cpm).toBe(2);
  });

  it("counts a day once however many platforms ran on it", () => {
    expect(sumDays([row("2026-12-01", "instagram"), row("2026-12-01", "tiktok")])!.days).toBe(1);
  });

  it("no rows is no window; an unreported step has no rate; a zero divisor has none either", () => {
    expect(sumDays([])).toBeNull();
    const t = sumDays([row("2026-12-01", "instagram", { addToCart: null, addPayment: 0 })])!;
    expect(t.atcRate).toBeNull();
    expect(t.apRate).toBeNull();
    expect(t.purchaseRate).toBeNull();
    expect(t.cvr).toBeCloseTo(5 / 80, 9);
  });
});

describe("a rate counts only the records that carry both steps", () => {
  const rows = [
    row("2026-12-01", "instagram", { landingPageViews: 100, addToCart: 20, addPayment: 10, conversions: 8 }),
    row("2026-12-01", "facebook", { landingPageViews: 100, addToCart: null, addPayment: null, conversions: 40 }),
  ];
  const t = sumDays(rows)!;

  it("so the missing records move neither side", () => {
    expect(t.atcRate).toBeCloseTo(0.2, 9);
    expect(t.purchaseRate).toBeCloseTo(0.8, 9); // not 48 / 10
    expect(t.conversions).toBe(48);
    expect(stepsOf(t).at(-1)).toMatchObject({ arrived: 10, wentOn: 8 });
  });

  it("names who is out of a step, and costs it on the spend that reports it", () => {
    expect(notReporting(rows, "landingPageViews", "addToCart")).toEqual(["facebook"]);
    expect(notReporting(rows, "clicks", "landingPageViews")).toEqual([]);
    expect(stageCost(t, "addToCart")).toBeCloseTo(10 / 20, 9);
    expect(stageCost(t, "clicks")).toBeCloseTo(20 / 200, 9);
  });
});

describe("a step reported only as zeros", () => {
  const zero = { addToCart: 0, addPayment: 0, conversions: 5 };

  it("is not reported when the platform still has conversions", () => {
    expect(silentSteps([row("2026-12-01", "tiktok", zero)])).toEqual({ addToCart: ["tiktok"], addPayment: ["tiktok"] });
    expect(silentSteps([row("2026-12-01", "tiktok", { ...zero, conversions: 0 })]).addToCart).toEqual([]);
    // One day with a cart event: the platform measures it, so a zero is a zero.
    expect(silentSteps([row("2026-12-01", "tiktok", zero), row("2026-12-02", "tiktok")]).addToCart).toEqual([]);
  });

  it("leaves the step but not the other figures, each window on its own evidence", () => {
    const range = { from: "2026-12-02", to: "2026-12-02" };
    const w = funnelWindows(
      [row("2026-12-01", "tiktok"), row("2026-12-02", "tiktok", zero), row("2026-12-02", "instagram")],
      range,
      { from: "2026-12-01", to: "2026-12-01" },
      chartDates(range),
    );
    expect(sumDays(w.now)).toMatchObject({ conversions: 10, addToCart: 20, atcRate: 0.25, purchaseRate: 0.5 });
    expect(sumDays(w.before)!.addToCart).toBe(20);
    expect(w.all).toHaveLength(3);
  });

  it("a day in both windows is listed once, and far days are dropped", () => {
    const rows = ["2026-09-01", "2026-12-01", "2026-12-02"].map((d) => row(d, "instagram"));
    const range = { from: "2026-12-01", to: "2026-12-02" };
    const w = funnelWindows(rows, range, { from: "2026-12-02", to: "2026-12-02" }, chartDates(range));
    expect(w.before).toHaveLength(1);
    expect(w.all.map((r) => r.date).sort()).toEqual(["2026-12-01", "2026-12-02"]);
  });
});

describe("missedConversions", () => {
  it("carries the people who stopped through the later steps", () => {
    const t = sumDays([row("2026-12-01", "instagram", { landingPageViews: 1000, addToCart: 100, addPayment: 50, conversions: 25 })])!;
    const fall = { from: "landingPageViews", to: "addToCart", now: 0.1, before: 0.2 } as const;
    expect(missedConversions(t, fall)).toBe(25); // 100 more carts, at 50% and 50%
    expect(missedConversions(t, { ...fall, before: 0.1001 })).toBeNull();
  });
});

describe("the dates", () => {
  const week = { from: "2026-12-25", to: "2026-12-31" };
  const day = { from: "2026-12-31", to: "2026-12-31" };

  it("before is the same length, right before", () => {
    expect(compareDates(week, "before")).toEqual({ from: "2026-12-18", to: "2026-12-24" });
    expect(compareDates(day, "before")).toEqual({ from: "2026-12-30", to: "2026-12-30" });
    expect(compareDates(week, "none")).toBeNull();
  });

  it("custom dates are read as picked; anything unreal is refused", () => {
    const own = { from: "2026-11-01", to: "2026-11-20" };
    expect(parseCompare("2026-11-01..2026-11-20")).toEqual(own);
    expect(compareDates(week, own)).toEqual(own);
    for (const bad of ["2026-02-30..2026-03-01", "2026-12-02..2026-12-01", "2026-12-01", "yesterday", "a..b..c"])
      expect(parseCompare(bad), bad).toBeNull();
    expect(parseCompare("none")).toBe("none");
  });

  it("dates after the range are read too", () => {
    expect(readDates(week, { from: "2027-01-01", to: "2027-01-03" }).to).toBe("2027-01-03");
  });

  it("the list a short range was picked from stays while it is short and inside", () => {
    const list = { from: "2026-12-01", to: "2026-12-31" };
    expect(chartDates(day, list)).toEqual({ ...list, same: false });
    expect(chartDates(week, list)).toEqual({ ...week, same: true });
    expect(chartDates({ from: "2027-01-02", to: "2027-01-02" }, list).to).toBe("2027-01-02");
  });

  it("stretch reaches the day pressed, either way", () => {
    expect(stretch(day, "2026-12-29")).toEqual({ from: "2026-12-29", to: "2026-12-31" });
    expect(stretch(day, "2027-01-02")).toEqual({ from: "2026-12-31", to: "2027-01-02" });
  });

  it("weekday lands on the same weekdays and never overlaps the range", () => {
    expect(compareDates(day, "weekday")).toEqual({ from: "2026-12-24", to: "2026-12-24" });
    const ten = { from: "2026-12-22", to: "2026-12-31" };
    expect(compareDates(ten, "weekday")).toEqual({ from: "2026-12-08", to: "2026-12-17" });
  });

  it("a short range is drawn inside its two weeks", () => {
    expect(chartDates(week)).toEqual({ ...week, same: true });
    expect(chartDates(day)).toEqual({ from: "2026-12-18", to: "2026-12-31", same: false });
  });

  it("reads far enough back for the comparison and for the week before", () => {
    expect(readDates(week, null).from).toBe("2026-12-18");
    expect(readDates(day, compareDates(day, "before")).from).toBe("2026-12-11");
    const month = { from: "2026-12-01", to: "2026-12-31" };
    expect(readDates(month, compareDates(month, "before")).from).toBe("2026-10-31");
  });

  it("daysOf lists every day, results or not", () => {
    expect(daysOf({ from: "2026-12-30", to: "2027-01-01" })).toEqual(["2026-12-30", "2026-12-31", "2027-01-01"]);
  });
});

describe("stepsOf", () => {
  it("joins the neighbours of a stage nobody reports", () => {
    const t = sumDays([row("2026-12-01", "instagram", { addToCart: null, addPayment: null })])!;
    expect(stepsOf(t).map((s) => s.key)).toEqual([
      "impressions>clicks",
      "clicks>landingPageViews",
      "landingPageViews>conversions",
    ]);
  });

  it("says who arrived and who went on", () => {
    const t = sumDays([row("2026-12-01", "instagram")])!;
    expect(stepsOf(t)[2]).toMatchObject({ arrived: 80, wentOn: 20, rate: 0.25 });
  });
});

describe("stepBlame", () => {
  it("is the platform that lost the most people, not the steepest rate", () => {
    const before = [row("2026-12-01", "instagram", { landingPageViews: 1000, addToCart: 200 }), row("2026-12-01", "tiktok", { landingPageViews: 10, addToCart: 5 })];
    const now = [row("2026-12-02", "instagram", { landingPageViews: 1000, addToCart: 150 }), row("2026-12-02", "tiktok", { landingPageViews: 10, addToCart: 1 })];
    expect(stepBlame(now, before, "landingPageViews", "addToCart")).toEqual({ platform: "instagram", now: 0.15, before: 0.2 });
  });

  it("is nobody when no platform fell, or none ran before", () => {
    const rows = [row("2026-12-01", "instagram")];
    expect(stepBlame(rows, rows, "landingPageViews", "addToCart")).toBeNull();
    expect(stepBlame(rows, [], "landingPageViews", "addToCart")).toBeNull();
  });
});

describe("inRange", () => {
  it("includes both ends", () => {
    const rows = ["2026-12-01", "2026-12-02", "2026-12-03"].map((d) => row(d, "instagram"));
    expect(inRange(rows, { from: "2026-12-01", to: "2026-12-02" })).toHaveLength(2);
  });
});
