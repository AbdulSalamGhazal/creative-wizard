import { describe, expect, it, vi } from "vitest";

/**
 * Budget → Daily, RENDERED (from W1-2…W1-4, 2026-10-23; one page since
 * 2026-12-24). The B-cases are the system audit's reproductions turned into
 * the rule they broke: "Pacing compares against DATA COVERAGE" — each
 * platform (and the store) through ITS OWN last day — and "a total is the SUM
 * of its rows' expectations". Every case failed on the code before the fix.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {}, prefetch: () => {} }),
  usePathname: () => "/budget",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/actions/user-prefs", () => ({
  setFilterPrefs: async () => ({ ok: true }),
  setTableColumns: async () => ({ ok: true }),
  resetTableColumns: async () => ({ ok: true }),
}));
// Static markup can't click a download, so it renders its content inline.
vi.mock("@/components/ui/download-csv-button", async () => {
  const React = await import("react");
  return {
    DownloadCsvButton: ({ csvContent, filename }: { csvContent: string; filename: string }) =>
      React.createElement("pre", { "data-file": filename }, csvContent),
  };
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BudgetDaily } from "@/components/budget/budget-daily";
import { PacingBoard } from "@/components/budget/pacing-board";
import { formatSpend } from "@/components/budget/budget-shared";
import {
  buildPlanSeries,
  buildPlanSpendPerDay,
  buildRangeBoard,
  buildSpendPerDay,
  isoDaysBetween,
  spendInDisplayCurrency,
  trackerCounts,
} from "@/lib/budget";
import { buildCostSeries } from "@/lib/budget-costs";
import type { BudgetPacingSeries, MonthPlanRow } from "@/db/queries/budget";
import type { ExtraCostRow } from "@/db/queries/budget-costs";

const TODAY = "2026-10-23";
const RATE = 3.75;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const ariaOf = (html: string, prefix: string) =>
  [...html.matchAll(new RegExp(`aria-label="(${prefix}:[^"]*)"`, "g"))].map((m) => m[1]!);
/** A platform's PACE rows (the day panel's bars carry its name too, for one day). */
const paceOf = (html: string, platform: string) => ariaOf(html, platform).filter((l) => l.includes("should be"));

/** October 2026, $100/day per planned platform ($3,100 each), linear curve. */
function plan(platforms: string[], over: Partial<MonthPlanRow> = {}): MonthPlanRow {
  return {
    month: "2026-10",
    allocations: platforms.map((platform) => ({ platform, objective: "Awareness", plannedSpend: 3100 })),
    plannedRevenueSar: null,
    reserveSpendUsd: 0,
    dayWeights: {},
    planMode: "curve",
    planDays: [],
    targetRoas: null,
    ...over,
  };
}
const onPlan = (platform: string, through: string) =>
  isoDaysBetween("2026-10-01", through).map((date) => ({
    date,
    platform,
    objective: "Awareness" as const,
    spend: 100,
    // Platform-reported results: 4 purchases worth $300 a day → 3.00× · $25.00.
    purchases: 4 as number | null,
    purchaseValue: 300 as number | null,
  }));
const noRevenue = isoDaysBetween("2026-10-01", "2026-10-31").map((date) => ({ date, revenueSar: 0, orders: 0 }));

function daily(props: {
  month?: string;
  coverage: Record<string, string>;
  series: BudgetPacingSeries;
  plans: MonthPlanRow[];
  costs?: ExtraCostRow[];
  platforms?: string[];
  day?: string;
  storeHorizon?: string | null;
  canManage?: boolean;
  dayview?: "calendar" | "bars" | "table";
}) {
  return renderToStaticMarkup(
    createElement(BudgetDaily, {
      month: props.month ?? "2026-10",
      today: TODAY,
      series: props.series,
      plans: props.plans,
      costs: props.costs ?? [],
      rate: RATE,
      coverage: props.coverage,
      storeHorizon: props.storeHorizon ?? "2026-10-22",
      seedMonth: null,
      canManage: props.canManage ?? false,
      initialDay: props.day ?? null,
      initialPlatforms: props.platforms ?? [],
      view: { dayview: props.dayview ?? "calendar", board: "bars", rank: "plan", group: "platform" },
      brand: "brand-a",
    }),
  );
}

