import { beforeAll, describe, expect, it } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

// NOTE: this suite deliberately does NOT `vi.mock("@/lib/tenant")` — it
// exercises the REAL cookieless override (`runWithTenant` + AsyncLocalStorage +
// `getActiveAccountId`), which is the whole point of the MCP tenant path.

import { db } from "@/lib/db";
import {
  users,
  userAccounts,
  apiTokens,
  creatives,
  storeOrders,
  storeSourceMappings,
} from "@/db/schema";
import { insertVersion, listVersions, makeVersionLive, upsertTrial } from "@/db/queries/price-structure";
import { sampleVersionData } from "@/price-structure/engine/sample";
import { eq } from "drizzle-orm";
import {
  runWithTenant,
  getActiveAccountId,
  allowedAccountsForUser,
} from "@/lib/tenant";
import { createApiToken, verifyApiToken, revokeApiToken } from "@/lib/api-token";
import { registerMcpTools } from "@/lib/mcp/tools";
import { runWithMcpActor } from "@/lib/mcp/runtime";
import type { SessionUser } from "@/lib/auth";
import { resetAndSeed } from "./fixtures";

const RESTRICTED_ID = "cccccccc-0000-0000-0000-0000000000c1"; // member of A only
const ADMIN_ID = "cccccccc-0000-0000-0000-0000000000ad"; // all_accounts

const restricted: SessionUser = {
  id: RESTRICTED_ID,
  email: "restricted@mcp.test",
  name: "Restricted",
  role: "editor",
  permissions: null,
  allAccounts: false,
  avatarUrl: null,
};

beforeAll(async () => {
  await resetAndSeed(); // seeds ACCOUNT_A (with perf data) + ACCOUNT_B
  await db.insert(users).values([
    { id: RESTRICTED_ID, email: "restricted@mcp.test", name: "Restricted", role: "editor", allAccounts: false },
    { id: ADMIN_ID, email: "admin@mcp.test", name: "Admin", role: "admin", allAccounts: true },
  ]);
  await db.insert(userAccounts).values({ userId: RESTRICTED_ID, accountId: ACCOUNT_A });
});

/** The shape every registered MCP tool callback returns. */
interface ToolResult {
  content: { text: string }[];
  isError?: boolean;
}
type ToolCallback = (args: unknown, extra: unknown) => Promise<ToolResult>;

/** Capture the registered tool callbacks without a real MCP server. */
function loadTools(): Map<string, ToolCallback> {
  const tools = new Map<string, ToolCallback>();
  const stub = {
    registerTool: (name: string, _cfg: unknown, cb: ToolCallback) => {
      tools.set(name, cb);
    },
  };
  registerMcpTools(stub as never);
  return tools;
}

function parse(result: { content: { text: string }[] }) {
  return JSON.parse(result.content[0]!.text);
}

describe("api tokens — create / verify / revoke round-trip", () => {
  it("verifies a fresh token to its owner, then rejects it once revoked", async () => {
    const { raw, row } = await createApiToken(RESTRICTED_ID, "Round-trip");

    const good = await verifyApiToken(`Bearer ${raw}`);
    expect(good?.user.id).toBe(RESTRICTED_ID);
    expect(good?.tokenId).toBe(row.id);

    // Garbage / wrong secret → null, no throw.
    expect(await verifyApiToken("Bearer cwz_not_a_real_token_value_here")).toBeNull();
    expect(await verifyApiToken(null)).toBeNull();
    expect(await verifyApiToken("Bearer xyz")).toBeNull();

    await revokeApiToken(row.id, RESTRICTED_ID);
    expect(await verifyApiToken(`Bearer ${raw}`)).toBeNull();
  });

  it("stamps last_used_at on use", async () => {
    const { raw, row } = await createApiToken(RESTRICTED_ID, "Stamp");
    const [before] = await db
      .select({ lastUsedAt: apiTokens.lastUsedAt })
      .from(apiTokens)
      .where(eq(apiTokens.id, row.id));
    expect(before!.lastUsedAt).toBeNull();
    await verifyApiToken(`Bearer ${raw}`);
    const [after] = await db
      .select({ lastUsedAt: apiTokens.lastUsedAt })
      .from(apiTokens)
      .where(eq(apiTokens.id, row.id));
    expect(after!.lastUsedAt).not.toBeNull();
  });
});

