import { describe, expect, it } from "vitest";
import { EDITOR_PRESET, VIEWER_PRESET } from "@/lib/permissions";
import {
  REPORT_BLOCK_KINDS,
  REPORT_FIGURES,
  REPORT_FIGURE_GROUPS,
  REPORT_FIGURE_META,
  REPORT_RANK_DIMENSIONS,
  REPORT_RANK_META,
  REPORT_TEMPLATES,
  blockFigures,
  blockGates,
  figureSource,
  followsScope,
  inReportCurrency,
  linkState,
  docShows,
  newBlock,
  type ReportBlock,
  periodIsFixed,
  rankMetricsFor,
  resolveReportRange,
  templateDoc,
  REPORT_TABLE_ROWS,
  bucketStart,
  bucketsOf,
  compareRange,
  tableColumnBlocked,
  tablePlanBlocked,
  type TableBlock,
} from "@/lib/reports";
import { sheetFileName, tableSheet } from "@/lib/report-table-sheet";
import { reportDocSchema, reportTokenSchema } from "@/validators/reports";

describe("a report's period", () => {
  it("a preset refills: it is read against today", () => {
    const { range, prev } = resolveReportRange({ period: "7", compare: "previous" }, "2026-12-30");
    expect(range).toEqual({ from: "2026-12-23", to: "2026-12-29" });
    expect(prev).toEqual({ from: "2026-12-16", to: "2026-12-22" });
    expect(periodIsFixed("7")).toBe(false);
  });
  it("fixed dates stay where they were put", () => {
    const doc = { period: "custom:2026-11-01..2026-11-30", compare: "none" as const };
    expect(resolveReportRange(doc, "2026-12-30")).toEqual({ range: { from: "2026-11-01", to: "2026-11-30" }, prev: null });
    expect(resolveReportRange(doc, "2027-03-01").range).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(periodIsFixed(doc.period)).toBe(true);
  });
});

describe("the report's one currency choice", () => {
  it("as each page prints: nothing is converted", () => {
    expect(inReportCurrency(100, "USD", "page", 3.75)).toEqual({ value: 100, unit: "USD" });
    expect(inReportCurrency(100, "SAR", "page", 3.75)).toEqual({ value: 100, unit: "SAR" });
  });
  it("all USD / all SAR convert at the brand's one rate, both ways", () => {
    expect(inReportCurrency(100, "USD", "SAR", 3.75)).toEqual({ value: 375, unit: "SAR" });
    expect(inReportCurrency(375, "SAR", "USD", 3.75)).toEqual({ value: 100, unit: "USD" });
    expect(inReportCurrency(100, "USD", "USD", 3.75)).toEqual({ value: 100, unit: "USD" });
  });
  it("nothing stays nothing, and a zero rate never divides", () => {
    expect(inReportCurrency(null, "USD", "SAR", 3.75).value).toBeNull();
    expect(inReportCurrency(375, "SAR", "USD", 0).value).toBeNull();
  });
});

describe("which page opens a block", () => {
  it("every kind is decided: a gate, its numbers' own gates, or words that need none", () => {
    for (const kind of REPORT_BLOCK_KINDS) {
      const gate = blockGates({ kind });
      const byNumber = blockFigures(newBlock(kind)).length > 0;
      if (kind === "text" || kind === "insight") expect(gate === null && !byNumber).toBe(true);
      // Figures, a statement and a chart are gated number by number, never as a whole.
      else if (byNumber) expect(gate).toBeNull();
      else expect(gate!.perms.length).toBeGreaterThan(0);
    }
  });
  it("what sold is Pricing's table", () => {
    expect(blockGates({ kind: "ranked", dimension: "sold" })!.page).toBe("Pricing");
    for (const d of REPORT_RANK_DIMENSIONS) {
      for (const m of rankMetricsFor(d)) expect(REPORT_RANK_META[m].label).toBeTruthy();
    }
    expect(rankMetricsFor("sold")).not.toContain("spend");
  });
  it("a ranked table follows what it ranks", () => {
    expect(blockGates({ kind: "ranked", dimension: "campaign" })!.perms).toEqual(["open.campaigns"]);
    expect(blockGates({ kind: "ranked", dimension: "ad_set" })!.perms).toEqual(["open.campaigns"]);
    expect(blockGates({ kind: "ranked", dimension: "creative" })!.perms).toContain("open.ads");
  });
  it("CML is Pricing's: a viewer and an editor preset do not open it", () => {
    const perms = blockGates({ kind: "cml" })!.perms;
    expect(perms.some((p) => VIEWER_PRESET.includes(p))).toBe(false);
    expect(perms.some((p) => EDITOR_PRESET.includes(p))).toBe(false);
  });
  it("a product's row carries spend and purchases only", () => {
    expect(rankMetricsFor("product")).toEqual(["spend", "purchases"]);
    expect(rankMetricsFor("creative")).toContain("roas");
  });
});