/** A $500 influencer deal on TikTok, Oct 10 and 28, on top of the plan. */
const cost = (over: Partial<ExtraCostRow> = {}): ExtraCostRow => ({
  id: "c1",
  name: "Noura story",
  note: null,
  currency: "USD",
  funding: "on_top",
  days: [
    { date: "2026-10-10", amount: 300 },
    { date: "2026-10-28", amount: 200 },
  ],
  platforms: [{ key: "tiktok", amount: 500 }],
  sources: [],
  takeFrom: null,
  revenueSar: 0,
  paid: null,
  cancelledAt: null,
  createdBy: null,
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  ...over,
});

// Instagram and TikTok each EXACTLY on plan through the day their data covers;
// TikTok's upload lags a week.
const LAGGING = { instagram: "2026-10-22", tiktok: "2026-10-15" };
const laggingSeries: BudgetPacingSeries = {
  spend: [...onPlan("instagram", LAGGING.instagram), ...onPlan("tiktok", LAGGING.tiktok)],
  days: noRevenue,
};

describe("Daily — the spend card anchors each platform to its own day (B-03)", () => {
  it("on-plan spend with one lagging upload reads on track, as the board and the Overview do", () => {
    const html = daily({ coverage: LAGGING, series: laggingSeries, plans: [plan(["instagram", "tiktok"])] });
    const [card] = ariaOf(html, "Spend");
    // Before: "should be $4,400.00 … behind $700.00; projected to end at $5,213.64".
    expect(card).toContain("should be $3,700.00");
    expect(card).toContain("on track");
    expect(card).toContain("projected to end at $6,200.00");
    for (const row of [...paceOf(html, "Instagram"), ...paceOf(html, "TikTok")]) {
      expect(row).toContain("on track");
    }
  });

  it("a planned platform with no data yet expects nothing — the card is live, with no verdict", () => {
    const html = daily({
      coverage: { tiktok: "2026-10-15" },
      series: { spend: onPlan("tiktok", "2026-10-15"), days: noRevenue },
      plans: [plan(["instagram"])], // TikTok spends unplanned; Instagram hasn't reported
    });
    const [card] = ariaOf(html, "Spend");
    expect(card).toContain("$1,500.00 of $3,100.00");
    expect(card).not.toContain("when it starts");
    expect(card).not.toMatch(/behind|ahead/);
  });

  it("a platform filter scopes the anchor too", () => {
    const html = daily({
      coverage: LAGGING,
      series: laggingSeries,
      plans: [plan(["instagram", "tiktok"])],
      platforms: ["tiktok"],
    });
    const [card] = ariaOf(html, "Spend");
    // Before: "should be $2,200.00 by 2026-10-22 … behind" while TikTok's row read on track.
    expect(card).toContain("should be $1,500.00");
    expect(card).toContain("on track");
  });
});

