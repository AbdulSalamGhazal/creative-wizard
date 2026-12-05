import { describe, expect, it } from "vitest";
import { readCurrency, toUsd, toUsdOrNull } from "@/csv/currency";
import { runPipeline, type PipelineSuccess } from "@/csv/pipeline";
import { parentKey } from "@/lib/campaign";

describe("readCurrency", () => {
  it("blank is USD; SAR and USD in any case are themselves", () => {
    expect(readCurrency("")).toBe("USD");
    expect(readCurrency(undefined)).toBe("USD");
    expect(readCurrency("  ")).toBe("USD");
    expect(readCurrency("sar")).toBe("SAR");
    expect(readCurrency(" SAR ")).toBe("SAR");
    expect(readCurrency("Usd")).toBe("USD");
  });
  it("anything else is unknown, never guessed", () => {
    expect(readCurrency("AED")).toBeNull();
    expect(readCurrency("ريال")).toBeNull();
    expect(readCurrency("$")).toBeNull();
  });
});

describe("toUsd", () => {
  it("divides SAR by the brand's rate, kept to 4 decimals", () => {
    expect(toUsd(377, "SAR", 3.77)).toBe(100);
    expect(toUsd(100, "SAR", 3.77)).toBe(26.5252);
    expect(toUsd(375, "SAR", 3.75)).toBe(100);
    expect(toUsd(0, "SAR", 3.77)).toBe(0);
  });
  it("leaves USD and NULL alone", () => {
    expect(toUsd(100.12345, "USD", 3.77)).toBe(100.12345);
    expect(toUsdOrNull(null, "SAR", 3.77)).toBeNull();
  });
});

// ---- through the pipeline ----

const HEADER =
  "Ad name,Campaign name,Ad set name,Day,Amount spent (USD),Impressions,Link clicks,Results,Purchase value,Landing page views,2-second continuous video plays,Video plays at 25%,Video plays at 50%,Video plays at 75%,Video plays at 100%";

const line = (date: string, spend: string, value: string, extra: string[] = []) =>
  ["URJ_VID_001", "Spring Launch", "Broad", date, spend, "100", "5", "1", value, "0", "0", "0", "0", "0", "0", ...extra].join(",");

const run = (csv: string, withBudgets = false, sarPerUsd = 3.77) =>
  runPipeline({
    content: csv,
    platform: "instagram",
    sarPerUsd,
    registeredNames: new Set(["URJ_VID_001"]),
    ...(withBudgets
      ? { campaignBudgetLevels: new Map([[parentKey("meta", "Spring Launch"), "adset" as const]]) }
      : {}),
  });

describe("an ads upload with a Currency column", () => {
  it("no column: every amount is USD as written, nothing converted, no warning", async () => {
    const res = (await run([HEADER, line("2026-05-01", "377", "754")].join("\n"))) as PipelineSuccess;
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toMatchObject({ spend: 377, conversionValue: 754 });
    expect(res.converted).toBeNull();
    expect(res.warnings.some((w) => w.code === "W005")).toBe(false);
  });

  it("SAR rows convert spend and revenue; USD and blank rows don't; W005 counts the SAR rows", async () => {
    const res = (await run(
      [
        `${HEADER},Currency`,
        line("2026-05-01", "377", "754", ["SAR"]),
        line("2026-05-02", "10", "20", ["USD"]),
        line("2026-05-03", "10", "20", [""]),
        line("2026-05-04", "100", "0", ["sar"]),
      ].join("\n"),
    )) as PipelineSuccess;
    expect(res.ok).toBe(true);
    expect(res.rows.map((r) => [r.spend, r.conversionValue])).toEqual([
      [100, 200],
      [10, 20],
      [10, 20],
      [26.5252, 0],
    ]);
    // Counts are never converted.
    expect(res.rows[0]).toMatchObject({ impressions: 100, clicks: 5, conversions: 1 });
    // The raw payload keeps what the file said.
    expect(res.rows[0]!.rawPayload["Amount spent (USD)"]).toBe("377");
    const w = res.warnings.filter((x) => x.code === "W005");
    expect(w).toHaveLength(1);
    expect(w[0]!.message).toBe(
      "2 rows were converted from SAR to USD at 3.77 — spend, conversion value and budgets are stored in USD.",
    );
    expect(res.converted).toEqual({ from: "SAR", rate: 3.77, rows: 2 });
  });

  it("converts at the BRAND's rate (Configuration → Brands), and W005 names it", async () => {
    const res = (await run([`${HEADER},Currency`, line("2026-05-01", "375", "750", ["SAR"])].join("\n"), false, 3.75)) as PipelineSuccess;
    expect(res.ok).toBe(true);
    expect(res.rows[0]).toMatchObject({ spend: 100, conversionValue: 200 });
    expect(res.warnings.find((w) => w.code === "W005")!.message).toContain("at 3.75");
    expect(res.converted).toEqual({ from: "SAR", rate: 3.75, rows: 1 });
  });

  it("E075: a currency that is neither USD nor SAR refuses the upload, naming the row", async () => {
    const res = await run(
      [`${HEADER},Currency`, line("2026-05-01", "10", "0", ["SAR"]), line("2026-05-02", "10", "0", ["AED"])].join("\n"),
    );
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const e = res.errors.filter((x) => x.code === "E075");
    expect(e).toHaveLength(1);
    expect(e[0]).toMatchObject({ row: 3, field: "currency", value: "AED" });
    expect(e[0]!.message).toBe("Row 3: currency `'AED'` isn't supported — use USD or SAR.");
  });

  it("the budget is recorded in USD too", async () => {
    const res = (await run(
      [`${HEADER},Ad set budget,Currency`, line("2026-05-01", "377", "0", ["1885", "SAR"])].join("\n"),
      true,
    )) as PipelineSuccess;
    expect(res.ok).toBe(true);
    expect(res.budgets).toEqual([
      expect.objectContaining({ campaign: "Spring Launch", adsetName: "Broad", amount: 500 }),
    ]);
  });
});
