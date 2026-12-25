import { describe, expect, it } from "vitest";
import type { MonthPlanRow } from "@/db/queries/budget";
import { isoDaysBetween } from "@/lib/budget";
import { buildRangeModel, type RangeModelInput } from "@/lib/budget-range";
import { toldParts, alertKey, alertOf } from "@/lib/home-alerts";
import {
  budgetWindow,
  greeting,
  homeAccess,
  homeDays,
  homeRange,
  homeTotals,
  homeYesterday,
  isOverviewLink,
  rangeWords,
  spendOnDay,
} from "@/lib/home";
import {
  HOME_MAX,
  factsWanted,
  homeItems,
  quietHoursAllowed,
  visibleHomeItems,
  type HomeFacts,
} from "@/lib/home-attention";

const TODAY = "2026-10-23";
const FROM = "2026-10-01";
const TO = "2026-10-31";
const RATE = 3.75;

/** $100 a day per platform. */
const plan = (platforms: string[], over: Partial<MonthPlanRow> = {}): MonthPlanRow => ({
  month: "2026-10",
  allocations: platforms.map((platform) => ({ platform, objective: "Awareness", plannedSpend: 3100 })),
  plannedRevenueSar: 23_250,
  reserveSpendUsd: 0,
  dayWeights: {},
  planMode: "curve",
  planDays: [],
  targetRoas: null,
  ...over,
});
const spend = (platform: string, through: string, perDay = 100) =>
  isoDaysBetween(FROM, through).map((date) => ({
    date,
    platform,
    objective: "Awareness" as const,
    spend: perDay,
    purchases: null,
    purchaseValue: null,
  }));
const revenue = (through: string, perDay = 750) =>
  isoDaysBetween(FROM, TO).map((date) => ({ date, revenueSar: date <= through ? perDay : 0, orders: 1 }));
const model = (over: Partial<RangeModelInput> = {}) =>
  buildRangeModel({
    from: FROM,
    to: TO,
    series: { spend: [...spend("instagram", "2026-10-22"), ...spend("tiktok", "2026-10-21")], days: revenue(TODAY) },
    plans: [plan(["instagram", "tiktok"])],
    rate: RATE,
    platforms: [],
    coverage: { instagram: "2026-10-22", tiktok: "2026-10-21" },
    storeHorizon: TODAY,
    today: TODAY,
    ...over,
  });

describe("Home's dates", () => {
  it("opens on this month so far, judged as Budget judges the whole month", () => {
    const range = homeRange(undefined, null, TODAY);
    expect(range).toEqual({ from: FROM, to: TODAY });
    expect(budgetWindow(range, TODAY)).toEqual({ from: FROM, to: TO, month: "October 2026" });
    expect(budgetWindow({ from: "2026-10-05", to: "2026-10-09" }, TODAY).month).toBeNull();
  });
  it("names a range, with its years when they differ", () => {
    expect(rangeWords({ from: "2026-10-01", to: "2026-10-09" })).toBe("Oct 1 – Oct 9");
    expect(rangeWords({ from: "2025-10-01", to: "2026-10-09" })).toBe("Oct 1, 2025 – Oct 9, 2026");
    expect(rangeWords({ from: "2026-10-09", to: "2026-10-09" })).toBe("Oct 9, 2026");
  });
  it("sends the Overview's old links on, and keeps its own", () => {
    expect(isOverviewLink({ from: FROM, to: TO })).toBe(false);
    expect(isOverviewLink({ from: FROM, platforms: "tiktok" })).toBe(true);
    expect(isOverviewLink({ sv: "1" })).toBe(true);
  });
});

describe("a day that isn't in yet is never a zero", () => {
  it("counts the running platforms that are uploaded", () => {
    const m = model();
    expect(spendOnDay(m, "2026-10-21")).toEqual({ spendUsd: 200, uploaded: 2, running: 2 });
    expect(spendOnDay(m, "2026-10-22")).toEqual({ spendUsd: 100, uploaded: 1, running: 2 });
    expect(spendOnDay(m, TODAY)).toEqual({ spendUsd: null, uploaded: 0, running: 2 });
  });
  it("draws up to today, and breaks where nothing is in", () => {
    const days = homeDays(model({ storeHorizon: "2026-10-22" }), { from: FROM, to: TO }, "2026-10-22", TODAY);
    expect(days).toHaveLength(23);
    expect(days.at(-1)).toMatchObject({ day: TODAY, spendUsd: null, revenueSar: null });
    expect(homeDays(model(), { from: "2026-10-24", to: TO }, TODAY, TODAY)).toEqual([]);
  });
  it("yesterday's ROAS waits for every platform", () => {
    expect(homeYesterday(model(), RATE, TODAY, TODAY)).toMatchObject({ spendUsd: 100, uploaded: 1, running: 2, revenueSar: 750, roas: null });
    const whole = model({
      series: { spend: [...spend("instagram", "2026-10-22"), ...spend("tiktok", "2026-10-22")], days: revenue(TODAY) },
      coverage: { instagram: "2026-10-22", tiktok: "2026-10-22" },
    });
    expect(homeYesterday(whole, RATE, TODAY, TODAY).roas).toBeCloseTo(1, 6);
  });
});