describe("Daily — the month's figures", () => {
  const series: BudgetPacingSeries = {
    spend: onPlan("instagram", "2026-10-22"),
    days: isoDaysBetween("2026-10-01", "2026-10-31").map((date) => ({
      date,
      revenueSar: date <= "2026-10-15" ? 750 : 0,
      orders: date <= "2026-10-15" ? 1 : 0,
    })),
  };
  const month = (over: Partial<MonthPlanRow> = {}, rows = series, rest = {}) =>
    daily({
      series: rows,
      plans: [plan(["instagram"], { plannedRevenueSar: 23_250, ...over })],
      storeHorizon: "2026-10-15",
      coverage: { instagram: "2026-10-22" },
      ...rest,
    });

  it("a month at target with a lagging store upload reads 2.00×, not 1.36× (B-04)", () => {
    const t = text(month());
    const card = t.slice(t.indexOf("ROAS"), t.indexOf("ROAS") + 120);
    expect(card).toContain("2.00× of 2.00× planned");
    expect(card).not.toContain("1.36");
  });

  it("opens on today, with each platform's last upload and the ONE pace board", () => {
    const t = text(month());
    expect(t).toContain("Day 22 of 31");
    expect(t).toContain("Today");
    expect(t).toMatch(/Instagram through Oct 22/);
    expect(t).toMatch(/Store through Oct 15/);
    expect(t.split("Pace by platform")).toHaveLength(2);
    // On plan: nothing wants a decision, so the list isn't drawn.
    expect(t).not.toContain("Needs attention");
  });

  it("a platform far over pace leads Needs attention, with what the reserve can't cover", () => {
    const hot = { ...series, spend: series.spend.map((r) => ({ ...r, spend: 180 })) };
    const t = text(month({ reserveSpendUsd: 1000 }, hot));
    expect(t).toContain("Needs attention");
    // 180 × 31 = 5,580 against 3,100: draws 2,480 of the 1,000 reserve.
    expect(t).toContain("this pace draws $2,480 of $1,000");
    expect(t).toContain("$1,480 over at month end");
    expect(t).toContain("running $180/day");
  });

  it("spend with no plan says so and still shows the days; nothing at all is the empty state", () => {
    const none = { plans: [plan([])], canManage: true };
    const spent = text(month({}, series, none));
    expect(spent).toContain("No plan for October 2026");
    expect(spent).toContain("$2,200");
    const empty = text(month({}, { spend: [], days: noRevenue }, none));
    expect(empty).toContain("No plan for this month yet.");
  });

  it("a platform filter cuts spend only: revenue and ROAS say they are the whole brand", () => {
    const t = text(
      daily({ coverage: LAGGING, series: laggingSeries, plans: [plan(["instagram", "tiktok"])], platforms: ["tiktok"] }),
    );
    expect(t).toContain("Spend · TikTok");
    expect(t).toContain("Revenue · whole brand");
    expect(t).toContain("ROAS · whole brand");
  });
});

describe("Daily — extra costs", () => {
  const props = { coverage: LAGGING, series: laggingSeries, plans: [plan(["instagram", "tiktok"])] };

  it("the card counts the part whose day has come; the pace stays ad money only", () => {
    const html = daily({ ...props, costs: [cost()] });
    const [card] = ariaOf(html, "Spend");
    // $3,700 of ads + the $300 of Oct 10, of $6,200 + $500.
    expect(card).toContain("$4,000.00 of $6,700.00");
    expect(card).toContain("on track");
    expect(paceOf(html, "TikTok").length).toBeGreaterThan(0);
    for (const row of paceOf(html, "TikTok")) expect(row).toContain("on track");
    expect(text(html)).toMatch(/Extra costs \$300 of \$500/);
  });

  it("the day it falls on lists it", () => {
    // The month's own Extra costs card lists it whatever the day: read the day panel.
    const dayPanel = (day: string, heading: string) => {
      const t = text(daily({ ...props, costs: [cost()], day }));
      const from = t.indexOf(heading);
      const to = t.indexOf("Pace by platform");
      expect(from).toBeGreaterThan(-1);
      expect(to).toBeGreaterThan(from);
      return t.slice(from, to);
    };
    expect(dayPanel("2026-10-10", "Oct 10, 2026")).toContain("Noura story");
    expect(dayPanel("2026-10-11", "Oct 11, 2026")).not.toContain("Noura story");
  });

  it("one taken from a platform leaves the total alone, and a cancelled one counts nowhere", () => {
    const taken = cost({ funding: "from_plan", sources: [{ key: "tiktok", amount: 500 }] });
    expect(ariaOf(daily({ ...props, costs: [taken] }), "Spend")[0]).toContain("of $6,200.00");
    const off = cost({ cancelledAt: "2026-10-12T00:00:00Z" });
    expect(ariaOf(daily({ ...props, costs: [off] }), "Spend")[0]).toContain("$3,700.00 of $6,200.00");
  });
});