describe("runWithTenant override matrix", () => {
  it("override WINS: getActiveAccountId returns the injected account", async () => {
    const seen = await runWithTenant(ACCOUNT_A, RESTRICTED_ID, () => getActiveAccountId());
    expect(seen).toBe(ACCOUNT_A);
  });

  it("REJECTS a disallowed account for the user", async () => {
    await expect(
      runWithTenant(ACCOUNT_B, RESTRICTED_ID, async () => "unreachable"),
    ).rejects.toThrow(/not allowed/i);
  });

  it("an all-accounts user may enter any brand", async () => {
    const seen = await runWithTenant(ACCOUNT_B, ADMIN_ID, () => getActiveAccountId());
    expect(seen).toBe(ACCOUNT_B);
  });

  it("cookie fallback intact: OUTSIDE the override the injected account does not leak", async () => {
    // With no override AND no request cookies (vitest), getActiveAccountId takes
    // the cookie path — which can't resolve here, so it must NOT return ACCOUNT_A.
    await expect(getActiveAccountId()).rejects.toBeDefined();
  });
});

describe("MCP tools — brand scoping for a restricted user", () => {
  it("list_brands returns ONLY the user's allowed brand", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor(
      { user: restricted, tokenId: "t" },
      () => tools.get("list_brands")!({}, {}),
    );
    const out = JSON.parse(res.content[0]!.text);
    expect(out.brands.map((b: { id: string }) => b.id)).toEqual([ACCOUNT_A]);
  });

  it("get_kpis with no brand defaults to the single allowed brand and returns its numbers", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor(
      { user: restricted, tokenId: "t" },
      () => tools.get("get_kpis")!({}, {}),
    );
    const out = parse(res);
    expect(out.brand.id).toBe(ACCOUNT_A);
    // Fixture Account A non-excluded spend = 400 (see tests/db/fixtures.ts).
    expect(out.totals.spend).toBe(400);
  });

  it("get_creative names each campaign's objective in its per-campaign rows", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor(
      { user: restricted, tokenId: "t" },
      () => tools.get("get_creative")!({ name: "A-Creative-1", include_excluded: true }, {}),
    );
    const out = parse(res);
    expect(out.byCampaign.length).toBeGreaterThan(0);
    for (const row of out.byCampaign as Array<{ campaign: string; objective: string }>) {
      // Every fixture campaign runs under "Sales" (tests/db/fixtures.ts).
      expect(row.objective).toBe("Sales");
    }
  });

  it("get_creative gives a video its viewers, and only a video (17.7, 2026-12)", async () => {
    const tools = loadTools();
    const call = async (name: string) =>
      parse(
        await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
          tools.get("get_creative")!({ name }, {}),
        ),
      );
    // A-Creative-1 is a video with no video counts in the fixtures: the block
    // is there, with zero plays and no rates (never 0%).
    const video = await call("A-Creative-1");
    expect(video.video).toMatchObject({ plays_2s: 0, hook_rate: null, hold_rate: null });
    const image = await call("A-Creative-2");
    expect(image.video).toBeNull();
  });

  it("get_creative carries the creative page's Rate and fatigue (list 4.15–4.16a, 2026-12)", async () => {
    const tools = loadTools();
    const out = parse(
      await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_creative")!({ name: "A-Creative-1" }, {}),
      ),
    );
    // Fixture spend is far under the fair test ($300 on 5 days): N/A, with
    // the spend and days behind it.
    expect(out.rate.total.verdict).toBe("na");
    expect(out.rate.total.spend).toBeGreaterThan(0);
    const platforms = (out.rate.by_platform as Array<{ platform: string }>).map((r) => r.platform);
    expect(platforms.length).toBeGreaterThan(0);
    // Fatigue: one row per platform, and the all-platforms line adds them up.
    const rows = out.fatigue.by_platform as Array<{ platform: string; verdict: string }>;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.platform !== "google")).toBe(true);
    expect(out.fatigue.all_platforms).not.toBeNull();
    expect(typeof out.fatigue.all_platforms.verdict).toBe("string");
  });

  it("list_campaigns keeps its ad-set grain, and rolls up per campaign on request (2026-11)", async () => {
    const tools = loadTools();
    const call = async (args: Record<string, unknown>) =>
      parse(
        await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
          tools.get("list_campaigns")!({ from: "2026-01-01", to: "2026-01-31", ...args }, {}),
        ),
      );
    // Default: one row per AD SET, as always — now naming its two parts.
    const adSets = await call({});
    expect(adSets.level).toBe("ad_set");
    const one = (adSets.campaigns as Array<Record<string, unknown>>).find(
      (c) => c.campaign === "Camp One ➤ Broad (IG)",
    )!;
    expect(one).toMatchObject({ parent_campaign: "Camp One", ad_set: "Broad", spend: 200 });
    // level "campaign": the campaign above it, its ad sets rolled up.
    const campaigns = await call({ level: "campaign" });
    expect(campaigns.level).toBe("campaign");
    const parent = (campaigns.campaigns as Array<Record<string, unknown>>).find(
      (c) => c.campaign === "Camp One",
    )!;
    expect(parent).toMatchObject({ network: "meta", ad_sets: 1, has_data: true, spend: 200 });
    expect(parent.objectives).toEqual(["Sales"]);
    // The budget setup rides along at both grains (2027-01-01).
    expect(parent.budget_setup).toEqual(one.budget_setup);
    expect(parent).toHaveProperty("budget_setup.type");
    // Another brand's campaign never appears.
    expect(
      (campaigns.campaigns as Array<Record<string, unknown>>).some((c) => c.campaign === "Camp B"),
    ).toBe(false);
  });

  it("get_campaign names the campaign an ad set sits under", async () => {
    const tools = loadTools();
    const out = parse(
      await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_campaign")!({ name: "Camp One ➤ Broad (IG)" }, {}),
      ),
    );
    expect(out.campaign).toMatchObject({
      name: "Camp One ➤ Broad (IG)",
      parent_campaign: "Camp One",
      network: "meta",
      ad_set: "Broad",
    });
  });

  it("get_campaign reads a whole CAMPAIGN on request (level: campaign, 2026-11)", async () => {
    const tools = loadTools();
    const call = (args: Record<string, unknown>) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_campaign")!({ from: "2026-01-01", to: "2026-01-31", ...args }, {}),
      );
    const out = parse(await call({ name: "Camp One", level: "campaign" }));
    expect(out.level).toBe("campaign");
    expect(out.campaign).toMatchObject({
      name: "Camp One",
      network: "meta",
      ad_sets: 1,
      objectives: ["Sales"],
      platforms: ["instagram"],
    });
    // The campaign's totals are its ad sets' records summed (excluded hidden).
    expect(out.totals.spend).toBe(200);
    expect(out.adSets).toHaveLength(1);
    expect(out.adSets[0]).toMatchObject({
      campaign: "Camp One ➤ Broad (IG)",
      ad_set: "Broad",
      platform: "instagram",
      has_data: true,
      spend: 200,
    });
    expect(out.dailyByAdSet.length).toBeGreaterThan(0);
    // The same name with a network that doesn't have it, an ad set's stored
    // name, and another brand's campaign: all "no such campaign", never data.
    for (const args of [
      { name: "Camp One", level: "campaign", network: "tiktok" },
      { name: "Camp One ➤ Broad (IG)", level: "campaign" },
      { name: "Camp B", level: "campaign" },
    ]) {
      const res = await call(args);
      expect(res.isError).toBe(true);
      expect(res.content[0]!.text).toMatch(/No campaign named/);
    }
  });

  it("get_timeseries breaks down by campaign as well as by ad set", async () => {
    const tools = loadTools();
    const call = (dimension: string) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_timeseries")!({ from: "2026-01-01", to: "2026-01-03", dimension }, {}),
      ).then(parse);
    const byCampaign = await call("parent_campaign");
    expect(byCampaign.dimension).toBe("parent_campaign");
    const keys = new Set((byCampaign.points as Array<{ key: string }>).map((p) => p.key));
    expect([...keys].sort()).toEqual(["Camp One", "Camp Two"]);
    const total = (byCampaign.points as Array<{ key: string; spend: number }>)
      .filter((p) => p.key === "Camp One")
      .reduce((s, p) => s + p.spend, 0);
    expect(total).toBe(200);
    // "campaign" is still the AD SET, keyed by its stored name.
    const byAdSet = await call("campaign");
    expect(
      (byAdSet.points as Array<{ key: string }>).some((p) => p.key === "Camp One ➤ Broad (IG)"),
    ).toBe(true);
  });

  it("get_canvas_patterns folds to campaigns on request (level: campaign)", async () => {
    const tools = loadTools();
    const call = (args: Record<string, unknown>) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_canvas_patterns")!({ from: "2026-01-01", to: "2026-01-03", ...args }, {}),
      ).then(parse);
    expect((await call({})).level).toBe("ad_set");

    const out = await call({ level: "campaign" });
    expect(out.level).toBe("campaign");
    const shared = out.patterns.find((p: { key: string }) => p.key === "most_shared");
    expect(shared.label).toBe("Most shared: «A-Creative-1» feeds 2 campaigns");
    expect(shared.items[0].campaigns.map((c: { name: string }) => c.name).sort()).toEqual([
      "Camp One",
      "Camp Two",
    ]);
    // A campaign item says which network it is on and how many ad sets it has.
    const shown = await call({ level: "campaign", include_excluded: true });
    const lean = shown.patterns.find((p: { key: string }) => p.key === "leans_on_one");
    expect(lean.items[0]).toMatchObject({ name: "Camp One", network: "meta", ad_sets: 1 });
    expect(lean.items[0].top_share).toBe(0.83);
  });

  it("get_canvas_patterns returns the Canvas insight strip as data", async () => {
    const tools = loadTools();
    const call = (args: Record<string, unknown>) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_canvas_patterns")!(args, {}),
      ).then(parse);
    const JAN = { from: "2026-01-01", to: "2026-01-03" };

    // Default (excluded hidden): A-Creative-1 runs in both campaigns.
    const hidden = await call(JAN);
    expect(hidden.brand.id).toBe(ACCOUNT_A);
    expect(hidden.excluded_records).toBeDefined();
    const shared = hidden.patterns.find((p: { key: string }) => p.key === "most_shared");
    expect(shared.items[0].name).toBe("A-Creative-1");
    expect(shared.items[0].campaigns.map((c: { name: string }) => c.name).sort()).toEqual([
      "Camp One ➤ Broad (IG)",
      "Camp Two ➤ Broad (FB)",
    ]);
    // $200 pairings are under the default $500 min spend → rated N/A, so
    // no Rate pattern fires.
    expect(hidden.patterns.map((p: { key: string }) => p.key)).not.toContain("unscaled_winner");

    // Counting the excluded row: A-Creative-2 spent $1,000 at 9,999 in Camp
    // One — 83% of that campaign's $1,200, which ran 2 creatives.
    const shown = await call({ ...JAN, include_excluded: true });
    const lean = shown.patterns.find((p: { key: string }) => p.key === "leans_on_one");
    expect(lean.items).toHaveLength(1);
    expect(lean.items[0].name).toBe("Camp One ➤ Broad (IG)");
    expect(lean.items[0].creatives_in_range).toBe(2);
    expect(lean.items[0].top_creative.name).toBe("A-Creative-2");
    expect(lean.items[0].top_share).toBe(0.83);

    // LAUNCHED: Jan 1 is everyone's first spend day, so in JAN it is all a
    // launch; from Jan 2 on, only the excluded-only A-Creative-2 (shown).
    const launched = hidden.patterns.find((p: { key: string }) => p.key === "launched");
    expect(
      launched.items.find((i: { name: string }) => i.name === "A-Creative-1").first_spend_day,
    ).toBe("2026-01-01");
    const later = await call({ from: "2026-01-02", to: "2026-01-03", include_excluded: true });
    const l2 = later.patterns.find((p: { key: string }) => p.key === "launched");
    expect(l2.items.map((i: { name: string }) => i.name)).toEqual(["A-Creative-2"]);
    expect(l2.items[0].first_spend_day).toBe("2026-01-03");
  });

  it("get_kpis for a brand the user lacks → error result (never Account B data)", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor(
      { user: restricted, tokenId: "t" },
      () => tools.get("get_kpis")!({ brand: "Account B" }, {}),
    );
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/Unknown brand|allowed brands/i);
  });

  it("echoes the exclusion state, and include_excluded changes the numbers", async () => {
    const tools = loadTools();
    const call = (args: Record<string, unknown>) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("get_kpis")!(args, {}),
      );

    // Default: the app's convention — excluded records are HIDDEN, and the
    // envelope says so rather than leaving the caller to guess.
    const hidden = parse(await call({}));
    expect(hidden.excluded_records).toBe("hidden");
    expect(hidden.totals.spend).toBe(400);

    // Opting in counts the fixture's excluded 1,000 row.
    const included = parse(await call({ include_excluded: true }));
    expect(included.excluded_records).toBe("included");
    expect(included.totals.spend).toBe(1400);
  });

  it("every aggregate tool echoes excluded_records; non-aggregate tools stay quiet", async () => {
    const tools = loadTools();
    const echo = async (name: string, args: Record<string, unknown> = {}) =>
      parse(
        await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
          tools.get(name)!(args, {}),
        ),
      ).excluded_records;

    const range = { from: "2026-01-01", to: "2026-01-31" };
    expect(await echo("get_kpis")).toBe("hidden");
    expect(await echo("list_creatives")).toBe("hidden");
    expect(await echo("list_campaigns")).toBe("hidden");
    expect(await echo("get_summary")).toBe("hidden");
    // These callbacks are invoked directly, so the SDK's schema parsing — and
    // with it every zod `.default()` — hasn't run: pass what a real call would
    // have been given.
    expect(await echo("get_timeseries", { dimension: "platform" })).toBe("hidden");
    expect(await echo("get_funnel", range)).toBe("hidden");
    expect(await echo("get_summary", { include_excluded: true })).toBe("included");

    // Brand list and data freshness read no aggregates — no noise added there.
    expect(await echo("list_brands")).toBeUndefined();
    expect(await echo("get_data_freshness")).toBeUndefined();
  });

  it("get_funnel reads the range, what it is compared with and, on request, each day", async () => {
    const tools = loadTools();
    const call = async (args: Record<string, unknown>) =>
      parse(
        await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
          tools.get("get_funnel")!({ from: "2026-01-02", to: "2026-01-02", ...args }, {}),
        ),
      );

    const day = await call({ against: "before", by_day: true });
    expect(day.volumes).toMatchObject({ spend: 100, impressions: 1000, clicks: 100 });
    expect(day.against).toMatchObject({ from: "2026-01-01", to: "2026-01-01", volumes: { spend: 300 } });
    expect(day.days.map((d: { date: string }) => d.date)).toEqual(["2026-01-02"]);

    // Any dates, and the schema refuses what it can't read.
    expect((await call({ against: "2026-01-01..2026-01-01" })).against).toMatchObject({ volumes: { spend: 300 } });

    const alone = await call({ against: "none" });
    expect(alone.against).toBeNull();
    expect(alone.fellMost).toBeNull();
    expect(alone.days).toBeUndefined();
    // Nothing recorded a week earlier: said, never compared with zeros.
    expect((await call({ against: "weekday" })).against).toEqual({
      from: "2025-12-26",
      to: "2025-12-26",
      results: "none",
    });
  });

  it("list_creatives exposes stages and filters on them", async () => {
    // Account A's creatives: one declared Retargeting, one left unassigned.
    await db
      .update(creatives)
      .set({ stages: ["Retargeting"] })
      .where(eq(creatives.name, "A-Creative-1"));
    await db
      .update(creatives)
      .set({ stages: [] })
      .where(eq(creatives.name, "A-Creative-2"));

    const tools = loadTools();
    const call = (args: Record<string, unknown>) =>
      runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
        tools.get("list_creatives")!(args, {}),
      );

    const all = parse(await call({}));
    const one = all.creatives.find(
      (c: { name: string }) => c.name === "A-Creative-1",
    );
    expect(one.stages).toEqual(["Retargeting"]);

    // The filter narrows to the declared creative only.
    const filtered = parse(await call({ stages: ["Retargeting"] }));
    expect(filtered.creatives.map((c: { name: string }) => c.name)).toEqual([
      "A-Creative-1",
    ]);

    // A stage nobody carries returns nothing, not everything.
    const empty = parse(await call({ stages: ["Activation"] }));
    expect(empty.creatives).toHaveLength(0);
  });

  it("diagnose_campaign returns the bundle envelope, instructions and all", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
      tools.get("diagnose_campaign")!(
        { campaign: "Camp One ➤ Broad (IG)", window_days: 30, include_excluded: false },
        {},
      ),
    );
    expect(res.isError).toBeUndefined();
    const b = parse(res);
    // The house envelope: brand + range + the exclusion echo.
    expect(b.brand.id).toBe(ACCOUNT_A);
    expect(b.range.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(b.range.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(b.excluded_records).toBe("hidden");
    // …and the bundle's own sections, including the two authored blocks that
    // make it usable by a model that has never seen this system.
    for (const key of [
      "meta",
      "series",
      "creatives",
      "benchmarks",
      "budget",
      "conventions",
      "instructions",
    ]) {
      expect(b[key], `${key} missing from the bundle`).toBeDefined();
    }
    expect(b.meta.name).toBe("Camp One ➤ Broad (IG)");
    expect(b.instructions).toMatch(/INTERVIEW RULE/);
    expect(b.conventions).toMatch(/REACH AND FREQUENCY ARE NOT TRACKED/);
  });

  it("diagnose_campaign refuses an unknown campaign and names the way out", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
      tools.get("diagnose_campaign")!({ campaign: "Nope ➤ None (IG)" }, {}),
    );
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/list_campaigns/);
  });

  it("diagnose_campaign cannot reach a brand the caller isn't a member of", async () => {
    const tools = loadTools();
    const res = await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
      tools.get("diagnose_campaign")!(
        { brand: "Account B", campaign: "Camp B ➤ Broad (IG)" },
        {},
      ),
    );
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/Unknown brand|allowed brands/i);
  });

  it("allowedAccountsForUser mirrors the scoping (belt-and-braces)", async () => {
    const brands = await allowedAccountsForUser(restricted);
    expect(brands.map((b) => b.id)).toEqual([ACCOUNT_A]);
  });
});

