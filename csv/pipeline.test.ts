import { describe, it, expect } from "vitest";
import {
  runPipeline,
  type ExistingDayQuery,
  type ExistingRecord,
} from "@/csv/pipeline";
import { parentKey } from "@/lib/campaign";

const REGISTERED =new Set(["URJ_VID_001", "URJ_VID_002", "URJ_IMG_010"]);

/**
 * Every adapter requires its full column set. The test header mirrors the
 * Instagram/Meta adapter's defaults; rows below must have the same number of
 * values in the same order (use 0 for "nothing to report on this day").
 */
const META_HEADER =
  "Ad name,Campaign name,Ad set name,Day,Amount spent (USD),Impressions,Link clicks,Results,Purchase value,Landing page views,2-second continuous video plays,Video plays at 25%,Video plays at 50%,Video plays at 75%,Video plays at 100%";

const row = (fields: {
  name?: string;
  campaign?: string;
  adset?: string;
  date?: string;
  spend?: string;
  imps?: string;
  clicks?: string;
  conv?: string;
  convVal?: string;
  lpv?: string;
  v2s?: string;
  v25?: string;
  v50?: string;
  v75?: string;
  v100?: string;
}) =>
  [
    fields.name ?? "URJ_VID_001",
    fields.campaign ?? "Spring Launch",
    fields.adset ?? "Broad",
    fields.date ?? "2026-05-01",
    fields.spend ?? "10",
    fields.imps ?? "100",
    fields.clicks ?? "5",
    fields.conv ?? "0",
    fields.convVal ?? "0",
    fields.lpv ?? "0",
    fields.v2s ?? "0",
    fields.v25 ?? "0",
    fields.v50 ?? "0",
    fields.v75 ?? "0",
    fields.v100 ?? "0",
  ].join(",");

async function run(
  csv: string,
  opts: {
    findExisting?: (days: ExistingDayQuery[], p: string) => Promise<ExistingRecord[]>;
    allowExisting?: boolean;
    registeredCampaigns?: Set<string>;
    registeredParents?: Set<string>;
    registeredLandingCodes?: Set<string>;
    creativeProducts?: Map<string, string>;
    landingPageProducts?: Map<string, string | null>;
  } = {},
) {
  return runPipeline({
    content: csv,
    platform: "instagram",
    sarPerUsd: 3.77,
    registeredNames: REGISTERED,
    registeredCampaigns: opts.registeredCampaigns,
    registeredParents: opts.registeredParents,
    registeredLandingCodes: opts.registeredLandingCodes,
    creativeProducts: opts.creativeProducts,
    landingPageProducts: opts.landingPageProducts,
    findExisting: opts.findExisting,
    allowExisting: opts.allowExisting,
  });
}