describe("Pacing board — the Table CSV writes the display currency (B-17)", () => {
  it("a file named …-sar.csv holds SAR, to the cent", () => {
    const allocations = [{ platform: "instagram", objective: "Awareness", plannedSpend: 3000 }];
    const series = buildPlanSeries({
      month: "2026-09", planMode: "curve", allocations, plannedRevenueSar: null,
      dayWeights: {}, planDays: [], targetRoas: null, usdToSarRate: RATE,
    });
    const rows = isoDaysBetween("2026-09-01", "2026-09-30").map((date) => ({
      date, platform: "instagram", objective: "Awareness", spend: 100,
    }));
    const every = () => true;
    const board = buildRangeBoard({
      from: "2026-09-01",
      to: "2026-09-30",
      spendPerDay: buildSpendPerDay(rows, every),
      planSpendPerDay: buildPlanSpendPerDay([series], ["instagram"], every),
      platforms: ["instagram"],
      coverage: { instagram: "2026-09-30" },
      today: TODAY,
    });
    const html = renderToStaticMarkup(
      createElement(PacingBoard, {
        from: "2026-09-01", to: "2026-09-30", title: "Sep 1 – Sep 30",
        rows: board.platforms, totalRows: board.platforms.length, unplanned: new Set<string>(),
        counts: trackerCounts(board.platforms),
        board: "table", rank: "plan", group: "platform", offPace: false,
        onBoard: () => {}, onRank: () => {}, onGroup: () => {}, onBehind: () => {},
        reserve: { kind: "none" },
        costs: buildCostSeries({ costs: [], from: "2026-09-01", to: "2026-09-30", today: TODAY, rate: RATE }),
        fmt: (usd: number) => formatSpend(usd, "SAR", RATE, { whole: true }),
        fmtCents: (usd: number) => formatSpend(usd, "SAR", RATE),
        toDisplay: (usd: number) => spendInDisplayCurrency(usd, "SAR", RATE),
        currency: "SAR", planMonth: "2026-09", canManage: false,
      }),
    );
    const m = html.match(/<pre data-file="([^"]+)">([\s\S]*?)<\/pre>/)!;
    expect(m[1]).toContain("-sar");
    // Before: "Instagram,3000,3000,3000,0,0,," — USD under a SAR filename.
    expect(m[2]).toContain("Instagram,11250,11250,11250,0,0");
    expect(m[2]).not.toContain(",3000,");
  });
});

describe("Daily — a past month's aria anchor names the REAL last day of data (W3)", () => {
  it("September is final (anchored to the 30th), but its data stops on the 25th — and says so", () => {
    const sept = isoDaysBetween("2026-09-01", "2026-09-25").map((date) => ({
      date,
      platform: "instagram",
      objective: "Awareness" as const,
      spend: 100,
      purchases: null,
      purchaseValue: null,
    }));
    const html = daily({
      month: "2026-09",
      coverage: { instagram: "2026-09-25" },
      series: { spend: sept, days: noRevenue },
      plans: [plan(["instagram"], { month: "2026-09" })],
      storeHorizon: "2026-09-25",
    });
    const labels = [...ariaOf(html, "Spend"), ...paceOf(html, "Instagram")];
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      // Before: "… by 2026-09-30 (the last day of data)" — the 30th had no data.
      expect(label).toContain("by 2026-09-30 (data through 2026-09-25)");
      expect(label).not.toContain("(the last day of data)");
    }
  });
});

describe("the month's extra costs card", () => {
  it("carries their total: spent of planned", () => {
    const html = daily({
      coverage: { tiktok: "2026-10-22" },
      series: { spend: onPlan("tiktok", "2026-10-22"), days: noRevenue },
      plans: [plan(["tiktok"])],
      costs: [cost()],
    });
    expect(text(html)).toMatch(/\$300(\.00)? of \$500(\.00)? spent/);
  });
});