describe("get_store — the Attribution page on the MCP (2026-12-24)", () => {
  it("states the page's picture: the ceiling, the shares and the sources that aren't ads", async () => {
    const day = "2025-03-05"; // no ads rows there, so nothing is claimed
    await db.insert(storeSourceMappings).values([
      { accountId: ACCOUNT_A, rawValue: "mcp-ig", platform: "instagram" },
      { accountId: ACCOUNT_A, rawValue: "mcp-mail", platform: null },
    ]);
    const sources = ["mcp-ig", "mcp-ig", "mcp-mail", "mcp-unknown", null];
    await db.insert(storeOrders).values(
      sources.map((utm, i) => ({
        accountId: ACCOUNT_A,
        orderId: `MCP-ATT-${i}`,
        orderDate: day,
        totalAmount: "100.00",
        attributes: utm ? { utm_source: utm } : {},
      })),
    );
    const res = await runWithMcpActor({ user: restricted, tokenId: "t" }, () =>
      loadTools().get("get_store")!({ from: day, to: day }, {}),
    );
    const a = parse(res).attribution;
    expect(a).toMatchObject({
      store_orders: 5,
      claimed: 0,
      with_ad_utm: 2,
      without_utm: 1,
      other_source: 1,
      unmapped_source: 1,
      most_it_can_be: 3,
      claimed_above_it: 0,
    });
    expect(a.by_platform).toHaveLength(1);
    // Under 30 claimed orders there is no score; the estimate still stands.
    expect(a.by_platform[0]).toMatchObject({
      platform: "instagram",
      utm_orders: 2,
      utm_orders_per_100_claimed: null,
      estimated_orders: 3,
    });
    expect(a.without_utm_share.all).toEqual({ orders: 5, without_utm: 1, share: 0.2 });
    expect(a.not_from_ads).toEqual([{ source: "mcp-mail", orders: 1, revenue_sar: 100 }]);
  });
});