describe("CSV pipeline — Stage 1 (file integrity)", () => {
  it("rejects an empty file with E003", async () => {
    const res = await run("");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.code).toBe("E003");
  });

  it("rejects a file with only a header row as E003", async () => {
    const res = await run(`${META_HEADER}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.code).toBe("E003");
  });
});

describe("CSV pipeline — Stage 2 (schema)", () => {
  it("rejects a missing required column with E010", async () => {
    // Drop the Impressions column.
    const header =
      "Ad name,Day,Amount spent (USD),Link clicks,Results,Purchase value,3-second video plays,ThruPlays";
    const res = await run(`${header}\nURJ_VID_001,2026-05-01,10,5,0,0,0,0\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toContain("E010");
    }
  });

  it("rejects when an optional-looking metric column is missing (all columns required)", async () => {
    // Drop the Purchase value column.
    const header =
      "Ad name,Day,Amount spent (USD),Impressions,Link clicks,Results,3-second video plays,ThruPlays";
    const res = await run(`${header}\nURJ_VID_001,2026-05-01,10,100,5,0,0,0\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E010");
  });

  it("matches headers case-insensitively and trims whitespace", async () => {
    const lower = META_HEADER.toLowerCase().replace(/,/g, " , ");
    const res = await run(`${lower}\n${row({})}\n`);
    expect(res.ok).toBe(true);
  });

  it("warns W002 for unknown columns and still accepts good data", async () => {
    const res = await run(
      `${META_HEADER},Custom note\n${row({})},hello\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.some((w) => w.code === "W002")).toBe(true);
    }
  });

  it("rejects duplicate header columns with E012", async () => {
    const dupHeader =
      "Ad name,Day,Amount spent (USD),Impressions,Impressions,Link clicks,Results,Purchase value,3-second video plays,ThruPlays";
    const res = await run(`${dupHeader}\nURJ_VID_001,2026-05-01,1,1,1,1,0,0,0,0\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.code).toBe("E012");
  });
});

describe("CSV pipeline — Stage 3 (row content)", () => {
  it("rejects unknown creative names with E020", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ name: "URJ_NOT_REGISTERED" })}\n`,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E020");
  });

  it("rejects empty creative names with E021", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "" })}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E021");
  });

  it("rejects invalid dates with E030", async () => {
    const res = await run(`${META_HEADER}\n${row({ date: "31/13/2026" })}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E030");
  });

  it("accepts ISO + DD/MM/YYYY + MM/DD/YYYY date formats (day-first wins on ambiguity)", async () => {
    const res = await run(
      // 28/05/2026 → unambiguous DD/MM/YYYY (day=28 > 12).
      `${META_HEADER}\n${row({ date: "28/05/2026" })}\n${row({
        name: "URJ_VID_002",
        date: "2026-05-02",
      })}\n${row({ name: "URJ_IMG_010", date: "03/05/2026" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows[0]?.date).toBe("2026-05-28");
      expect(res.rows[1]?.date).toBe("2026-05-02");
      // 03/05/2026 — DD/MM/YYYY listed first, so day-first wins.
      expect(res.rows[2]?.date).toBe("2026-05-03");
    }
  });

  it("reads a month-first file month-first on EVERY row, not just the unambiguous ones", async () => {
    // A US-locale export: 05/28 only parses month-first, so 05/03 is May 3 —
    // read per row it was 5 March, silently, beside a correct May 28.
    const res = await run(
      `${META_HEADER}\n${row({ date: "05/28/2026" })}\n${row({
        name: "URJ_VID_002",
        date: "05/03/2026",
      })}\n${row({ name: "URJ_IMG_010", date: "5/1/2026" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows.map((r) => r.date)).toEqual([
        "2026-05-28",
        "2026-05-03",
        "2026-05-01",
      ]);
    }
  });

  it("keeps day-first for a file whose dates never settle the order", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ date: "03/05/2026" })}\n${row({
        name: "URJ_VID_002",
        date: "04/05/2026",
      })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows.map((r) => r.date)).toEqual(["2026-05-03", "2026-05-04"]);
  });

  it("accepts dash and dot separators", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ date: "28-05-2026" })}\n${row({
        name: "URJ_VID_002",
        date: "28.05.2026",
      })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows[0]?.date).toBe("2026-05-28");
      expect(res.rows[1]?.date).toBe("2026-05-28");
    }
  });

  it("rejects far-future dates with E031", async () => {
    const res = await run(`${META_HEADER}\n${row({ date: "2099-01-01" })}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E031");
  });

  it("rejects non-numeric spend with E040", async () => {
    const res = await run(`${META_HEADER}\n${row({ spend: "twelve" })}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E040");
  });

  it("rejects negative spend with E041", async () => {
    const res = await run(`${META_HEADER}\n${row({ spend: "-12.45" })}\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toContain("E041");
  });

  it("strips commas and currency symbols from numeric fields", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ spend: '"$1,234.56"', imps: "10000" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows[0]?.spend).toBe(1234.56);
  });

  it("treats blank numeric cells as 0 (column required, cell tolerant)", async () => {
    const res = await run(`${META_HEADER}\n${row({ conv: "", v100: "" })}\n`);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows[0]?.conversions).toBe(0);
      expect(res.rows[0]?.videoViews100).toBe(0);
    }
  });
});

