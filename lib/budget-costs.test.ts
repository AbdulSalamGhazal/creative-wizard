import { describe, expect, it } from "vitest";
import { buildPlanSeries } from "@/lib/budget";
import { buildRangeModel } from "@/lib/budget-range";
import {
  buildCostSeries,
  costFigures,
  costLinesBySource,
  costMonthOf,
  costStatus,
  costTotals,
  costsByMonth,
  resolveSplit,
  splitDraftOf,
  costShortfalls,
  netPlanOf,
  revenueToKeepRoas,
  spreadEvenly,
  type CostablePlan,
  type ExtraCost,
} from "@/lib/budget-costs";

const RATE = 4;
const cost = (over: Partial<ExtraCost> = {}): ExtraCost => ({
  id: "c1",
  name: "Sara",
  note: null,
  currency: "USD",
  funding: "on_top",
  days: spreadEvenly(300, ["2026-09-10", "2026-09-11", "2026-09-12"]),
  platforms: [],
  sources: [],
  takeFrom: null,
  revenueSar: 0,
  paid: null,
  cancelledAt: null,
  ...over,
});
const plan: CostablePlan = {
  month: "2026-09",
  allocations: [
    { platform: "tiktok", objective: "Activation", plannedSpend: 3000 },
    { platform: "instagram", objective: "Awareness", plannedSpend: 3000 },
  ],
  plannedRevenueSar: 48_000,
  reserveSpendUsd: 500,
  dayWeights: {},
  planMode: "curve",
  planDays: [],
  targetRoas: null,
};

describe("buildCostSeries", () => {
  const series = (c: ExtraCost, platforms: string[] = []) =>
    buildCostSeries({ costs: [c], from: "2026-09-01", to: "2026-09-30", today: "2026-09-11", rate: RATE, platforms });

  it("counts a cost as spent on the days that have come", () => {
    expect(series(cost()).total).toEqual({ plan: 300, planToDate: 200, actual: 200 });
  });
  it("spreads what was really paid the way it was planned", () => {
    expect(series(cost({ paid: 150 })).total).toEqual({ plan: 300, planToDate: 200, actual: 100 });
  });
  it("reads a SAR deal at the brand's rate", () => {
    expect(series(cost({ currency: "SAR" })).total.plan).toBe(75);
  });
  it("drops a cancelled cost", () => {
    expect(series(cost({ cancelledAt: "2026-09-02T00:00:00Z" })).total.plan).toBe(0);
  });
  it("splits by platform, and a platform filter keeps only that platform's part", () => {
    const split = cost({ platforms: [{ key: "tiktok", amount: 100 }, { key: "snapchat", amount: 200 }] });
    expect(series(split).byPlatform.get("snapchat")?.plan).toBe(200);
    expect(series(split, ["tiktok"]).total.plan).toBe(100);
    expect(series(cost(), ["tiktok"]).total.plan).toBe(0);
  });
  it("only counts the days inside the range — a cost can cross two months", () => {
    const crossing = cost({ days: spreadEvenly(200, ["2026-09-30", "2026-10-01"]) });
    expect(series(crossing).total.plan).toBe(100);
  });
});