describe("get_store — delivery and COD vs prepaid (2026-12-24)", () => {
  it("counts on-the-way orders against the delivery rate and sets COD beside prepaid", async () => {
    const day = "2025-04-10";
    const o = (status: string, payment_method: string | null) => ({ order_status: status, ...(payment_method ? { payment_method } : {}), city: "Riyadh" });
    const rows = [o("delivered", "cod"), o("canceled", "cod"), o("delivered", "mada"), o("shipped", "mada"), o("under_review", null)];
    await db.insert(storeOrders).values(
      rows.map((attributes, i) => ({ accountId: ACCOUNT_A, orderId: `MCP-COD-${i}`, orderDate: day, totalAmount: "100.00", attributes })),
    );
    const out = parse(
      await runWithMcpActor({ user: restricted, tokenId: "t" }, () => loadTools().get("get_store")!({ from: day, to: day }, {})),
    );
    expect(out.totals_sar).toMatchObject({ orders: 5, revenue: 500, revenue_kept: 400 });
    expect(out.outcomes).toMatchObject({ delivery_rate: 0.5, delivered_orders: 2, on_the_way_orders: 1, cancelled_orders: 1 });
    expect(out.cod_vs_prepaid.cod).toMatchObject({ orders: 2, share_of_orders: 0.5, aov_sar: 100, delivery_rate: 0.5, lost_orders: 1, lost_sar: 100 });
    expect(out.cod_vs_prepaid.prepaid).toMatchObject({ orders: 2, delivery_rate: 0.5, lost_orders: 0, lost_sar: 0 });
    expect(out.cod_vs_prepaid.orders_without_payment_method).toBe(1);
    expect(out.cod_vs_prepaid.lost_cod_by_city).toEqual([{ city: "Riyadh", cod_orders: 2, lost_orders: 1, lost_sar: 100 }]);
    expect(out.cod_vs_prepaid.lost_cod_by_platform).toEqual([{ platform: "unattributed", cod_orders: 2, lost_orders: 1, lost_sar: 100 }]);
  });
});