describe("CSV pipeline — Stage 4 (intra-file duplicates)", () => {
  it("rejects two rows with the same (creative, campaign, date) — E050", async () => {
    const res = await run(
      `${META_HEADER}\n${row({})}\n${row({ spend: "11" })}\n`,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const e050 = res.errors.find((e) => e.code === "E050");
      expect(e050).toBeDefined();
      expect(e050?.rows).toEqual([2, 3]);
    }
  });

  it("allows the same creative + date across DIFFERENT campaigns", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ campaign: "Spring" })}\n${row({ campaign: "Summer", spend: "11" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows.length).toBe(2);
  });
});

describe("CSV pipeline — Stage 5 (database duplicates)", () => {
  it("rejects E051 when the same identity is already stored", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      findExisting: async () => [
        {
          creativeName: "URJ_VID_001",
          campaignName: "Spring Launch ➤ Broad (IG)",
          date: "2026-05-01",
          landingCode: null,
          batchId: "batch-abc",
        },
      ],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const e051 = res.errors.find((e) => e.code === "E051");
      expect(e051).toBeDefined();
      expect(e051?.message).toContain("already imported");
    }
  });

  it("passes the combined campaign name to the existing-batch lookup", async () => {
    let seenCampaign: string | null = null;
    const res = await run(`${META_HEADER}\n${row({ campaign: "Holiday" })}\n`, {
      findExisting: async (days) => {
        seenCampaign = days[0]?.campaignName ?? null;
        return [];
      },
    });
    expect(res.ok).toBe(true);
    expect(seenCampaign).toBe("Holiday ➤ Broad (IG)");
  });
});

describe("CSV pipeline — happy path", () => {
  it("returns parsed rows when everything is clean", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ spend: "12.50" })}\n${row({
        name: "URJ_VID_002",
        date: "2026-05-02",
        spend: "99.99",
      })}\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows).toHaveLength(2);
      expect(res.rows[0]?.creativeName).toBe("URJ_VID_001");
      expect(res.rows[0]?.spend).toBe(12.5);
      expect(res.rows[1]?.creativeName).toBe("URJ_VID_002");
    }
  });

  it("skips a subtotal row with empty creative and date", async () => {
    // A real Meta-export grand-total/subtotal row leaves the label columns
    // (Ad name, Campaign, Ad set, Day) blank and only fills the metric totals.
    // metaSkipRow drops it on empty creative + date, so it never reaches the
    // required-field checks. (15 columns: 4 blank labels + 11 metrics.)
    const res = await run(
      `${META_HEADER}\n${row({})}\n,,,,500,5000,250,0,0,0,0,0,0,0,0\n`,
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows).toHaveLength(1);
  });
});

