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
} from "@/lib/reports";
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
    expect(ok({ metric: "spend", metric2: "budget_plan" })).toBe(false);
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