describe("what a share link says it shows", () => {
  it("names each page whose numbers a version holds, CML apart", () => {
    const figures = { ...newBlock("figures"), figures: ["spend", "orders", "net_revenue", "cml_pct"] } as ReportBlock;
    expect(docShows([figures])).toEqual(["ads", "store", "pricing", "cml"]);
    expect(docShows([{ ...newBlock("statement"), rows: ["budget_plan", "plan_cml"] } as ReportBlock])).toEqual(["budget", "cml"]);
    expect(docShows([newBlock("text")])).toEqual([]);
  });
});

describe("the one catalogue", () => {
  it("lists every number once, under the page it comes from", () => {
    const listed = REPORT_FIGURE_GROUPS.flatMap((g) => g.figures);
    expect([...listed].sort()).toEqual([...REPORT_FIGURES].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });
  it("spend, net revenue and CML % come from two pages and fit one block (the user's example, 2026-12-31)", () => {
    const block = { ...newBlock("figures"), figures: ["spend", "net_revenue", "cml_pct"] };
    expect(reportDocSchema.safeParse({ ...templateDoc("blank"), blocks: [block] }).success).toBe(true);
    expect(figureSource("spend").page).toBe("Ads");
    expect(figureSource("net_revenue").page).toBe("Pricing");
    expect(REPORT_FIGURE_META.spend.unit).toBe("USD");
    expect(REPORT_FIGURE_META.net_revenue.unit).toBe("SAR");
  });
  it("only an ad number follows a platform or product filter", () => {
    for (const f of REPORT_FIGURES) expect(followsScope(f)).toBe(REPORT_FIGURE_META[f].source === "ads");
  });
  it("Pricing's numbers are not open to a viewer or an editor preset", () => {
    for (const f of ["net_revenue", "cml", "cml_pct", "plan_cml"] as const) {
      const perms = figureSource(f).perms;
      expect(perms.some((p) => VIEWER_PRESET.includes(p) || EDITOR_PRESET.includes(p))).toBe(false);
    }
  });
  it("every CML number is marked, so a link that hides CML takes each one out", () => {
    expect(REPORT_FIGURES.filter((f) => REPORT_FIGURE_META[f].cml)).toEqual(["cml", "cml_pct", "plan_cml", "plan_cml_pct"]);
  });
  it("a chart draws only what its page has by day, and never one number twice", () => {
    const base = templateDoc("blank");
    const trend = newBlock("trend");
    const ok = (patch: object) => reportDocSchema.safeParse({ ...base, blocks: [{ ...trend, ...patch }] }).success;
    expect(ok({ metric: "spend", metric2: "cml_pct" })).toBe(true);
    expect(ok({ metric: "delivery_rate" })).toBe(false);
    expect(ok({ metric: "spend", metric2: "reserve_used" })).toBe(false);
    // Budget's planned spend has a value by day since the table (2026-12-31).
    expect(ok({ metric: "spend", metric2: "budget_plan" })).toBe(true);
    expect(ok({ metric: "spend", metric2: "spend" })).toBe(false);
  });
  it("a statement keeps each line once, and a table only ranks by what its rows carry", () => {
    const base = templateDoc("blank");
    const statement = newBlock("statement");
    expect(reportDocSchema.safeParse({ ...base, blocks: [{ ...statement, rows: ["spend", "spend"] }] }).success).toBe(false);
    expect(reportDocSchema.safeParse({ ...base, blocks: [{ ...statement, rows: [] }] }).success).toBe(false);
    const ranked = newBlock("ranked");
    expect(reportDocSchema.safeParse({ ...base, blocks: [{ ...ranked, dimension: "sold", metric: "cml" }] }).success).toBe(true);
    expect(reportDocSchema.safeParse({ ...base, blocks: [{ ...ranked, dimension: "sold", metric: "spend" }] }).success).toBe(false);
  });
  it("a report saved before the catalogue still passes (no migration)", () => {
    const old = { ...templateDoc("weekly") };
    expect(reportDocSchema.safeParse(JSON.parse(JSON.stringify(old))).success).toBe(true);
  });
});

describe("what a report is compared with", () => {
  const range = { from: "2026-12-23", to: "2026-12-29" };
  it("is always as long as the period, so a table lines the two up row by row", () => {
    expect(compareRange(range, "previous")).toEqual({ from: "2026-12-16", to: "2026-12-22" });
    expect(compareRange(range, "last_year")).toEqual({ from: "2025-12-23", to: "2025-12-29" });
    expect(compareRange(range, "prev_month")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
    expect(compareRange(range, "custom", "2026-10-01")).toEqual({ from: "2026-10-01", to: "2026-10-07" });
    expect(compareRange(range, "none")).toBeNull();
  });
  it("other dates with no date chosen compare with nothing", () => {
    expect(compareRange(range, "custom")).toBeNull();
  });
  it("a month earlier keeps the day where that month has it", () => {
    expect(compareRange({ from: "2026-03-31", to: "2026-03-31" }, "prev_month")).toEqual({ from: "2026-02-28", to: "2026-02-28" });
    expect(compareRange({ from: "2024-02-29", to: "2024-02-29" }, "last_year")).toEqual({ from: "2023-02-28", to: "2023-02-28" });
  });
  it("a report saved with the old switch still reads the same", () => {
    expect(resolveReportRange({ period: "7", compare: "previous" }, "2026-12-30").prev).toEqual({ from: "2026-12-16", to: "2026-12-22" });
  });
});

describe("a period cut into rows", () => {
  it("a week starts on Sunday (the house week), a month on its first", () => {
    expect(bucketStart("2026-12-30", "week")).toBe("2026-12-27"); // a Wednesday
    expect(bucketStart("2026-12-27", "week")).toBe("2026-12-27"); // a Sunday
    expect(bucketStart("2026-12-30", "month")).toBe("2026-12-01");
    expect(bucketStart("2026-12-30", "day")).toBe("2026-12-30");
  });
  it("weeks and months are clipped to the period and cover every day once", () => {
    const weeks = bucketsOf({ from: "2026-12-23", to: "2027-01-05" }, "week");
    expect(weeks).toEqual([
      { key: "2026-12-20", from: "2026-12-23", to: "2026-12-26" },
      { key: "2026-12-27", from: "2026-12-27", to: "2027-01-02" },
      { key: "2027-01-03", from: "2027-01-03", to: "2027-01-05" },
    ]);
    expect(bucketsOf({ from: "2026-12-23", to: "2027-01-05" }, "month").map((b) => [b.from, b.to])).toEqual([
      ["2026-12-23", "2026-12-31"],
      ["2027-01-01", "2027-01-05"],
    ]);
    expect(bucketsOf({ from: "2026-12-23", to: "2026-12-29" }, "day")).toHaveLength(7);
  });
});

describe("a table", () => {
  const base = templateDoc("blank");
  const table = newBlock("table") as TableBlock;
  const ok = (patch: Partial<TableBlock>) => reportDocSchema.safeParse({ ...base, blocks: [{ ...table, ...patch }] }).success;
  const col = (figure: TableBlock["columns"][number]["figure"], ...beside: TableBlock["columns"][number]["beside"]) => ({ figure, beside });

  it("by day holds numbers from four pages side by side (the user's ask, 2026-12-31)", () => {
    expect(ok({ rows: "day", columns: [col("spend", "previous", "change_pct"), col("orders"), col("net_revenue", "plan", "vs_plan"), col("cml_pct"), col("budget_plan")] })).toBe(true);
  });
  it("a number with no value by day is refused, and says why in the picker", () => {
    for (const f of ["delivery_rate", "reserve_used", "budget_vs_plan", "cogs_pct", "ad_pct"] as const) {
      expect(tableColumnBlocked("day", f)).toBe("Has no value by day");
      expect(ok({ rows: "week", columns: [col(f)] })).toBe(false);
    }
  });
  it("revenue is never given a platform: net revenue, CML and store orders can't be a platform column", () => {
    for (const f of ["net_revenue", "cml", "cml_pct", "orders", "sales"] as const) {
      expect(tableColumnBlocked("platform", f)).toBe("Has no platform");
      expect(ok({ rows: "platform", columns: [col(f)] })).toBe(false);
    }
    expect(ok({ rows: "platform", columns: [col("spend"), col("budget_plan"), col("extra_costs")] })).toBe(true);
  });
  it("a campaign, ad set, creative, product or landing page carries ad numbers only", () => {
    for (const rows of ["campaign", "ad_set", "creative", "product", "landing_page"] as const) {
      expect(tableColumnBlocked(rows, "roas")).toBeNull();
      expect(tableColumnBlocked(rows, "orders")).toMatch(/^Only ad numbers can be split by /);
      expect(ok({ rows, columns: [col("spend"), col("orders")], sort: { by: "spend", dir: "desc" } })).toBe(false);
    }
  });
  it("a plan stands beside a column only where its page states one for each row", () => {
    expect(tablePlanBlocked("day", "net_revenue")).toBeNull();
    expect(tablePlanBlocked("day", "spend")).not.toBeNull();
    expect(tablePlanBlocked("creative", "cml")).not.toBeNull();
    expect(ok({ rows: "day", columns: [col("spend", "plan")] })).toBe(false);
  });
  it("keeps each column once, and sorts and shades by a column it has", () => {
    expect(ok({ columns: [col("spend"), col("spend")] })).toBe(false);
    expect(ok({ columns: [] })).toBe(false);
    expect(ok({ columns: [col("spend")], sort: { by: "roas", dir: "desc" } })).toBe(false);
    expect(ok({ columns: [col("spend")], shade: "roas" })).toBe(false);
    expect(ok({ columns: [col("spend")], shade: "spend", sort: { by: "spend", dir: "desc" } })).toBe(true);
  });
  it("every row kind is decided for every number", () => {
    for (const rows of REPORT_TABLE_ROWS) {
      expect(REPORT_FIGURES.some((f) => tableColumnBlocked(rows, f) === null)).toBe(true);
    }
  });
  it("campaign and ad set rows are the Campaigns page's", () => {
    expect(blockGates({ ...table, rows: "campaign" })?.page).toBe("Campaigns");
    expect(blockGates({ ...table, rows: "ad_set" })?.page).toBe("Campaigns");
    expect(blockGates({ ...table, rows: "day" })).toBeNull();
  });
});

describe("a chart's looks", () => {
  const base = templateDoc("blank");
  const trend = newBlock("trend");
  const ok = (patch: object) => reportDocSchema.safeParse({ ...base, blocks: [{ ...trend, ...patch }] }).success;
  it("a chart saved before the looks is still an area by day", () => {
    expect(ok({})).toBe(true);
  });
  it("only an ad number is split, and a split shows one number", () => {
    expect(ok({ metric: "spend", split: "platform", look: "stacked" })).toBe(true);
    expect(ok({ metric: "net_revenue", split: "platform" })).toBe(false);
    expect(ok({ metric: "spend", metric2: "roas", split: "platform" })).toBe(false);
  });
  it("a stack needs a split and a number that adds up; bars + line needs two numbers", () => {
    expect(ok({ metric: "spend", look: "stacked" })).toBe(false);
    expect(ok({ metric: "roas", split: "platform", look: "stacked" })).toBe(false);
    expect(ok({ metric: "spend", look: "combo" })).toBe(false);
    expect(ok({ metric: "spend", metric2: "roas", look: "combo" })).toBe(true);
  });
  it("a running total needs numbers that add up; a plan line needs a number with a plan", () => {
    expect(ok({ metric: "spend", running: true, bucket: "week" })).toBe(true);
    expect(ok({ metric: "roas", running: true })).toBe(false);
    expect(ok({ metric: "spend", showPlan: true })).toBe(true);
    expect(ok({ metric: "net_revenue", showPlan: true })).toBe(true);
    expect(ok({ metric: "orders", showPlan: true })).toBe(false);
  });
});

describe("a table as an Excel sheet", () => {
  const block: TableBlock = {
    ...(newBlock("table") as TableBlock),
    rows: "day",
    columns: [
      { figure: "spend", beside: ["previous", "change_pct", "change"] },
      { figure: "cml_pct", beside: ["plan", "vs_plan"] },
    ],
  };
  const result = {
    kind: "table" as const,
    columns: [{ figure: "spend" as const }, { figure: "cml_pct" as const }],
    rows: [
      {
        key: "2026-12-23",
        label: "2026-12-23..2026-12-23",
        cells: [
          { value: 120, previous: 100 },
          { value: 0.3, plan: 0.25 },
        ],
      },
    ],
    total: [
      { value: 120, previous: 100 },
      { value: 0.3, plan: 0.25 },
    ],
    more: 0,
  };
  it("holds numbers, not words: the value, then what stands beside it", () => {
    const sheet = tableSheet(block, result, { currency: "page", rate: 3.75, compared: true });
    expect(sheet[0]!.map((c) => c.v)).toEqual([
      "Day",
      "Spend (USD)",
      "Spend · period before",
      "Spend · change %",
      "Spend · change",
      "CML %",
      "CML % · plan",
      "CML % · against plan, pts",
    ]);
    const row = sheet[1]!.map((c) => c.v);
    expect(row[0]).toBe("2026-12-23");
    expect(row.slice(1, 5)).toEqual([120, 100, expect.closeTo(0.2, 6), 20]);
    expect(row.slice(5)).toEqual([0.3, 0.25, expect.closeTo(5, 6)]);
    expect(sheet[2]![0]!.v).toBe("Total");
  });
  it("follows the report's currency, and drops the comparison when there is none", () => {
    const sar = tableSheet(block, result, { currency: "SAR", rate: 3.75, compared: false });
    expect(sar[0]!.map((c) => c.v)).toEqual(["Day", "Spend (SAR)", "CML %", "CML % · plan", "CML % · against plan, pts"]);
    expect(sar[1]![1]!.v).toBe(450);
  });
  it("names the file after the report and the table", () => {
    expect(sheetFileName("Weekly: ads/store", "Day by day")).toBe("Weekly ads store - Day by day.xlsx");
    expect(sheetFileName("", "")).toBe("Table.xlsx");
  });
});

describe("the documents the app builds pass its own gate", () => {
  it("every template, and every new block", () => {
    for (const t of REPORT_TEMPLATES) expect(reportDocSchema.safeParse(templateDoc(t)).success).toBe(true);
    const doc = { ...templateDoc("blank"), blocks: REPORT_BLOCK_KINDS.map(newBlock) };
    expect(reportDocSchema.safeParse(doc).success).toBe(true);
  });
  it("a new report counts excluded records (user decision, 2026-12-30)", () => {
    for (const t of REPORT_TEMPLATES) expect(templateDoc(t).includeExcluded).toBe(true);
  });
  it("refuses Lifetime, an unreal date, dates out of order and two blocks with one id", () => {
    const base = templateDoc("blank");
    for (const period of ["lifetime", "custom:2026-02-30..2026-03-01", "custom:2026-03-02..2026-03-01", "nonsense"]) {
      expect(reportDocSchema.safeParse({ ...base, period }).success).toBe(false);
    }
    const block = newBlock("pace");
    expect(reportDocSchema.safeParse({ ...base, blocks: [block, { ...block }] }).success).toBe(false);
  });
});

describe("a public link", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  it("is on, off, or ended — off wins over ended", () => {
    expect(linkState({ enabled: true, expiresAt: null }, now)).toBe("on");
    expect(linkState({ enabled: true, expiresAt: "2027-01-29T00:00:00Z" }, now)).toBe("on");
    expect(linkState({ enabled: true, expiresAt: "2026-12-30T12:00:00Z" }, now)).toBe("ended");
    expect(linkState({ enabled: false, expiresAt: "2026-12-01T00:00:00Z" }, now)).toBe("off");
  });
  it("its token is 43 base64url characters and nothing else", () => {
    expect(reportTokenSchema.safeParse("a".repeat(43)).success).toBe(true);
    expect(reportTokenSchema.safeParse("a".repeat(42)).success).toBe(false);
    expect(reportTokenSchema.safeParse(`${"a".repeat(42)}/`).success).toBe(false);
  });
});