describe("CSV pipeline — campaign registration (E061)", () => {
  it("accepts a row whose campaign is registered", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(["Spring Launch ➤ Broad (IG)"]),
    });
    expect(res.ok).toBe(true);
  });

  it("rejects a row whose campaign is NOT registered — E061", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(["Some Other Campaign"]),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.code === "E061")).toBe(true);
  });

  it("skips the check entirely when registeredCampaigns is omitted", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`);
    expect(res.ok).toBe(true);
  });

  it("rejects everything when the registry is EMPTY (not a silent accept)", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.some((e) => e.code === "E061")).toBe(true);
  });
});

describe("CSV pipeline — two levels: which one is missing (E061 / E062)", () => {
  // The fixture row is campaign "Spring Launch", ad set "Broad", on instagram
  // — a Meta campaign's ad set, stored as "Spring Launch ➤ Broad (IG)".
  const META_PARENT = new Set([parentKey("meta", "Spring Launch")]);

  it("E062 when the campaign is registered but this ad set is not", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(["Spring Launch ➤ Other (IG)"]),
      registeredParents: META_PARENT,
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const [err] = res.errors;
    expect(err).toMatchObject({
      code: "E062",
      field: "adset_name",
      value: "Spring Launch ➤ Broad (IG)",
      // What the report links to: "Add ad set" on that campaign's page.
      campaign: { network: "meta", name: "Spring Launch", adSet: "Broad" },
    });
    expect(err!.message).toContain("ad set `'Broad'` is not registered in campaign `'Spring Launch'`");
    expect(res.errors.some((e) => e.code === "E061")).toBe(false);
  });

  it("E061 names the CAMPAIGN alone when the campaign itself is missing", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(),
      // The same name on ANOTHER network is another campaign.
      registeredParents: new Set([parentKey("tiktok", "Spring Launch")]),
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors[0]).toMatchObject({ code: "E061", value: "Spring Launch" });
    // It says WHOSE: TikTok's "Spring Launch" exists, Meta's does not.
    expect(res.errors[0]!.message).toContain(
      "Meta campaign `'Spring Launch'` is not registered",
    );
    expect(res.errors.some((e) => e.code === "E062")).toBe(false);
  });

  it("a registered ad set passes, whatever the campaign set says", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredCampaigns: new Set(["Spring Launch ➤ Broad (IG)"]),
      registeredParents: new Set(),
    });
    expect(res.ok).toBe(true);
  });
});


describe("CSV pipeline — fractional counts (W004)", () => {
  // Google's data-driven attribution splits a conversion across touchpoints, so
  // a day reads "11.5". The count columns are INTEGER, and before this the
  // conversions cell reached the commit unrounded — Postgres rejected the whole
  // transaction with 22P02 `invalid input syntax for type integer: "11.5"`.
  it("rounds fractional counts to the nearest whole number", async () => {
    const res = await run(
      `${META_HEADER}\n` +
        `${row({ conv: "11.5", lpv: "10.4", imps: "100.5", clicks: "0.5" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const r = res.rows[0]!;
    expect(r.conversions).toBe(12);
    expect(r.landingPageViews).toBe(10);
    expect(r.impressions).toBe(101);
    expect(r.clicks).toBe(1);
    // Integer-clean: what the preview shows is what the integer columns take.
    for (const v of [r.impressions, r.clicks, r.conversions, r.landingPageViews]) {
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it("warns once per field, counting the cells it changed", async () => {
    const res = await run(
      `${META_HEADER}\n` +
        `${row({ date: "2026-05-01", conv: "11.5", lpv: "2.5" })}\n` +
        `${row({ date: "2026-05-02", conv: "3.25", lpv: "4" })}\n` +
        `${row({ date: "2026-05-03", conv: "7", lpv: "9" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const w = res.warnings.filter((x) => x.code === "W004");
    expect(w).toHaveLength(2);
    const conv = w.find((x) => x.field === "conversions");
    expect(conv?.message).toContain("2 fractional values");
    expect(conv?.message).toContain("Google's data-driven attribution");
    // The Google sentence belongs to conversions only — it is not an
    // explanation for a fractional video view.
    const lpv = w.find((x) => x.field === "landing_page_views");
    expect(lpv?.message).toContain("1 fractional value");
    expect(lpv?.message).toContain("was rounded to the nearest whole number");
    expect(lpv?.message).not.toContain("Google");
  });

  it("says NOTHING for a whole-number file — the common path is untouched", async () => {
    const whole = `${META_HEADER}\n${row({})}\n${row({ date: "2026-05-02", conv: "3" })}\n`;
    const res = await run(whole);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.warnings.filter((w) => w.code === "W004")).toEqual([]);
    // And the values are exactly what the file said.
    expect(res.rows.map((r) => [r.impressions, r.clicks, r.conversions])).toEqual([
      [100, 5, 0],
      [100, 5, 3],
    ]);
  });

  it("does NOT round money — spend and revenue keep their decimals", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ spend: "10.49", convVal: "1234.567", conv: "2.5" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]?.spend).toBe(10.49);
    expect(res.rows[0]?.conversionValue).toBe(1234.567);
    // The count beside them still rounded, so the two rules are independent.
    expect(res.rows[0]?.conversions).toBe(3);
    expect(res.warnings.filter((w) => w.code === "W004").map((w) => w.field)).toEqual([
      "conversions",
    ]);
  });

  it("rounds a .5 UP, and a value already whole is not counted as changed", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ conv: "0.5", imps: "100.0", clicks: "5" })}\n`,
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows[0]?.conversions).toBe(1);
    expect(res.warnings.filter((w) => w.code === "W004").map((w) => w.field)).toEqual([
      "conversions",
    ]);
  });
});

describe("CSV pipeline — landing-page codes (` @code`)", () => {
  const LANDING = new Set(["lp2", "ramadan-sale"]);
  /** A stored record on the default row's day (URJ_VID_001 / Spring Launch ➤
   *  Broad (IG) / 2026-05-01) unless overridden. */
  const rec = (
    landingCode: string | null,
    batchId: string,
    over: Partial<ExistingRecord> = {},
  ): ExistingRecord => ({
    creativeName: "URJ_VID_001",
    campaignName: "Spring Launch ➤ Broad (IG)",
    date: "2026-05-01",
    landingCode,
    batchId,
    ...over,
  });
  const stored =
    (records: ExistingRecord[]) =>
    async (): Promise<ExistingRecord[]> =>
      records;

  it("splits the code off and matches the creative on the name before it", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n${row({ name: "URJ_VID_002" })}\n`,
      { registeredLandingCodes: LANDING },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rows[0]).toMatchObject({ creativeName: "URJ_VID_001", landingCode: "lp2" });
      expect(res.rows[1]).toMatchObject({ creativeName: "URJ_VID_002", landingCode: null });
    }
  });

  it("trims the cell before splitting (trim-then-exact)", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "  URJ_VID_001 @lp2  " })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows[0]?.landingCode).toBe("lp2");
  });

  it.each([
    ["URJ_VID_001 @"],
    ["URJ_VID_001 @ lp2"],
    ["URJ_VID_001 @lp2 @ramadan-sale"],
    ["URJ_VID_001  @lp2"],
    ["URJ_VID_001 @lp.2"],
  ])("rejects a malformed code in %j with E022", async (name) => {
    const res = await run(`${META_HEADER}\n${row({ name })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toEqual(["E022"]);
      expect(res.errors[0]?.message).toContain("malformed landing page code");
    }
  });

  it("reads a name with no space before the @ as a plain (unregistered) name", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001@lp2" })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toEqual(["E020"]);
  });

  it("rejects a page of another product than the creative's with E024 — and only when both are known", async () => {
    const P1 = "11111111-1111-1111-1111-111111111111";
    const P2 = "22222222-2222-2222-2222-222222222222";
    const creativeProducts = new Map([
      ["URJ_VID_001", P1],
      ["URJ_VID_002", P2],
    ]);
    const landingPageProducts = new Map<string, string | null>([
      ["lp2", P1],
      ["ramadan-sale", null], // registered before pages sold a product
    ]);
    // Same product: fine. Different product: E024. No product on the page: skipped.
    const ok = await run(
      `${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n${row({ name: "URJ_VID_002 @ramadan-sale" })}\n`,
      { registeredLandingCodes: LANDING, creativeProducts, landingPageProducts },
    );
    expect(ok.ok).toBe(true);

    const bad = await run(`${META_HEADER}\n${row({ name: "URJ_VID_002 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
      creativeProducts,
      landingPageProducts,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.map((e) => e.code)).toEqual(["E024"]);
      expect(bad.errors[0]?.message).toContain("different product");
    }

    // Without the product maps the check doesn't run (older callers, tests).
    const legacy = await run(`${META_HEADER}\n${row({ name: "URJ_VID_002 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(legacy.ok).toBe(true);
    // An unregistered code is E023, never E024 on top.
    const unregistered = await run(`${META_HEADER}\n${row({ name: "URJ_VID_002 @nope" })}\n`, {
      registeredLandingCodes: LANDING,
      creativeProducts,
      landingPageProducts,
    });
    expect(unregistered.ok).toBe(false);
    if (!unregistered.ok) expect(unregistered.errors.map((e) => e.code)).toEqual(["E023"]);
  });

  it("rejects an unregistered code with E023, matching it case-sensitively", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001 @LP2" })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toEqual(["E023"]);
      expect(res.errors[0]?.message).toContain("Library → Landing pages");
    }
  });

  it("reports both E020 and E023 when neither half is registered", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "NOPE @nope" })}\n`, {
      registeredLandingCodes: LANDING,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code).sort()).toEqual(["E020", "E023"]);
  });

  it("allows the same creative, campaign and day to two landing pages (an A/B test)", async () => {
    const res = await run(
      `${META_HEADER}\n${row({})}\n${row({ name: "URJ_VID_001 @lp2", spend: "7" })}\n`,
      { registeredLandingCodes: LANDING },
    );
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.rows).toHaveLength(2);
  });

  it("still rejects the same landing page twice in one file (E050)", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n${row({ name: "URJ_VID_001 @lp2", spend: "7" })}\n`,
      { registeredLandingCodes: LANDING },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors[0]?.code).toBe("E050");
      expect(res.errors[0]?.message).toContain("URJ_VID_001 @lp2");
    }
  });

  it("E051 needs the SAME landing page; another stored page the file also carries is fine", async () => {
    const res = await run(
      `${META_HEADER}\n${row({})}\n${row({ name: "URJ_VID_001 @lp2" })}\n`,
      {
        registeredLandingCodes: LANDING,
        findExisting: stored([rec("lp2", "b1")]),
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toEqual(["E051"]);
      expect(res.errors[0]?.message).toContain("URJ_VID_001 @lp2");
    }
  });

  it("rejects a renamed ad (the day stored under another page the file lacks) with E052", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
      findExisting: stored([rec(null, "b1")]),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.code)).toEqual(["E052"]);
      expect(res.errors[0]?.message).toContain("different landing page");
      expect(res.errors[0]?.message).toContain("b1");
    }
  });

  it("guards the rename in the other direction too (code removed)", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredLandingCodes: LANDING,
      findExisting: stored([rec("lp2", "b1")]),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toEqual(["E052"]);
  });

  it("upsert skips E051 but still applies the rename guard", async () => {
    const same = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
      allowExisting: true,
      findExisting: stored([rec("lp2", "b1")]),
    });
    expect(same.ok).toBe(true);

    const renamed = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
      allowExisting: true,
      findExisting: stored([rec(null, "b1")]),
    });
    expect(renamed.ok).toBe(false);
    if (!renamed.ok) expect(renamed.errors.map((e) => e.code)).toEqual(["E052"]);
  });

  it("asks the store ONCE per file, with each day once", async () => {
    let calls = 0;
    let asked: ExistingDayQuery[] = [];
    const res = await run(
      `${META_HEADER}\n${row({})}\n${row({ name: "URJ_VID_001 @lp2" })}\n${row({ name: "URJ_VID_001 @ramadan-sale" })}\n${row({ name: "URJ_VID_002", date: "2026-05-02" })}\n`,
      {
        registeredLandingCodes: LANDING,
        findExisting: async (days) => {
          calls++;
          asked = days;
          return [];
        },
      },
    );
    expect(res.ok).toBe(true);
    expect(calls).toBe(1);
    expect(asked.map((d) => `${d.creativeName}|${d.date}`).sort()).toEqual([
      "URJ_VID_001|2026-05-01",
      "URJ_VID_002|2026-05-02",
    ]);
  });

  it("ignores records the lookup over-returns for days the file doesn't carry", async () => {
    const res = await run(`${META_HEADER}\n${row({})}\n`, {
      registeredLandingCodes: LANDING,
      findExisting: stored([rec(null, "b1", { date: "2026-05-09" })]),
    });
    expect(res.ok).toBe(true);
  });

  it("doesn't call a valid `@code` row a rename when its main-page sibling fails another check", async () => {
    const res = await run(
      `${META_HEADER}\n${row({ spend: "twelve" })}\n${row({ name: "URJ_VID_001 @lp2" })}\n`,
      {
        registeredLandingCodes: LANDING,
        findExisting: stored([rec(null, "b1")]),
      },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.map((e) => e.code)).toEqual(["E040"]);
  });

  it("says to upload only the days after the rename (E052)", async () => {
    const res = await run(`${META_HEADER}\n${row({ name: "URJ_VID_001 @lp2" })}\n`, {
      registeredLandingCodes: LANDING,
      findExisting: stored([rec(null, "b1")]),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors[0]?.message).toContain("upload only the days after the rename");
  });
});