describe("get_home — the month so far on the MCP (2026-12-25)", () => {
  const call = (permissions: SessionUser["permissions"], args: Record<string, unknown>) =>
    runWithMcpActor({ user: { ...restricted, permissions }, tokenId: "t" }, () => loadTools().get("get_home")!(args, {}));
  const JAN = { from: "2026-01-01", to: "2026-01-03" };

  it("states Home's numbers, and what needs action", async () => {
    const out = parse(await call(null, JAN));
    expect(out.brand.id).toBe(ACCOUNT_A);
    expect(out.range).toEqual(JAN);
    // Raw, as Budget reads it: the excluded record's $1,000 counts.
    expect(out.spend_usd.actual).toBe(1400);
    expect(out.by_day.map((d: { ad_spend_usd: number }) => d.ad_spend_usd)).toEqual([300, 100, 1000]);
    // Pricing is not in the Editor preset; with its page, no live setup is null.
    expect(out).not.toHaveProperty("cml");
    expect(parse(await call(["open.price_results"], JAN)).cml).toBeNull();
    expect(Array.isArray(out.needs_attention)).toBe(true);
  });

  it("states the smaller figures, and every brand the member may open with their totals", async () => {
    const out = parse(await call(null, JAN));
    expect(out.orders).toHaveProperty("actual");
    expect(out.period_before).toEqual({ from: "2025-12-29", to: "2025-12-31" });
    expect(out.store).toHaveProperty("average_order_sar");
    expect(out).toHaveProperty("ads_running_now");
    const all = (permissions: SessionUser["permissions"]) =>
      runWithMcpActor({ user: { ...restricted, permissions }, tokenId: "t" }, () => loadTools().get("get_brands_overview")!(JAN, {}));
    const brands = parse(await all(null));
    expect(brands.range).toEqual(JAN);
    // Only the brands this member belongs to: account B never appears.
    expect(brands.brands.map((b: { id: string }) => b.id)).toEqual([ACCOUNT_A]);
    expect(brands.brands[0].spend_usd).toBe(1400);
    expect(brands.all_brands.spend_usd).toBe(1400);
    expect(brands.all_brands.orders).toBe(out.orders.actual);
    const ordersOnly = parse(await all(["open.orders"]));
    expect(ordersOnly.all_brands).not.toHaveProperty("spend_usd");
    expect(ordersOnly.brands[0]).not.toHaveProperty("roas");
    expect((await all(["open.library"])).isError).toBe(true);
  });

  it("leaves out what the member can't open, and refuses someone Home is closed to", async () => {
    const orders = parse(await call(["open.orders"], JAN));
    expect(orders).toHaveProperty("revenue_sar");
    for (const key of ["spend_usd", "roas", "cml", "usd_to_sar_rate"]) expect(orders).not.toHaveProperty(key);
    expect(JSON.stringify(orders)).not.toContain("1400");
    const closed = await call(["open.library"], JAN);
    expect(closed.isError).toBe(true);
    const other = await call(null, { ...JAN, brand: "account-b" });
    expect(other.isError).toBe(true);
  });
});

