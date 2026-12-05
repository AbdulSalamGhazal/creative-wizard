import { describe, expect, it } from "vitest";
import { buildBudgetModel, type ObservationIn, type SpendIn } from "@/lib/campaign-budget-model";
import { utilizationBand, wholePct } from "@/lib/campaign-budget";

const obs = (ownerName: string, date: string, amount: number, createdAt = `${date}T12:00:00Z`): ObservationIn => ({
  ownerName,
  date,
  amount,
  createdAt,
  fileName: `export-${date}.csv`,
});
const sp = (ownerName: string, date: string, spend: number): SpendIn => ({ ownerName, date, spend });

const DAILY_CBO = { level: "campaign" as const, type: "daily" as const, endDate: null };
const DAILY_ADSET = { level: "adset" as const, type: "daily" as const, endDate: null };

describe("buildBudgetModel — daily", () => {
  it("carries a budget forward and counts only the days that have one", () => {
    const m = buildBudgetModel({
      setup: DAILY_CBO,
      ownerNames: [""],
      observations: [obs("", "2026-12-02", 100), obs("", "2026-12-04", 200)],
      spend: [
        sp("", "2026-12-01", 50), // before any budget: not counted
        sp("", "2026-12-02", 90),
        sp("", "2026-12-03", 80),
        sp("", "2026-12-04", 150),
      ],
      range: { from: "2026-12-01", to: "2026-12-04" },
      today: "2026-12-04",
    });
    // Budgets 100 + 100 (carried) + 200; spend 90 + 80 + 150.
    expect(m.total.budget).toBe(400);
    expect(m.total.spend).toBe(320);
    expect(m.total.utilization).toBeCloseTo(0.8);
    expect(m.total.band).toBe("normal");
    expect(m.total.current).toBe(200);
    expect(m.daily.map((d) => d.budget)).toEqual([null, 100, 100, 200]);
    expect(m.daily.map((d) => d.spend)).toEqual([50, 90, 80, 150]);
    expect(m.lastRecorded).toBe("2026-12-04");
  });

  it("is a weighted ratio of sums across ad sets, never a mean of their ratios", () => {
    const m = buildBudgetModel({
      setup: DAILY_ADSET,
      ownerNames: ["A", "B"],
      observations: [obs("A", "2026-12-01", 100), obs("B", "2026-12-01", 1000)],
      spend: [sp("A", "2026-12-01", 100), sp("B", "2026-12-01", 500)],
      range: { from: "2026-12-01", to: "2026-12-01" },
      today: "2026-12-01",
    });
    const a = m.owners.find((o) => o.ownerName === "A")!;
    const b = m.owners.find((o) => o.ownerName === "B")!;
    expect(a.utilization).toBe(1);
    expect(a.band).toBe("capped");
    expect(b.utilization).toBe(0.5);
    expect(b.band).toBe("under");
    // 600 / 1100, not (1 + 0.5) / 2.
    expect(m.total.utilization).toBeCloseTo(600 / 1100);
    expect(m.total.current).toBe(1100);
  });

  it("keeps the latest write when two uploads recorded the same day", () => {
    const m = buildBudgetModel({
      setup: DAILY_CBO,
      ownerNames: [""],
      observations: [
        obs("", "2026-12-01", 100, "2026-12-01T10:00:00Z"),
        obs("", "2026-12-01", 150, "2026-12-01T18:00:00Z"),
      ],
      spend: [],
      range: { from: "2026-12-01", to: "2026-12-01" },
      today: "2026-12-01",
    });
    expect(m.total.current).toBe(150);
    expect(m.changes).toHaveLength(1);
    expect(m.changes[0]).toMatchObject({ from: null, to: 150 });
  });

  it("logs changes newest first and skips repeats of the same amount", () => {
    const m = buildBudgetModel({
      setup: DAILY_CBO,
      ownerNames: [""],
      observations: [
        obs("", "2026-11-01", 100),
        obs("", "2026-11-02", 100),
        obs("", "2026-11-05", 250),
      ],
      spend: [],
      range: { from: "2026-11-01", to: "2026-11-05" },
      today: "2026-11-05",
    });
    expect(m.changes.map((c) => [c.date, c.from, c.to])).toEqual([
      ["2026-11-05", 100, 250],
      ["2026-11-01", null, 100],
    ]);
  });

  it("lists an ad set with no recording yet, with no figure", () => {
    const m = buildBudgetModel({
      setup: DAILY_ADSET,
      ownerNames: ["A", "B"],
      observations: [obs("A", "2026-12-01", 100)],
      spend: [sp("B", "2026-12-01", 40)],
      range: { from: "2026-12-01", to: "2026-12-01" },
      today: "2026-12-01",
    });
    const b = m.owners.find((o) => o.ownerName === "B")!;
    expect(b.current).toBeNull();
    expect(b.utilization).toBeNull();
    expect(m.total.current).toBe(100);
  });
});