describe("netPlanOf", () => {
  /** Names TikTok: comes off TikTok alone. */
  const onTiktok = cost({ funding: "from_plan", platforms: [{ key: "tiktok", amount: 300 }] });
  /** Names no platform: comes off the whole budget. */
  const offTheTop = cost({ funding: "from_plan" });
  const spendOf = (net: CostablePlan, platform: string) =>
    net.allocations.filter((a) => a.platform === platform).reduce((s, a) => s + a.plannedSpend, 0);

  it("takes a cost with no platform off the whole budget, then everyone keeps their share (the user's example)", () => {
    // $42,000 with a 10% reserve; one $100 cost leaves $41,900.
    const month: CostablePlan = {
      ...plan,
      allocations: [
        { platform: "tiktok", objective: "Activation", plannedSpend: 15_372 },
        { platform: "instagram", objective: "Activation", plannedSpend: 10_080 },
        { platform: "facebook", objective: "Activation", plannedSpend: 6_300 },
        { platform: "snapchat", objective: "Activation", plannedSpend: 3_948 },
        { platform: "google", objective: "Activation", plannedSpend: 2_100 },
      ],
      reserveSpendUsd: 4_200,
    };
    const net = netPlanOf(month, [cost({ funding: "from_plan", days: spreadEvenly(100, ["2026-09-10"]) })], RATE);
    expect(spendOf(net, "tiktok")).toBeCloseTo(15_335.4, 6); // 36.6% of 41,900
    expect(spendOf(net, "instagram")).toBeCloseTo(10_056, 6);
    expect(spendOf(net, "google")).toBeCloseTo(2_095, 6);
    // The reserve as stored, with its 10% of the cost beside it: 4,190 left.
    expect([net.reserveSpendUsd, net.reserveTaken]).toEqual([4_200, 10]);
    const ads = net.allocations.reduce((s, a) => s + a.plannedSpend, 0);
    expect(ads + net.reserveSpendUsd - net.reserveTaken).toBeCloseTo(41_900, 6);
    expect(net.short).toEqual([]);
  });
  it("leaves the odd cent in the reserve", () => {
    const net = netPlanOf(plan, [cost({ funding: "from_plan", days: spreadEvenly(100.01, ["2026-09-10"]) })], RATE);
    expect(net.takenByPlatform).toEqual({ tiktok: 46.16, instagram: 46.16 });
    expect(net.reserveTaken).toBe(7.69);
  });
  it("takes a cost that names a platform from that platform alone", () => {
    const net = netPlanOf(plan, [onTiktok], RATE);
    expect(spendOf(net, "tiktok")).toBe(2700);
    expect(spendOf(net, "instagram")).toBe(3000);
    expect([net.reserveSpendUsd, net.reserveTaken]).toEqual([500, 0]);
    expect(buildPlanSeries({ ...net, usdToSarRate: RATE }).plannedRevenueSar).toBeCloseTo(48_000, 1);
  });
  it("splits a cost over the platforms it names, by its own split", () => {
    const both = cost({
      funding: "from_plan",
      platforms: [{ key: "tiktok", amount: 200 }, { key: "instagram", amount: 100 }],
    });
    expect(netPlanOf(plan, [both], RATE).takenByPlatform).toEqual({ tiktok: 200, instagram: 100 });
  });
  it("does not read the per-source picks an older row carries", () => {
    const old = cost({ funding: "from_plan", sources: [{ key: "reserve", amount: 300 }] });
    const net = netPlanOf(plan, [old], RATE);
    // 500 of 6,500 is the reserve's share: $23.08 of the $300, not all of it.
    expect(net.reserveTaken).toBe(23.08);
    expect(net.takenByPlatform).toEqual({ tiktok: 138.46, instagram: 138.46 });
  });
  it("takes it only from the days left when past days are kept", () => {
    const net = netPlanOf(
      plan,
      [{ ...onTiktok, days: spreadEvenly(200, ["2026-09-25"]), platforms: [{ key: "tiktok", amount: 200 }], takeFrom: "2026-09-21" }],
      RATE,
    );
    const perDay = buildPlanSeries({ ...net, usdToSarRate: RATE }).spendDays((p) => p === "tiktok");
    expect(perDay[19]).toBe(100);
    expect(perDay[20]).toBe(80);
  });
  it("lets the others cover a holder with too little left on the open days", () => {
    // From the 30th on, each platform has $100 left; the reserve covers the rest.
    const net = netPlanOf(plan, [{ ...offTheTop, takeFrom: "2026-09-30" }], RATE);
    expect(net.takenByPlatform).toEqual({ tiktok: 100, instagram: 100 });
    expect(net.reserveTaken).toBe(100);
    expect(net.short).toEqual([]);
  });
  it("gives it all back when the cost is cancelled", () => {
    expect(netPlanOf(plan, [{ ...onTiktok, cancelledAt: "x" }], RATE).allocations).toEqual(plan.allocations);
    expect(netPlanOf(plan, [{ ...offTheTop, cancelledAt: "x" }], RATE).reserveTaken).toBe(0);
  });
  it("says how much is short instead of going below zero", () => {
    const big = cost({
      days: spreadEvenly(4000, ["2026-09-10"]),
      funding: "from_plan",
      platforms: [{ key: "tiktok", amount: 4000 }],
    });
    expect(netPlanOf(plan, [big], RATE).short).toEqual([{ source: "tiktok", amount: 1000 }]);
    expect(costShortfalls([plan], [], big, RATE)).toEqual([{ month: "2026-09", source: "tiktok", amount: 1000 }]);
    // Another cost already holds part of TikTok: only the NEW gap is this one's.
    expect(costShortfalls([plan], [onTiktok], big, RATE)[0]?.amount).toBe(1300);
    // More than the whole plan holds.
    const huge = cost({ days: spreadEvenly(7000, ["2026-09-10"]), funding: "from_plan" });
    expect(netPlanOf(plan, [huge], RATE).short).toEqual([{ source: "plan", amount: 500 }]);
  });
});