describe("Pricing on the MCP: get_actual_cml (Results) and get_pricing_setup", () => {
  const call = (user: SessionUser, args: Record<string, unknown>) =>
    runWithMcpActor({ user, tokenId: "t" }, () => loadTools().get("get_actual_cml")!(args, {}));
  const viewer: SessionUser = { ...restricted, permissions: ["open.price_results", "open.price_lab"] };
  const noPricing: SessionUser = { ...restricted, permissions: [] };

  it("refuses a member Pricing is closed to, and a brand with no version", async () => {
    const refused = await call(noPricing, {});
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain("Open Pricing · Results");
    const none = await call(viewer, {});
    expect(none.isError).toBe(true);
    expect(none.content[0]!.text).toContain("no Pricing setup");
  });

  it("reads the page's own computation: CML withheld while incomplete, against the live setup", async () => {
    const data = sampleVersionData();
    const base = await insertVersion(db, ACCOUNT_A, RESTRICTED_ID, { name: "Base", notes: "", data });
    const none = await call(viewer, {});
    expect(none.isError).toBe(true);
    expect(none.content[0]!.text).toContain("no live Pricing setup");
    await makeVersionLive(ACCOUNT_A, RESTRICTED_ID, { ...base, replaces: null });
    await insertVersion(db, ACCOUNT_A, RESTRICTED_ID, { name: "Second", notes: "", data });
    // An uploaded order with no products: the totals foot, CML is withheld.
    await db.insert(storeOrders).values({
      accountId: ACCOUNT_A,
      orderId: "MCP-ACT-1",
      orderDate: "2026-06-04",
      totalAmount: "230.00",
      attributes: {},
    });
    const out = parse(await call(viewer, { from: "2026-06-01", to: "2026-06-30" }));
    expect(out.brand.id).toBe(ACCOUNT_A);
    expect(out.range).toEqual({ from: "2026-06-01", to: "2026-06-30" });
    expect(out.plan_from.setups.map((x: { name: string }) => x.name)).toEqual(["Base"]);
    expect(out.complete).toBe(false);
    expect(out.headline.cml_pct.actual).toBeNull();
    expect(out.headline.cml.actual).toBeNull();
    expect(out.incomplete_because.orders_without_products).toBe(1);
    const w = out.whole_range;
    expect(w.cml).toBeNull();
    expect(w.store_total_incl_vat).toBe(230);
    expect(w.store_total_incl_vat - w.vat - w.lost - w.open_expected_to_fail).toBeCloseTo(w.net_revenue, 1);
    expect(out.headline.net_revenue.actual).toBeCloseTo(w.net_revenue, 2);
    expect(out.ad_spend_shared_by).toBe("revenue");
    expect(out.orders.uploaded).toBe(1);
    expect(out.plan_bridge).toBeNull();
  });

  it("get_pricing_setup reads the LIVE setup by default, a scenario by name, and never a trial", async () => {
    const read = (user: SessionUser, args: Record<string, unknown>) =>
      runWithMcpActor({ user, tokenId: "t" }, () => loadTools().get("get_pricing_setup")!(args, {}));
    expect((await read(noPricing, {})).isError).toBe(true);
    const all = await listVersions(ACCOUNT_A);
    const base = all.find((v) => v.name === "Base")!;
    const second = all.find((v) => v.name === "Second")!;
    await makeVersionLive(ACCOUNT_A, RESTRICTED_ID, { ...second, replaces: { id: base.id, revision: base.revision } });
    await upsertTrial(ACCOUNT_A, RESTRICTED_ID, second.id, second.data, { ...second.data, products: [] });

    const live = parse(await read(viewer, {}));
    expect(live.setup).toMatchObject({ name: "Second", live: true });
    expect(live.products).toHaveLength(second.data.products.length);
    expect(live.setups).toHaveLength(2);
    // The brief's Ultra 3 at 15% off (§11.1): cost 90, 71.2 SAR left.
    const offer = live.products[0].offers.find((o: { name: string }) => o.name === "15% off");
    expect(offer.customer_pays_incl_vat).toBe(297.5);
    expect(live.plan.orders).toBeGreaterThan(0);
    expect(live.plan.mix.reduce((n: number, m: { share_of_orders: number }) => n + m.share_of_orders, 0)).toBeCloseTo(1, 2);
    expect(parse(await read(viewer, { setup: "base" })).setup.id).toBe(base.id);
    // The CML tool follows the live setup too.
    expect(parse(await call(viewer, { from: "2026-06-01", to: "2026-06-30", against: "now" })).plan_from.setups.map((x: { name: string }) => x.name)).toEqual(["Second"]);
  });
});