describe("what each person's cards say", () => {
  it("the parts add up to the spend", () => {
    const t = homeTotals(model(), true);
    expect(t.spend).toBe(4300);
    expect(t.parts.reduce((s, p) => s + p.usd, 0)).toBe(4300);
    expect(t.parts.map((p) => p.key)).toEqual(["instagram", "tiktok"]);
  });
  it("days not planned yet are left out beside the plan, and counted without it", () => {
    // Only the first ten days are planned; the rest were left for later.
    const m = model({
      plans: [
        plan([], {
          allocations: [{ platform: "instagram", objective: "Awareness", plannedSpend: 1000 }],
          planMode: "daily",
          planDays: Array.from({ length: 10 }, (_, i) => ({ day: i + 1, platform: "instagram", objective: "Awareness" as const, plannedSpend: 100 })),
          unplannedDays: Array.from({ length: 21 }, (_, i) => i + 11),
        }),
      ],
    });
    const all = homeTotals(m, false);
    expect(all.spend).toBe(4300);
    expect(all.parts.reduce((s, p) => s + p.usd, 0)).toBe(4300);
    const judged = homeTotals(m, true);
    expect(m.card.spend.outside.amount).toBeGreaterThan(0);
    expect(judged.spend! + m.card.spend.outside.amount).toBe(4300);
    expect(judged.parts.reduce((s, p) => s + p.usd, 0)).toBe(judged.spend);
  });
  it("nothing uploaded is no figure", () => {
    expect(homeTotals(model({ series: { spend: [], days: revenue(TODAY, 0) }, coverage: {}, storeHorizon: null, plans: [] }), true)).toMatchObject({
      spend: null,
      revenue: null,
      roas: null,
      parts: [],
    });
    // A month that is over is no different: judged to its end, but nothing came in.
    const past = model({ series: { spend: [], days: revenue(TODAY, 0) }, coverage: {}, storeHorizon: null, plans: [], today: "2026-12-05" });
    expect(homeTotals(past, true)).toMatchObject({ spend: null, revenue: null });
  });
  it("a part opens with the page its number comes from", () => {
    const only = (...p: string[]) => homeAccess((x) => p.includes(x));
    expect(only("open.budget_daily")).toEqual({ plan: true, spend: true, revenue: true, cml: false });
    expect(only("open.ads")).toEqual({ plan: false, spend: true, revenue: false, cml: false });
    expect(only("open.orders")).toEqual({ plan: false, spend: false, revenue: true, cml: false });
    expect(only("open.price_results")).toEqual({ plan: false, spend: false, revenue: false, cml: true });
  });
});

const facts = (over: Partial<HomeFacts> = {}): HomeFacts => ({
  today: TODAY,
  now: "2026-10-23T09:00:00Z",
  month: model(),
  coverage: { instagram: "2026-10-22", tiktok: "2026-10-21" },
  recentPlatforms: ["instagram", "tiktok"],
  orders: { lastAt: "2026-10-23T08:00:00Z", count: 400, longestGapHours: 7 },
  uncosted: [],
  cml: null,
  tired: [],
  ...over,
});
const kinds = (f: HomeFacts) => homeItems(f).map((i) => i.kind);