it("revenueToKeepRoas raises the target at the month's own ROAS", () => {
  // 48,000 SAR over $6,000 → SAR 8 per $1.
  const month = costMonthOf(plan, [], RATE, "2026-11-30");
  expect(revenueToKeepRoas(cost().days, "USD", [month], RATE)).toBe(2400);
  expect(revenueToKeepRoas(cost().days, "SAR", [month], RATE)).toBe(600);
  // Half its days in a month with no plan: they take September's ROAS.
  const crossing = [{ date: "2026-09-30", amount: 150 }, { date: "2026-10-01", amount: 150 }];
  expect(revenueToKeepRoas(crossing, "USD", [month], RATE)).toBe(2400);
  expect(revenueToKeepRoas(crossing, "USD", [], RATE)).toBe(0);
  // What each source still holds, once another cost took its part.
  const other = cost({ funding: "from_plan" });
  expect(costMonthOf(plan, [other], RATE, "2026-11-30").sources).toEqual([
    { key: "instagram", amount: 2861.54, open: 2861.54 },
    { key: "tiktok", amount: 2861.54, open: 2861.54 },
    { key: "reserve", amount: 476.92, open: 476.92 },
  ]);
});

describe("the range model with extra costs", () => {
  const build = (costs: ExtraCost[]) =>
    buildRangeModel({
      from: "2026-09-01",
      to: "2026-09-30",
      series: {
        spend: [{ date: "2026-09-10", platform: "tiktok", objective: "Activation", spend: 1000, purchases: null, purchaseValue: null }],
        days: [{ date: "2026-09-10", revenueSar: 8000, orders: 1 }],
      },
      plans: [plan],
      costs,
      rate: RATE,
      platforms: [],
      coverage: { tiktok: "2026-09-15", instagram: "2026-09-15" },
      storeHorizon: "2026-09-15",
      today: "2026-09-15",
    });

  it("joins the spend total and ROAS, never a platform's pace", () => {
    const without = build([]);
    const model = build([cost({ platforms: [{ key: "tiktok", amount: 300 }], revenueSar: 2400 })]);
    expect(model.card.spend.bar.plan).toBe(6300);
    expect(model.card.spend.bar.actual).toBe(1300);
    expect(model.card.revenue.bar.plan).toBeCloseTo(50_400, 6);
    expect(model.card.roas.actual).toBeCloseTo(8000 / (1300 * RATE), 6);
    expect(model.board.platforms).toEqual(without.board.platforms);
  });
  it("the month's plan ROAS counts a cost still to come; the plan to date does not", () => {
    const later = cost({ days: [{ date: "2026-09-25", amount: 300 }], revenueSar: 0 });
    const { roas } = build([later]).card;
    expect(roas.target).toBeCloseTo(48_000 / (6000 * RATE), 6);
    expect(roas.rangeTarget).toBeCloseTo(48_000 / (6300 * RATE), 6);
  });
  it("shows what is left in the reserve", () => {
    const model = build([cost({ funding: "from_plan" })]);
    // The reserve gives its share of the $300 (500 of 6,500), never all of it.
    expect(model.reserve).toMatchObject({ kind: "month", reserve: 500, taken: 23.08, left: 476.92 });
    // The total did not grow: the plan paid.
    expect(model.card.spend.bar.actual).toBe(1300);
  });
});

