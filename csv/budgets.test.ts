import { describe, expect, it } from "vitest";
import { readBudgets as readAt, type BudgetLevels, type BudgetRowInput } from "@/csv/budgets";
import { buildCampaignName, parentKey } from "@/lib/campaign";

/** Every case here is USD; the rate only matters to an SAR row (csv/currency.test.ts). */
const readBudgets = (rows: readonly BudgetRowInput[], platform: string, lv: BudgetLevels) =>
  readAt(rows, platform, lv, 3.77);

const row = (
  over: Partial<BudgetRowInput> & { campaign?: string; adset?: string; platform?: string },
): BudgetRowInput => {
  const platform = over.platform ?? "instagram";
  return {
    rowNumber: over.rowNumber ?? 2,
    campaignName:
      over.campaignName ??
      buildCampaignName(over.campaign ?? "Holiday", over.adset ?? "Broad", platform),
    date: over.date ?? "2026-12-03",
    spend: over.spend ?? 100,
    adsetBudget: "adsetBudget" in over ? over.adsetBudget : "200",
    campaignBudget: "campaignBudget" in over ? over.campaignBudget : "Using ad set budget",
  };
};

const levels = (entries: Array<[string, string, "campaign" | "adset" | null]>): BudgetLevels =>
  new Map(entries.map(([network, name, level]) => [parentKey(network, name), level]));

describe("readBudgets", () => {
  it("records one ad-set budget on the file's date", () => {
    const res = readBudgets([row({})], "instagram", levels([["meta", "Holiday", "adset"]]));
    expect(res.errors).toEqual([]);
    expect(res.observations).toEqual([
      {
        network: "meta",
        campaign: "Holiday",
        adsetName: "Broad",
        level: "adset",
        date: "2026-12-03",
        amount: 200,
      },
    ]);
  });

  it("under CBO, every ad set of the campaign is one owner read from the campaign column", () => {
    const res = readBudgets(
      [
        row({ rowNumber: 2, adset: "Broad", adsetBudget: "Using campaign budget", campaignBudget: "500" }),
        row({ rowNumber: 3, adset: "Lookalike", adsetBudget: "Using campaign budget", campaignBudget: "500" }),
      ],
      "instagram",
      levels([["meta", "Holiday", "campaign"]]),
    );
    expect(res.errors).toEqual([]);
    expect(res.observations).toHaveLength(1);
    expect(res.observations[0]).toMatchObject({ adsetName: null, level: "campaign", amount: 500 });
  });

  it("a multi-day file records the LAST date only", () => {
    const res = readBudgets(
      [
        row({ rowNumber: 2, date: "2026-12-01" }),
        row({ rowNumber: 3, date: "2026-12-03" }),
        row({ rowNumber: 4, date: "2026-12-02" }),
      ],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.observations.map((o) => o.date)).toEqual(["2026-12-03"]);
  });

  it("an owner with no row on the file's last date records nothing", () => {
    const res = readBudgets(
      [
        row({ rowNumber: 2, adset: "Broad", date: "2026-12-01" }),
        row({ rowNumber: 3, adset: "Lookalike", date: "2026-12-03" }),
      ],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.observations.map((o) => o.adsetName)).toEqual(["Lookalike"]);
  });

  it("E070: a campaign with no budget setup is refused once, naming it", () => {
    const res = readBudgets(
      [row({ rowNumber: 2 }), row({ rowNumber: 3 })],
      "instagram",
      levels([["meta", "Holiday", null]]),
    );
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatchObject({
      code: "E070",
      rows: [2, 3],
      budgetSetup: { network: "meta", name: "Holiday" },
    });
    expect(res.observations).toEqual([]);
  });

  it("an unregistered campaign is left to E061 — no budget error", () => {
    const res = readBudgets([row({})], "instagram", levels([]));
    expect(res.errors).toEqual([]);
  });

  it("E071: one owner with two budgets in the file", () => {
    const res = readBudgets(
      [row({ rowNumber: 2, adsetBudget: "200" }), row({ rowNumber: 3, adsetBudget: "250" })],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.errors.map((e) => e.code)).toEqual(["E071"]);
    expect(res.errors[0]!.rows).toEqual([2, 3]);
    expect(res.observations).toEqual([]);
  });

  it("E072: the column the campaign needs is absent", () => {
    const res = readBudgets(
      [row({ campaignBudget: undefined })],
      "instagram",
      levels([["meta", "Holiday", "campaign"]]),
    );
    expect(res.errors.map((e) => e.code)).toEqual(["E072"]);
    expect(res.errors[0]!.field).toBe("campaign_budget");
  });

  it("E073: a blank budget on a row that spent; a blank on a zero-spend row is fine", () => {
    const res = readBudgets(
      [
        row({ rowNumber: 2, adsetBudget: "", spend: 50 }),
        row({ rowNumber: 3, adset: "Paused", adsetBudget: "-", spend: 0 }),
      ],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.errors.map((e) => [e.code, e.row])).toEqual([["E073", 2]]);
  });

  it("E074: 'Using campaign budget' under an ad-set setup says to switch to Campaign", () => {
    const res = readBudgets(
      [row({ adsetBudget: "Using campaign budget" })],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.errors[0]).toMatchObject({ code: "E074" });
    expect(res.errors[0]!.message).toContain("Change its budget setup to Campaign");
  });

  it("E074: a non-numeric budget", () => {
    const res = readBudgets(
      [row({ adsetBudget: "lots" })],
      "instagram",
      levels([["meta", "Holiday", "adset"]]),
    );
    expect(res.errors.map((e) => e.code)).toEqual(["E074"]);
  });

  it("Google reads the campaign budget", () => {
    const res = readBudgets(
      [row({ platform: "google", campaign: "Search", adset: "Brand", campaignBudget: "80", adsetBudget: undefined })],
      "google",
      levels([["google", "Search", "campaign"]]),
    );
    expect(res.errors).toEqual([]);
    expect(res.observations[0]).toMatchObject({ network: "google", campaign: "Search", amount: 80 });
  });
});