describe("a stopped ad set (audit, 2026-12-05)", () => {
  // A stopped on 12-02 at $100; B runs on at $50.
  const input = {
    setup: DAILY_ADSET,
    ownerNames: ["A", "B"],
    observations: [obs("A", "2026-12-01", 100), obs("B", "2026-12-01", 50)],
    spend: [
      sp("A", "2026-12-01", 90),
      sp("A", "2026-12-02", 95),
      sp("B", "2026-12-01", 40),
      sp("B", "2026-12-02", 45),
      sp("B", "2026-12-03", 50),
      sp("B", "2026-12-04", 48),
    ],
    range: { from: "2026-12-01", to: "2026-12-04" },
    today: "2026-12-04",
  };

  it("is not part of the campaign's current budget once it isn't live", () => {
    expect(buildBudgetModel({ ...input, liveOwners: new Set(["B"]) }).total.current).toBe(50);
    // Its own figure still says what it last had.
    const m = buildBudgetModel({ ...input, liveOwners: new Set(["B"]) });
    expect(m.owners.find((o) => o.ownerName === "A")!.current).toBe(100);
    // No status given: every owner, as before.
    expect(buildBudgetModel(input).total.current).toBe(150);
  });

  it("leaves the daily line after its last spend day", () => {
    const m = buildBudgetModel({ ...input, liveOwners: new Set(["B"]) });
    expect(m.daily.map((d) => d.budget)).toEqual([150, 150, 50, 50]);
    // Utilization already counted only the days it ran.
    expect(m.total.budget).toBe(100 + 100 + 50 * 4);
  });

  it("with no ad set live, the campaign has no current budget", () => {
    expect(buildBudgetModel({ ...input, liveOwners: new Set() }).total.current).toBeNull();
  });
});

describe("buildBudgetModel — lifetime", () => {
  it("compares spend to date with the budget and bands it by the flight's pace", () => {
    const m = buildBudgetModel({
      setup: { level: "campaign", type: "lifetime", endDate: "2026-12-11" },
      ownerNames: [""],
      observations: [obs("", "2026-12-06", 1000)],
      spend: [sp("", "2026-12-01", 100), sp("", "2026-12-06", 100)],
      range: { from: "2026-12-05", to: "2026-12-06" },
      today: "2026-12-06",
    });
    // To date (the range doesn't cut a lifetime budget): 200 of 1000.
    expect(m.total.spend).toBe(200);
    expect(m.total.budget).toBe(1000);
    expect(m.total.utilization).toBeCloseTo(0.2);
    // Half the flight gone, a fifth spent → pace 0.4 → under-delivering.
    expect(m.elapsed).toBeCloseTo(0.5);
    expect(m.total.band).toBe("under");
  });
});

describe("the bands and the percent", () => {
  it("draws the user's lines: under 80% behind, 95% and up capped", () => {
    expect(utilizationBand(0.79)).toBe("under");
    expect(utilizationBand(0.8)).toBe("normal");
    expect(utilizationBand(0.949)).toBe("normal");
    expect(utilizationBand(0.95)).toBe("capped");
    expect(utilizationBand(null)).toBeNull();
    expect(utilizationBand(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("reads in whole percent, an em dash for nothing", () => {
    expect(wholePct(0.874)).toBe("87%");
    expect(wholePct(null)).toBe("—");
  });
});