describe("splitting a cost in the form", () => {
  const keys = ["tiktok", "instagram", "snapchat"];
  it("is even until someone types, to the cent", () => {
    const parts = resolveSplit({ keys, unit: "pct", typed: null }, 100)!;
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBeCloseTo(100, 2);
    expect(splitDraftOf(parts).typed).toBeNull();
    expect(resolveSplit({ keys: [], unit: "pct", typed: null }, 100)).toEqual([]);
  });
  it("takes percentages or amounts, and says nothing until they add up", () => {
    const two = keys.slice(0, 2);
    expect(resolveSplit({ keys: two, unit: "pct", typed: { tiktok: "70", instagram: "30" } }, 1000)).toEqual([
      { key: "tiktok", amount: 700 },
      { key: "instagram", amount: 300 },
    ]);
    expect(resolveSplit({ keys: two, unit: "pct", typed: { tiktok: "70" } }, 1000)).toBeNull();
    const draft = { keys: two, unit: "amount" as const, typed: { tiktok: "250", instagram: "750" } };
    const parts = resolveSplit(draft, 1000)!;
    expect(splitDraftOf(parts)).toEqual(draft);
    expect(resolveSplit(draft, 900)).toBeNull();
  });
});

it("knows whether a cost is ahead, running, done or cancelled", () => {
  const c = cost({ days: [{ date: "2026-12-05", amount: 5 }, { date: "2026-12-07", amount: 5 }] });
  expect(costStatus(c, "2026-12-04")).toBe("upcoming");
  expect(costStatus(c, "2026-12-06")).toBe("running");
  expect(costStatus(c, "2026-12-08")).toBe("done");
  expect(costStatus({ ...c, cancelledAt: "2026-12-01T00:00:00Z" }, "2026-12-06")).toBe("cancelled");
});

describe("the Extra costs page's figures", () => {
  const crossing = cost({ days: spreadEvenly(400, ["2026-09-29", "2026-09-30", "2026-10-01", "2026-10-02"]) });

  it("splits a cost at today, and at what was really paid", () => {
    expect(costFigures(crossing, "2026-09-30", RATE)).toEqual({ planned: 400, spent: 200, toCome: 200, difference: 0 });
    expect(costFigures({ ...crossing, paid: 300 }, "2026-09-30", RATE)).toEqual({
      planned: 400,
      spent: 150,
      toCome: 150,
      difference: -100,
    });
    expect(costFigures({ ...crossing, cancelledAt: "x" }, "2026-09-30", RATE).planned).toBe(0);
    expect(costFigures({ ...crossing, currency: "SAR" }, "2026-09-30", RATE).planned).toBe(100);
    // A SAR deal reads back as itself, at a rate that doesn't divide it.
    const sar = cost({ currency: "SAR", days: [{ date: "2026-09-20", amount: 3750 }] });
    expect(costTotals([sar, cost({ days: [{ date: "2026-09-20", amount: 1000 }] })], "2026-09-30", 3.77).planned * 3.77).toBeCloseTo(7520, 4);
  });

  it("puts each month's part in its own month, newest first", () => {
    const taken = cost({ id: "c2", funding: "from_plan" });
    const rows = costsByMonth([crossing, taken, cost({ cancelledAt: "x" })], "2026-09-30", RATE);
    expect(rows.map((r) => [r.month, r.count, r.planned, r.onTop, r.fromPlan])).toEqual([
      ["2026-10", 1, 200, 200, 0],
      ["2026-09", 2, 500, 200, 300],
    ]);
  });
});

describe("costLinesBySource", () => {
  it("says what each row gives to each cost, and keeps a cancelled one apart", () => {
    const from = (over: Partial<ExtraCost>) => cost({ funding: "from_plan", ...over });
    const tiktok = [{ key: "tiktok", amount: 300 }];
    const lines = costLinesBySource(
      plan,
      [
        from({ id: "a", name: "Reem", platforms: tiktok }),
        from({ id: "b", name: "Shoot" }),
        from({ id: "c", name: "Prizes", platforms: tiktok, cancelledAt: "2026-09-02" }),
        cost({ id: "d", name: "On top" }),
      ],
      RATE,
    );
    expect(lines.tiktok).toEqual([
      { costId: "b", name: "Shoot", amount: 138.46, cancelled: false },
      { costId: "a", name: "Reem", amount: 300, cancelled: false },
      { costId: "c", name: "Prizes", amount: 300, cancelled: true },
    ]);
    expect(lines.instagram).toEqual([{ costId: "b", name: "Shoot", amount: 138.46, cancelled: false }]);
    expect(lines.reserve).toEqual([{ costId: "b", name: "Shoot", amount: 23.08, cancelled: false }]);
    expect(costLinesBySource(plan, [cost()], RATE)).toEqual({});
  });
});