describe("what needs action now", () => {
  it("a month on its plan has nothing to say", () => {
    expect(homeItems(facts())).toEqual([]);
  });

  it("ads: two whole days without an upload, not one, and only from a platform still running", () => {
    // Yesterday and the day before are missing.
    expect(homeItems(facts({ coverage: { instagram: "2026-10-22", tiktok: "2026-10-20" } }))[0]).toEqual({
      kind: "ads",
      platforms: [{ platform: "tiktok", lastDay: "2026-10-20" }],
    });
    // Nobody plans it or has spent on it for a week: it stopped, it isn't missing.
    expect(kinds(facts({ month: null, recentPlatforms: ["instagram"], coverage: { instagram: "2026-10-22", snapchat: "2026-08-01" } }))).toEqual([]);
    // Planned and never uploaded.
    expect(homeItems(facts({ coverage: { instagram: "2026-10-22" }, recentPlatforms: [] }))[0]).toMatchObject({
      platforms: [{ platform: "tiktok", lastDay: null }],
    });
  });

  it("orders: longer than this store's own normal, never sooner than 12 hours", () => {
    const quiet = (lastAt: string, longestGapHours: number, count = 400) => kinds(facts({ orders: { lastAt, longestGapHours, count } }));
    expect(quietHoursAllowed({ lastAt: "", count: 1, longestGapHours: 5 })).toBe(12);
    expect(quiet("2026-10-22T20:00:00Z", 7)).toEqual(["orders"]); // 13 h, allowed 12
    expect(quiet("2026-10-22T20:00:00Z", 10)).toEqual([]); // allowed 15
    // A slow store that goes days between orders is not down after one.
    expect(quiet("2026-10-21T09:00:00Z", 66)).toEqual([]);
    expect(quiet("2026-10-21T09:00:00Z", 7, 4)).toEqual([]); // too few to learn from
  });

  it("spend: more than 10% off either way, once three days are uploaded", () => {
    const at = (perDay: number, through = "2026-10-22") =>
      facts({
        month: model({
          plans: [plan(["instagram"])],
          series: { spend: spend("instagram", through, perDay), days: revenue(TODAY) },
          coverage: { instagram: through },
        }),
        coverage: { instagram: "2026-10-22" },
        recentPlatforms: ["instagram"],
      });
    expect(kinds(at(110))).toEqual([]);
    expect(homeItems(at(111))[0]).toMatchObject({ kind: "off_plan", month: "2026-10", deviation: expect.closeTo(0.11, 6) });
    expect(homeItems(at(80))[0]).toMatchObject({ kind: "off_plan", deviation: expect.closeTo(-0.2, 6) });
    expect(kinds(at(200, "2026-10-02"))).toEqual([]);
  });

  it("a platform 10 points off its share of the ad money, while the total is on plan", () => {
    const m = model({
      series: { spend: [...spend("instagram", "2026-10-22", 125), ...spend("tiktok", "2026-10-22", 75)], days: revenue(TODAY) },
      coverage: { instagram: "2026-10-22", tiktok: "2026-10-22" },
    });
    const [item] = homeItems(facts({ month: m, coverage: { instagram: "2026-10-22", tiktok: "2026-10-22" } }));
    expect(item).toMatchObject({ kind: "share", platforms: [{ platform: "instagram", actual: 0.625, plan: 0.5 }, { platform: "tiktok" }] });
  });

  it("names a product once, however many store items carry its name", () => {
    expect(homeItems(facts({ uncosted: ["خاتم", "ساعة", "خاتم"] }))).toEqual([{ kind: "cost", products: ["خاتم", "ساعة"] }]);
  });

  it("orders them by weight, shows five at most, and only what the person can open", () => {
    const all = homeItems(
      facts({
        month: model({
          series: { spend: [...spend("instagram", "2026-10-22", 180), ...spend("tiktok", "2026-10-20", 100)], days: revenue(TODAY) },
          coverage: { instagram: "2026-10-22", tiktok: "2026-10-20" },
        }),
        coverage: { instagram: "2026-10-22", tiktok: "2026-10-20" },
        orders: { lastAt: "2026-10-20T08:00:00Z", count: 400, longestGapHours: 7 },
        uncosted: ["عطر"],
        cml: { pct: 0.2, target: 0.3 },
        tired: [{ name: "Hook 01", platform: "tiktok" }],
      }),
    );
    expect(all.map((i) => i.kind)).toEqual(["orders", "ads", "cost", "off_plan", "cml", "share", "tired"]);
    expect(visibleHomeItems(all, () => true)).toHaveLength(HOME_MAX);
    expect(visibleHomeItems(all, (p) => p === "open.fatigue").map((i) => i.kind)).toEqual(["tired"]);
  });

  it("asks for nothing the person couldn't be shown", () => {
    expect(factsWanted(() => false)).toBeNull();
    expect(factsWanted((p) => p === "open.fatigue")).toEqual({ orders: false, budget: false, results: false, tired: true });
  });
});

describe("the alerts", () => {
  it("only four of Home's lines are alerts", () => {
    expect(alertOf({ kind: "tired", creatives: [] })).toBeNull();
    expect(alertOf({ kind: "cml", pct: 0.2, target: 0.3 })).toBeNull();
    expect(alertOf({ kind: "share", platforms: [] })).toBeNull();
  });

  it("a stored key gives its parts back, whoever it was sent to", () => {
    const alert = alertOf({
      kind: "ads",
      platforms: [
        { platform: "tiktok", lastDay: "2026-10-20" },
        { platform: "snapchat", lastDay: null },
      ],
    })!;
    const stored = `${alertKey(alert.event, alert.parts)}:11111111-1111-1111-1111-111111111111`;
    expect([...toldParts([stored])]).toEqual(["tiktok@2026-10-20", "snapchat@never"]);
    expect(alert.text(alert.parts.slice(0, 1)).title).toBe("Ads not uploaded: TikTok (last Oct 20)");
  });

  it("the month tells each direction once", () => {
    const at = (deviation: number) => alertOf({ kind: "off_plan", month: "2026-10", deviation, delta: deviation * 1000 })!;
    expect(at(0.12).parts[0]!.key).toBe(at(0.3).parts[0]!.key);
    expect(at(-0.12).parts[0]!.key).not.toBe(at(0.12).parts[0]!.key);
    expect(at(-0.12).text([]).title).toBe("October 2026 spend is 12% below plan");
  });
});

describe("greeting", () => {
  it("goes by the hour in Riyadh and the first name", () => {
    expect(greeting("Salma Ghazal", new Date("2026-12-25T04:00:00Z"))).toBe("Good morning, Salma");
    expect(greeting("Salma", new Date("2026-12-25T09:00:00Z"))).toBe("Good afternoon, Salma");
    expect(greeting(null, new Date("2026-12-25T21:30:00Z"))).toBe("Good evening");
  });
});
