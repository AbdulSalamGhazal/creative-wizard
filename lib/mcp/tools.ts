import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { platformEnum, creativeTypeEnum } from "@/db/schema";
import { CREATIVE_STAGE_OPTIONS, NA_STAGE } from "@/lib/funnel-stages";
import { CREATIVE_STATUSES } from "@/lib/creative-status";
import { defaultDateRange, shiftIso, todayIso } from "@/lib/date-presets";
import { campaignBudgetView, type CampaignBudgetView } from "@/db/queries/campaign-budget";
import { isBudgetSetUp } from "@/lib/campaign-budget";
import { allowedAccountsForUser } from "@/lib/tenant";
import {
  kpis,
  platformMix,
  campaignMix,
  metricOverTime,
  launchFatigue,
  type KpiFilters,
  type BreakdownDimension,
} from "@/db/queries/performance";
import {
  assessFatigue,
  combinePlatformFatigue,
  FATIGUE_TIER_ORDER,
  worstDrop,
  type FatigueAssessment,
} from "@/lib/launch-fatigue";
import { getFairTests } from "@/db/queries/fair-test";
import {
  listCreatives,
  getCreativeByName,
  type CreativeListFilters,
} from "@/db/queries/creatives";
import {
  portfolioCampaigns,
  portfolioParentCampaigns,
  type PortfolioFilters,
  type RowBudgetSetup,
} from "@/db/queries/portfolio";
import {
  campaignMeta,
  campaignAnalytics,
  campaignDailyByCreative,
} from "@/db/queries/campaign";
import { AD_NETWORKS, parseCampaignName } from "@/lib/campaign";
import {
  parentCampaignAdSets,
  parentCampaignDailyByAdSet,
  parentCampaignMeta,
} from "@/db/queries/parent-campaign";
import { creativeStatusMap, statusFor } from "@/db/queries/creative-status";
import { campaignStatusMap, campaignStatusFor } from "@/db/queries/campaign-status";
import { listCreativeSummary, type SummaryRow } from "@/db/queries/summary";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { getRatingConfig } from "@/db/queries/rating";
import { MIN_SPEND_DAYS, rateBlock, rulesForScope } from "@/lib/rating";
import { funnelDays } from "@/db/queries/funnel";
import {
  FUNNEL_COMPARE_DEFAULT,
  compareDates, funnelWindows, missedConversions, parseCompare, readDates, stageCost,
  daysOf,
  inRange,
  stepBlame,
  sumDays,
  type FunnelSum,
} from "@/lib/funnel-days";
import { FUNNEL_STAGE_LABEL, biggestFall, stepRateKey } from "@/lib/funnel-drop";
import { platformHorizons, dataHorizon } from "@/db/queries/series-bounds";
import { campaignDiagnosisInput } from "@/db/queries/diagnosis";
import {
  budgetPacingSeries,
  budgetPlansForMonths,
  getUsdToSarRate,
  listPlanRevisionLog,
  planRevisionStats,
} from "@/db/queries/budget";
import { buildMonthReview } from "@/lib/budget-review";
import { buildRangeModel } from "@/lib/budget-range";
import { buildAttention } from "@/lib/budget-attention";
import { costFigures, costStatus, costTotal } from "@/lib/budget-costs";
import { extraCostsInRange } from "@/db/queries/budget-costs";
import { storeDataHorizon } from "@/db/queries/series-bounds";
import { storeTopProducts } from "@/db/queries/store";
import {
  storeInsightsBreakdown,
  storeInsightsDaily,
  storeInsightsKpis,
  storeInsightsPayment,
  storeInsightsProducts,
  storeInsightsProfit,
  storeInsightsSections,
} from "@/db/queries/store-insights";
import { listWaitingCosts } from "@/db/queries/store-costs";
import { storeConnectionStatus } from "@/db/queries/store-connector";
import {
  platformDataHorizons,
  reconciliationByPlatform,
  reconciliationOverview,
} from "@/db/queries/reconciliation";
import { utmClaimedDaily, utmDailyByBucket, utmSourceBreakdown } from "@/db/queries/store-utms";
import {
  appDrops,
  attributionPicture,
  daysIn,
  historyFrom,
  noUtmFigure,
  noUtmJumps,
  platformScores,
  scopeDays,
} from "@/lib/store-attribution";
import { nonAdSources } from "@/lib/store-utms";
import { landingPageRollup } from "@/db/queries/landing-page-performance";
import { getLandingPageByCode, landingPageCreatives } from "@/db/queries/landing-pages";
import { angleRollup, creativeVideoFunnel, typeRollup } from "@/db/queries/trends";
import { canvasGraph } from "@/db/queries/canvas";
import {
  canvasInsights,
  inspectFor,
  type CanvasInsight,
  type InspectorPairing,
} from "@/lib/canvas";
import { CANVAS_DEFAULT_STATUSES } from "@/validators/canvas";
import { listAllProductOptions, listProducts } from "@/db/queries/products";
import {
  daysInMonth,
  elapsedDaysInMonth,
  pacingDeviation,
  latestCoverage,
  monthEndIso,
  monthKey,
  prevMonthKey,
  monthStartIso,
  pacingVerdict,
  type TrackerBar,
} from "@/lib/budget";
import { resolveBudgetMonth } from "@/validators/budget";
import {
  CHANNEL_LENS,
  PLATFORM_LENS,
  aov,
  avgDeliveryDays,
  deliveryRate,
  grossProfit,
  share,
  sumPay,
  type CodSource,
  type PayCounts,
  type SectionLens,
} from "@/lib/store-insights";
import { reconDelta, reconDeltaPct, reconMatchRate, sumPlatformDays } from "@/lib/reconciliation";
import { STORE_SOURCE_FIELD_KEY } from "@/store/fields";
import { UNATTRIBUTED } from "@/store/sources";
import { serializeDiagnosis } from "@/lib/diagnosis";
import { storeParts, toolRefusal } from "@/lib/mcp/tool-gates";
import { listVersions, type VersionRow } from "@/db/queries/price-structure";
import { plannedExtraDays, pricingResults } from "@/db/queries/price-structure-actual";
import { planDates, planOf } from "@/price-structure/engine/plan";
import { PLAN_AGAINST } from "@/price-structure/actual/results";
import { can } from "@/lib/auth";
import type { Permission } from "@/lib/permissions";
import { homeBrandFigures, homeCml, homeFacts, homeMoney, homeStats } from "@/db/queries/home";
import { homeAccess, homeRange } from "@/lib/home";
import { factsWanted, homeItems, visibleHomeItems } from "@/lib/home-attention";
import { brandsPayload, homePayload } from "@/lib/mcp/home";
import { actualCmlPayload } from "@/lib/mcp/price-structure-actual";
import { pricingSetupPayload } from "@/lib/mcp/price-structure-setup";
import { reportListPayload, reportPayload } from "@/lib/mcp/reports";
import { computeReport, getReportVersion, listReports, listReportVersions, getReport, withholdFor } from "@/db/queries/reports";
import {
  currentActor,
  withBrand,
  ok,
  excludedEcho,
  capRows,
  fail,
  McpToolError,
  type RangeEcho,
} from "@/lib/mcp/runtime";

/**
 * The read-only MCP tool set. Every tool reuses a `db/queries/*` function (never
 * raw SQL), takes a Zod input schema, and returns compact JSON with a
 * `{ brand, range }` echo. Tool descriptions state the conventions the LLM needs:
 * money is USD, dates are YYYY-MM-DD, and blended metrics (CTR/ROAS/CPA/…) are
 * weighted from component sums — never a mean of per-row ratios.
 *
 * v1 is STRICTLY READ-ONLY. To add a tool, follow this pattern (Zod schema +
 * `withBrand` + a query reuse); never introduce a mutating tool here.
 */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const CONVENTIONS =
  "Money is USD. Dates are YYYY-MM-DD. Blended metrics (CTR, ROAS, CPA, CvR, VOC, CPM) are weighted from component sums, never averaged. Records marked excluded-from-aggregates are HIDDEN by default (the app's default view); pass include_excluded: true to count them. Every result echoes `excluded_records` so you never have to guess which convention produced a number. Google reports a REDUCED metric set (no landing-page views, cart/payment events or video views), so it is left out of per-platform creative breakdowns and of every funnel surface; brand- and campaign-level tools include it.";

/**
 * TWO LEVELS (2026-11). The app now has a CAMPAIGN above the AD SET, and the
 * object these tools have always called a "campaign" is the ad set. The tool
 * NAMES and their default grain are unchanged (callers and saved prompts rely
 * on them), so every campaign-shaped description says which level it means.
 */
const TWO_LEVELS =
  'A CAMPAIGN holds AD SETS; an ad set is stored under the name "Campaign ➤ Ad set" (plus " (IG)" / " (FB)" on Instagram / Facebook), and what the app called a "campaign" before 2026-11 is an ad set.';

/** The two parts of an ad set's stored name, for a row that carries only it. */
function adSetParts(
  storedName: string,
  platform: string | undefined,
): { parent_campaign: string; ad_set: string } {
  const { campaign, adset } = parseCampaignName(storedName, platform ?? "");
  return { parent_campaign: campaign, ad_set: adset };
}

/**
 * BREAKING CHANGE (2026-09): the creative-labeling concept "tag" was renamed
 * "angle" everywhere, so the `tags` field and `tags` filter are now `angles`.
 * There is no back-compat alias — a caller still sending `tags` gets a schema
 * error rather than a silently ignored filter. Appended to the description of
 * every tool whose shape changed so an already-connected client sees it.
 */
const ANGLES_RENAME =
  "BREAKING (2026-09): the former `tags` field/filter is now `angles` — `tags` is no longer accepted.";

// Shared input fields (Zod raw-shape fragments).
const brandField = z
  .string()
  .optional()
  .describe(
    "Brand name or id to scope this call to. Optional when you have exactly one brand; required (with the allowed list) otherwise.",
  );
const fromField = z
  .string()
  .regex(ISO)
  .optional()
  .describe("Start date, inclusive (YYYY-MM-DD). Omit for all-time.");
const toField = z
  .string()
  .regex(ISO)
  .optional()
  .describe("End date, inclusive (YYYY-MM-DD). Omit for all-time.");
const platformsField = z
  .array(z.enum(platformEnum))
  .optional()
  .describe(`Restrict to these platforms (${platformEnum.join(", ")}).`);
const typesField = z
  .array(z.enum(creativeTypeEnum))
  .optional()
  .describe("Restrict to these creative types (video, image, slides).");
const productIdsField = z
  .array(z.string())
  .optional()
  .describe("Restrict to these product ids.");
const anglesField = z.array(z.string()).optional().describe("Restrict to these angles.");
/**
 * The creative's MANUAL funnel stage(s) — the team's declaration, never derived
 * from the campaign objective it runs under or from where it spends.
 */
const stagesField = z
  .array(z.enum(CREATIVE_STAGE_OPTIONS))
  .optional()
  .describe(
    "Restrict to creatives carrying ANY of these manual funnel stages (Awareness, Activation, Retargeting). " +
      `"${NA_STAGE}" is the explicit "no clear stage" declaration — different from a creative with no stages declared at all.`,
  );
/**
 * The exclusion lever, on every tool whose numbers come from performance
 * aggregates. It threads into the SAME `includeExcluded` flag the pages use —
 * the `excluded_from_aggregates = false` WHERE convention is never bypassed by
 * hand here any more than it is there.
 */
const includeExcludedField = z
  .boolean()
  .optional()
  .default(false)
  .describe(
    "Include records marked excluded-from-aggregates. Default false, matching the app's default view.",
  );

function rangeEcho(from?: string, to?: string): RangeEcho {
  return { from: from ?? null, to: to ?? null };
}

/** Round money/ratio numbers so payloads stay compact; passes null through. */
/** One window of the funnel as a tool returns it; no rows reads as zeros. */
function funnelFigures(t: FunnelSum | null) {
  return {
    volumes: {
      impressions: t?.impressions ?? 0,
      clicks: t?.clicks ?? 0,
      landingPageViews: t?.landingPageViews ?? 0,
      addToCart: t?.addToCart ?? 0,
      addPayment: t?.addPayment ?? 0,
      conversions: t?.conversions ?? 0,
      spend: r2(t?.spend ?? 0),
    },
    rates: {
      cpm: r2(t?.cpm),
      ctr: t?.ctr ?? null,
      voc: t?.voc ?? null,
      atcRate: t?.atcRate ?? null,
      apRate: t?.apRate ?? null,
      purchaseRate: t?.purchaseRate ?? null,
      cvr: t?.cvr ?? null,
    },
    costEach: {
      click: r2(t && stageCost(t, "clicks")),
      landingPageView: r2(t && stageCost(t, "landingPageViews")),
      addToCart: r2(t && stageCost(t, "addToCart")),
      addPayment: r2(t && stageCost(t, "addPayment")),
      conversion: r2(t && stageCost(t, "conversions")),
    },
    daysWithResults: t?.days ?? 0,
  };
}

function r2(v: number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  return Math.round(v * 100) / 100;
}

/** The same `registerTool`, with the page gate in front of every tool. */
function gated(server: McpServer): Pick<McpServer, "registerTool"> {
  type Run = (...args: unknown[]) => unknown;
  const register = server.registerTool.bind(server) as (name: string, config: unknown, run: Run) => unknown;
  const registerTool = (name: string, config: unknown, run: Run) =>
    register(name, config, async (...args) => {
      const refusal = toolRefusal(name, currentActor().user);
      return refusal ? fail(refusal) : run(...args);
    });
  return { registerTool: registerTool as unknown as McpServer["registerTool"] };
}

export function registerMcpTools(mcp: McpServer): void {
  const server = gated(mcp);
  // 1 ─ list_brands ----------------------------------------------------------
  server.registerTool(
    "list_brands",
    {
      description:
        "List the brands (accounts) you can access, with their ids. Use a brand's name or id as the `brand` argument of the other tools. If you have exactly one brand, the other tools default to it.",
      inputSchema: {},
    },
    async () => {
      const { user } = currentActor();
      const brands = await allowedAccountsForUser(user);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              brands: brands.map((b) => ({ id: b.id, name: b.name })),
            }),
          },
        ],
      };
    },
  );

  // 2 ─ get_kpis -------------------------------------------------------------
  server.registerTool(
    "get_kpis",
    {
      description: `Headline KPIs for a date range — spend, conversions, revenue, CPA, ROAS, CTR, CvR, CPM — plus a per-platform split. Mirrors the dashboard tiles. ${CONVENTIONS} ${ANGLES_RENAME}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        productIds: productIdsField,
        types: typesField,
        angles: anglesField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const filters: KpiFilters = {
          from: args.from,
          to: args.to,
          platforms: args.platforms,
          productIds: args.productIds,
          types: args.types,
          angles: args.angles,
          includeExcluded: args.include_excluded,
        };
        const [k, mix] = await Promise.all([kpis(filters), platformMix(filters)]);
        return ok(brand, rangeEcho(args.from, args.to), {
          totals: {
            spend: r2(k.spend),
            impressions: k.impressions,
            clicks: k.clicks,
            conversions: k.conversions,
            revenue: r2(k.conversionValue),
            ctr: k.ctr,
            cpm: r2(k.cpm),
            cpc: r2(k.cpc),
            cpa: r2(k.cpa),
            roas: r2(k.roas),
            cvr: k.cvr,
            voc: k.voc,
          },
          byPlatform: mix.map((m) => ({
            platform: m.platform,
            spend: r2(m.spend),
            conversions: m.conversions,
            revenue: r2(m.conversionValue),
            cpa: r2(m.cpa),
            roas: r2(m.roas),
            ctr: m.ctr,
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 3 ─ list_creatives -------------------------------------------------------
  server.registerTool(
    "list_creatives",
    {
      description: `List creatives (the Library) with derived status, priority (1-3, null = unrated), manual funnel stage(s), angles, and spend: \`spend7d\` (the last 7 days) and \`spendLifetime\` (every record), both on the chosen platforms. Filterable by status, type, product, angles, stage, and search. Capped at 500 rows (\`truncated\` flag). ${CONVENTIONS} ${ANGLES_RENAME}`,
      inputSchema: {
        brand: brandField,
        status: z
          .array(z.enum(CREATIVE_STATUSES))
          .optional()
          .describe("Restrict to these derived statuses."),
        types: typesField,
        productIds: productIdsField,
        angles: anglesField,
        stages: stagesField,
        q: z.string().optional().describe("Search name/notes/angles (substring)."),
        platforms: platformsField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const filters: CreativeListFilters = {
          statuses: args.status,
          types: args.types,
          productIds: args.productIds,
          angles: args.angles,
          stages: args.stages,
          q: args.q,
          platforms: args.platforms,
          sort: "spend-desc",
          // Drives the 7-day / lifetime spend on every row.
          includeExcluded: args.include_excluded,
        };
        const result = await listCreatives(filters);
        const { rows, truncated } = capRows(result.rows);
        return ok(brand, null, {
          totalMatching: result.totalMatching,
          truncated,
          creatives: rows.map((c) => ({
            id: c.id,
            name: c.name,
            product: c.productName,
            type: c.type,
            status: c.status,
            priority: c.priority,
            stages: c.stages,
            angles: c.angles,
            spend7d: r2(c.spend7d),
            spendLifetime: r2(c.spendLifetime),
            launchDate: c.launchDate,
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 4 ─ get_creative ---------------------------------------------------------
  server.registerTool(
    "get_creative",
    {
      description: `One creative in depth: fields, manual funnel stage(s), angles, per-platform status, and its performance breakdown per AD SET it ran in (all-time unless a range is given). ${TWO_LEVELS} So each \`byCampaign\` row is ONE AD SET: \`campaign\` is its full stored name, \`ad_set\` its own name, \`parent_campaign\` + \`network\` the CAMPAIGN it sits under (sum the rows sharing those two for a campaign's figure — sums, never an average of ratios), with the ad set's objective. A VIDEO also carries \`video\` — the creative page's Viewers block: \`hook_rate\` (2-second plays ÷ the impressions that reported video), \`hold_rate\` (50% views ÷ 2-second plays), \`complete_rate\` (100% ÷ 2-second plays) and the counts behind them (\`plays_2s\`, \`views_25\` … \`views_100\`; each ÷ \`plays_2s\` is the viewer curve), Google left out (it reports no video views); null for any other type. \`rate\` — the creative page's Rate (Ads' verdict): \`total\` on every creative platform with the default rules, and \`by_platform\` with each platform's rules — good / decent / bad by ROAS, or na until, in the dates asked, it spent the rule's minimum on at least ${MIN_SPEND_DAYS} days with spend (spend, days and ROAS beside each verdict). \`fatigue\` — the creative page's Fatigue block: \`by_platform\` judged from the launch on each platform (the Fatigue page's rows), and \`all_platforms\` those platforms' windows ADDED UP and judged the same way (get_trends describes the verdicts); it ignores the range, follows include_excluded, Google left out. ${CONVENTIONS} ${ANGLES_RENAME}`,
      inputSchema: {
        brand: brandField,
        name: z.string().describe("Exact creative name."),
        from: fromField,
        to: toField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const creative = await getCreativeByName(args.name);
        if (!creative) throw new McpToolError(`No creative named "${args.name}".`);
        const [mix, statusMap, video, fairTests, ratingConfig, launches] = await Promise.all([
          campaignMix({
            creativeIds: [creative.id],
            from: args.from,
            to: args.to,
            includeExcluded: args.include_excluded,
          }),
          creativeStatusMap([creative.id]),
          creative.type === "video"
            ? creativeVideoFunnel(creative.id, {
                from: args.from,
                to: args.to,
                includeExcluded: args.include_excluded,
              })
            : Promise.resolve(null),
          getFairTests(args.from, args.to, args.include_excluded ?? false),
          getRatingConfig(),
          launchFatigue({ creativeIds: [creative.id], includeExcluded: args.include_excluded }),
        ]);
        const status = statusFor(statusMap, creative.id);
        const rateOut = (block: ReturnType<typeof fairTests.total.get>, scope: string) => ({
          verdict: rateBlock(block, rulesForScope(ratingConfig, scope)),
          spend: r2(block?.spend ?? 0),
          days_with_spend: block?.spendDays ?? 0,
          roas: r2(block?.roas ?? null),
        });
        const ratePlatforms = Array.from(fairTests.byPlatform.keys())
          .filter((k) => k.startsWith(`${creative.id}|`))
          .map((k) => k.slice(creative.id.length + 1));
        const fatigueOut = (a: FatigueAssessment) => ({
          verdict: a.tier,
          caught_by: a.caughtBy,
          roas_days_1_7: r2(a.w1.roas),
          roas_days_8_30: r2(a.w2.roas),
          roas_days_31_90: r2(a.w3.roas),
          roas_last_7_days: r2(a.recent.roas),
          spend_last_7_days: r2(a.recent.spend),
          best_window_roas: r2(a.bestRoas),
        });
        const fatigueAll = combinePlatformFatigue(launches);
        return ok(brand, rangeEcho(args.from, args.to), {
          creative: {
            id: creative.id,
            name: creative.name,
            product: creative.productName,
            type: creative.type,
            priority: creative.priority,
            stages: creative.stages,
            angles: creative.angles,
            launchDate: creative.launchDate,
            sourceLink: creative.sourceLink,
            status: status.general,
            statusPerPlatform: status.perPlatform,
          },
          byCampaign: mix.map((m) => ({
            campaign: m.campaign,
            ad_set: adSetParts(m.campaign, m.platform).ad_set,
            parent_campaign: m.parentCampaign,
            network: m.network,
            objective: m.objective,
            platform: m.platform,
            spend: r2(m.spend),
            conversions: m.conversions,
            revenue: r2(m.conversionValue),
            cpa: r2(m.cpa),
            roas: r2(m.roas),
            ctr: m.ctr,
          })),
          video: video
            ? {
                hook_rate: video.hookRate,
                hold_rate: video.holdRate,
                complete_rate: video.completeRate,
                impressions: video.impressions,
                plays_2s: video.v2s,
                views_25: video.v25,
                views_50: video.v50,
                views_75: video.v75,
                views_100: video.v100,
              }
            : null,
          rate: {
            total: rateOut(fairTests.total.get(creative.id), "total"),
            by_platform: ratePlatforms.map((pf) => ({
              platform: pf,
              ...rateOut(fairTests.byPlatform.get(`${creative.id}|${pf}`), pf),
            })),
          },
          fatigue: {
            all_platforms: fatigueAll
              ? {
                  launch_date: fatigueAll.launchDate,
                  launch_estimated: fatigueAll.derived,
                  ...fatigueOut(fatigueAll.assessment),
                }
              : null,
            by_platform: launches.map((r) => ({
              platform: r.platform,
              launch_date: r.launchDate,
              launch_estimated: r.derived,
              ...fatigueOut(assessFatigue(r.w1, r.w2, r.w3, r.recent)),
            })),
          },
        }, excludedEcho(args.include_excluded));
      }),
  );

  /** A list row's budget setup, in `budgetBlock`'s words; null = still needed. */
  const budgetSetup = (c: RowBudgetSetup) =>
    c.budgetLevel === null
      ? null
      : {
          level: c.budgetLevel === "campaign" ? "campaign (CBO)" : "ad_set",
          type: c.budgetType,
          end_date: c.budgetEndDate,
        };

  // 5 ─ list_campaigns -------------------------------------------------------
  server.registerTool(
    "list_campaigns",
    {
      description: `The campaign portfolio. ${TWO_LEVELS} Default \`level: "ad_set"\`: one row per AD SET — status (active/inactive), objective, platform(s), and KPIs (spend, orders, revenue, ROAS, CPA, CTR) for a range (defaults to last 30 days); \`campaign\` is its full stored name, \`parent_campaign\` + \`ad_set\` the two parts. \`level: "campaign"\`: one row per CAMPAIGN, its ad sets rolled up (weighted from the summed records, never averaged) — \`ad_sets\` count, every \`objective\` its ad sets carry, active when any ad set is; a campaign that has never run is listed with \`has_data: false\`. \`budget_setup\` is the campaign's: level "campaign (CBO)" or "ad_set" (ABO), daily or lifetime with its end date; null = setup still needed (uploads refuse the campaign). Amounts are in get_campaign. Capped at 500 rows. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        level: z
          .enum(["ad_set", "campaign"])
          .default("ad_set")
          .describe(
            'Row grain: "ad_set" (default — one row per ad set) or "campaign" (one row per campaign, its ad sets rolled up).',
          ),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = defaultRange(args.from, args.to);
        const filters: PortfolioFilters = {
          from: range.from,
          to: range.to,
          platforms: args.platforms,
          includeExcluded: args.include_excluded,
        };
        if (args.level === "campaign") {
          const allParents = await portfolioParentCampaigns(filters);
          const { rows, truncated } = capRows(allParents);
          return ok(brand, rangeEcho(range.from, range.to), {
            level: "campaign",
            count: allParents.length,
            truncated,
            campaigns: rows.map((c) => ({
              id: c.campaignId,
              campaign: c.campaign,
              network: c.network,
              ad_sets: c.adSets,
              status: c.status,
              objectives: c.objectives,
              budget_setup: budgetSetup(c),
              platforms: c.platforms,
              has_data: c.hasData,
              creatives: c.hasData ? c.creatives : null,
              spend: c.hasData ? r2(c.spend) : null,
              orders: c.hasData ? c.orders : null,
              revenue: c.hasData ? r2(c.revenue) : null,
              roas: r2(c.roas),
              cpa: r2(c.cpa),
              ctr: c.ctr,
              lastDate: c.lastDate,
            })),
          }, excludedEcho(args.include_excluded));
        }
        const all = await portfolioCampaigns(filters);
        const { rows, truncated } = capRows(all);
        return ok(brand, rangeEcho(range.from, range.to), {
          level: "ad_set",
          count: all.length,
          truncated,
          campaigns: rows.map((c) => ({
            id: c.campaignId,
            campaign: c.campaign,
            // The CAMPAIGN it sits under (the registry's own row, with its
            // network) and the ad set's own name (platform tag dropped).
            parent_campaign: c.parentCampaign,
            network: c.network,
            ad_set: adSetParts(c.campaign, c.platforms[0]).ad_set,
            status: c.status,
            objective: c.objective,
            budget_setup: budgetSetup(c),
            platforms: c.platforms,
            creatives: c.creatives,
            spend: r2(c.spend),
            orders: c.orders,
            revenue: r2(c.revenue),
            roas: r2(c.roas),
            cpa: r2(c.cpa),
            ctr: c.ctr,
            lastDate: c.lastDate,
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  /**
   * A campaign's budget (2026-12), as its page shows it: the setup, the
   * latest recorded budget, how much of it the range used (lifetime: to
   * date), each ad set's own (ad-set level) and the change log. `forAdSet`
   * narrows to one ad set; under CBO it reports the campaign's shared budget.
   */
  const budgetBlock = (view: CampaignBudgetView | null, forAdSet?: string | null) => {
    if (!view) return null;
    const s = view.setup;
    if (!isBudgetSetUp(s)) {
      return { set_up: false, note: "No budget setup: uploads refuse this campaign until it is set." };
    }
    const shared = forAdSet !== undefined && s.level === "campaign";
    const fig =
      forAdSet === undefined || shared
        ? view.total
        : (view.owners.find((o) => o.ownerName === (forAdSet ?? "")) ?? null);
    return {
      set_up: true,
      level: s.level === "campaign" ? "campaign (CBO)" : "ad_set",
      type: s.type,
      end_date: s.endDate,
      shared_with_campaign: forAdSet !== undefined ? shared : undefined,
      current: fig ? r2(fig.current) : null,
      as_of: view.lastRecorded,
      spend: fig ? r2(fig.spend) : null,
      budgeted: fig ? r2(fig.budget) : null,
      utilization: fig ? fig.utilization : null,
      band: fig ? fig.band : null,
      flight_elapsed: s.type === "lifetime" ? view.elapsed : undefined,
      ad_sets:
        forAdSet === undefined && s.level === "adset"
          ? view.owners.map((o) => ({
              ad_set: o.ownerName,
              current: r2(o.current),
              utilization: o.utilization,
              band: o.band,
            }))
          : undefined,
      changes: view.changes
        .filter((c) => forAdSet === undefined || shared || c.ownerName === forAdSet)
        .slice(0, 50)
        .map((c) => ({
          date: c.date,
          ad_set: c.ownerName === "" ? null : c.ownerName,
          from: r2(c.from),
          to: r2(c.to),
        })),
      note: "Budgets are what each upload's export stated on its last day. utilization = spend / budget: daily sums both over the range's days that had a budget; lifetime is spend to date / the current budget, banded by pace against the flight. Spend here is RAW (exclusions never apply). band: under (<80%), normal, capped (>=95%). A campaign's current sums only the ad sets that are Active now (null when none is); a stopped ad set still lists its own last budget under ad_sets. A budget-level change starts a new history.",
    };
  };

  // 6 ─ get_campaign ---------------------------------------------------------
  server.registerTool(
    "get_campaign",
    {
      description: `One AD SET (a row of list_campaigns at its default level — ${TWO_LEVELS}): totals + KPIs for a range, its liveness status, the campaign it sits under, its budget (its own, or its campaign's shared CBO budget), and the gap-filled daily per-creative series (the exact points its chart draws). \`level: "campaign"\`: one CAMPAIGN instead — \`name\` is the campaign's own name (the \`campaign\` field of list_campaigns at level "campaign"); totals + KPIs over every record of every ad set under it (weighted from the summed records, never an average of its ad sets), its status (active when any ad set is), its budget (setup, latest budget, utilization over the range, per-ad-set budgets, the change log), every registered ad set side by side (\`has_data: false\` for one with nothing in the range), and the gap-filled daily series per ad set. A name is unique per ad network, so pass \`network\` when two networks share it. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        name: z
          .string()
          .describe(
            'Level "ad_set" (default): the exact stored name of the ad set — the `campaign` field of list_campaigns, e.g. "Holiday ➤ Broad (IG)". Level "campaign": the campaign\'s own name, e.g. "Holiday".',
          ),
        level: z
          .enum(["ad_set", "campaign"])
          .default("ad_set")
          .describe('"ad_set" (default — one ad set) or "campaign" (one campaign, its ad sets rolled up).'),
        network: z
          .enum(AD_NETWORKS)
          .optional()
          .describe(
            `Level "campaign" only: the campaign's ad network (${AD_NETWORKS.join(", ")}; meta = Instagram + Facebook). Needed only when the same name exists on two networks.`,
          ),
        from: fromField,
        to: toField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        if (args.level === "campaign") {
          // A campaign's address is network + name. No network given → look
          // the name up on each; two hits is a question for the caller.
          const found = (
            await Promise.all(
              (args.network ? [args.network] : AD_NETWORKS).map((n) =>
                parentCampaignMeta(n, args.name),
              ),
            )
          ).filter((m) => m !== null);
          if (found.length === 0) {
            throw new McpToolError(
              `No campaign named "${args.name}"${args.network ? ` on ${args.network}` : ""}. (An AD SET is read with level "ad_set" and its full stored name.)`,
            );
          }
          if (found.length > 1) {
            throw new McpToolError(
              `"${args.name}" is a campaign on ${found.map((m) => m.network).join(" and ")} — pass \`network\` to pick one.`,
            );
          }
          const parent = found[0]!;
          const range = { from: args.from, to: args.to };
          const [analytics, adSets, daily, budgetView] = await Promise.all([
            campaignAnalytics({ parentId: parent.id }, range, args.include_excluded),
            parentCampaignAdSets(parent.id, range, args.include_excluded),
            parentCampaignDailyByAdSet(parent.id, range, args.include_excluded),
            campaignBudgetView(parent.id, range, todayIso()),
          ]);
          // A daily point is keyed by the ad set's id; its stored name is the
          // key the `adSets` rows (and get_campaign at level "ad_set") use.
          const storedNameOf = new Map(adSets.map((a) => [a.id, a.name]));
          return ok(brand, rangeEcho(args.from, args.to), {
            level: "campaign",
            campaign: {
              id: parent.id,
              name: parent.name,
              network: parent.network,
              status: parent.status,
              ad_sets: parent.adSets.length,
              objectives: [...new Set(parent.adSets.map((a) => a.objective))],
              platforms: [...new Set(parent.adSets.map((a) => a.platform))],
              products: parent.productNames,
              creativeCount: parent.creativeCount,
              firstDate: parent.firstDate,
              lastDate: parent.lastDate,
            },
            totals: analytics.totals,
            budget: budgetBlock(budgetView),
            adSets: adSets.map((a) => ({
              // The ad set's full stored name — what get_campaign (level
              // "ad_set") and list_campaigns call `campaign`.
              campaign: a.name,
              ad_set: a.adsetName,
              platform: a.platform,
              objective: a.objective,
              status: a.status,
              has_data: a.spend !== null,
              creatives: a.spend !== null ? a.creatives : null,
              spend: r2(a.spend),
              orders: a.orders,
              revenue: r2(a.revenue),
              roas: r2(a.roas),
              cpa: r2(a.cpa),
              ctr: a.ctr,
              lastDate: a.lastDate,
            })),
            dailyByAdSet: daily.map((d) => ({
              date: d.date,
              // The ad set's label — its own name plus the platform tag, which
              // is what tells two Meta ad sets of one name apart — and the
              // full stored name, the key that joins a point to `adSets`.
              ad_set: d.creativeName,
              campaign: storedNameOf.get(d.creativeId) ?? null,
              spend: r2(d.spend),
              conversions: d.conversions,
              revenue: r2(d.conversionValue),
              roas: r2(d.roas),
            })),
          }, excludedEcho(args.include_excluded));
        }
        const meta = await campaignMeta(args.name);
        if (!meta) throw new McpToolError(`No ad set named "${args.name}".`);
        const range = { from: args.from, to: args.to };
        const [analytics, daily, statusMap, budgetView] = await Promise.all([
          campaignAnalytics(args.name, range, args.include_excluded),
          campaignDailyByCreative(args.name, range, args.include_excluded),
          campaignStatusMap([meta.id]),
          meta.parent ? campaignBudgetView(meta.parent.id, range, todayIso()) : Promise.resolve(null),
        ]);
        const status: string = campaignStatusFor(statusMap, meta.id);
        return ok(brand, rangeEcho(args.from, args.to), {
          level: "ad_set",
          campaign: {
            name: meta.campaign,
            // The CAMPAIGN this ad set sits under, and the ad set's own name.
            parent_campaign: meta.parent?.name ?? null,
            network: meta.parent?.network ?? null,
            ad_set: meta.adsetName,
            objective: meta.objective,
            platforms: meta.platforms,
            products: meta.productNames,
            creativeCount: meta.creativeCount,
            firstDate: meta.firstDate,
            lastDate: meta.lastDate,
            status,
          },
          totals: analytics.totals,
          budget: budgetBlock(budgetView, meta.adsetName ?? null),
          dailyByCreative: daily.map((d) => ({
            date: d.date,
            creative: d.creativeName,
            spend: r2(d.spend),
            conversions: d.conversions,
            revenue: r2(d.conversionValue),
            roas: r2(d.roas),
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 7 ─ get_summary ----------------------------------------------------------
  server.registerTool(
    "get_summary",
    {
      description: `The Summary table: per creative, a blended TOTAL block plus a per-platform breakdown, for a range. At most 5 platform columns. Capped at 500 rows. Each block carries \`rate\` — the brand's Rate (good / decent / bad / na): the block's ROAS over the range against the thresholds, given only once the creative had a FAIR TEST in that range and scope (that platform; for the total, any creative platform) — at least the minimum spend AND spend on at least ${MIN_SPEND_DAYS} separate days; na otherwise. The platform's override applies to its own block, the brand default to the total. So a short range reads more na. ${CONVENTIONS} ${ANGLES_RENAME}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        types: typesField,
        angles: anglesField,
        q: z.string().optional().describe("Search creatives (substring)."),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const ratingConfig = await getRatingConfig();
        const rateOf = (row: SummaryRow, scope: string) =>
          rateBlock(row.fairTest[scope as keyof SummaryRow["fairTest"]], rulesForScope(ratingConfig, scope));
        const result = await listCreativeSummary({
          from: args.from,
          to: args.to,
          q: args.q,
          platforms: args.platforms,
          types: args.types,
          angles: args.angles,
          includeExcluded: args.include_excluded,
          ratingConfig,
        });
        const { rows, truncated } = capRows(result.rows);
        return ok(brand, rangeEcho(args.from, args.to), {
          platforms: result.platforms,
          truncated,
          rows: rows.map((row) => ({
            creativeId: row.creativeId,
            name: row.name,
            product: row.productName,
            type: row.type,
            status: row.generalStatus,
            total: {
              spend: r2(row.total.spend),
              conversions: row.total.conversions,
              revenue: r2(row.total.conversionValue),
              roas: r2(row.total.roas),
              cpa: r2(row.total.cpa),
              ctr: row.total.ctr,
              cvr: row.total.cvr,
              rate: rateOf(row, "total"),
            },
            perPlatform: Object.fromEntries(
              Object.entries(row.perPlatform).map(([p, b]) => [
                p,
                {
                  spend: r2(b!.spend),
                  roas: r2(b!.roas),
                  conversions: b!.conversions,
                  rate: rateOf(row, p),
                },
              ]),
            ),
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 8 ─ get_timeseries -------------------------------------------------------
  server.registerTool(
    "get_timeseries",
    {
      description: `Daily series broken down by platform, ad set or campaign, gap-filled (no-data days appear as 0) like the dashboard "over time" chart. Each point carries spend, conversions, revenue, CPA, ROAS. ${TWO_LEVELS} So \`dimension: "campaign"\` is one series per AD SET (keyed by its stored name) and \`dimension: "parent_campaign"\` one per CAMPAIGN (keyed by its name — "Name (Network)" only when the brand has that name on two ad networks), each a sum over its ad sets' records. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        dimension: z
          .enum(["platform", "campaign", "parent_campaign"])
          .default("platform")
          .describe(
            'Break the series down by "platform" (default), "campaign" (= the AD SET, the historical name) or "parent_campaign" (= the CAMPAIGN above the ad sets).',
          ),
        platforms: platformsField,
        productIds: productIdsField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const filters: KpiFilters = {
          from: args.from,
          to: args.to,
          platforms: args.platforms,
          productIds: args.productIds,
          includeExcluded: args.include_excluded,
        };
        const dimension: BreakdownDimension = args.dimension;
        const series = await metricOverTime(filters, dimension);
        const { rows, truncated } = capRows(series);
        return ok(brand, rangeEcho(args.from, args.to), {
          dimension,
          truncated,
          points: rows.map((p) => ({
            date: p.date,
            key: p.key,
            spend: r2(p.spend),
            conversions: p.conversions,
            revenue: r2(p.conversionValue),
            cpa: r2(p.cpa),
            roas: r2(p.roas),
          })),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 9 ─ get_funnel -----------------------------------------------------------
  server.registerTool(
    "get_funnel",
    {
      description: `The Funnel page for a range: how many people reached each stage (impressions → clicks → LP views → add-to-cart → add-payment → conversions), each step's rate, the same for the dates it is compared with, and the step whose rate fell the most (3% of itself or more) with the platform behind it and about how many more conversions the old rate would have brought. A rate counts only the records that carry both sides of its step, so it is not always the two volumes divided; a platform whose add-to-cart or add-payment is zero throughout while it has conversions is read as not reporting it (\`zeroReadAsNotReported\`). \`by_day\` adds each day. Google is never in it: it reports none of the middle steps. Requires a date range. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: z.string().regex(ISO).describe("Start date (YYYY-MM-DD). Required."),
        to: z.string().regex(ISO).describe("End date (YYYY-MM-DD). Required."),
        against: z
          .string()
          .refine((v) => parseCompare(v) !== null, {
            message: "Use before, weekday, none or YYYY-MM-DD..YYYY-MM-DD.",
          })
          .optional()
          .default(FUNNEL_COMPARE_DEFAULT)
          .describe(
            'What the range is compared with: "before" (the same number of days right before it, default), "weekday" (the same weekdays in the weeks before, so one day is read against the same day last week), "none", or any dates as "YYYY-MM-DD..YYYY-MM-DD". When the two sides hold a different number of days with results (daysWithResults), compare volumes per day.',
          ),
        by_day: z
          .boolean()
          .optional()
          .default(false)
          .describe("Also return every day of the range. A day with no results is absent, not zero."),
        platforms: platformsField,
        productIds: productIdsField,
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = { from: args.from, to: args.to };
        const compare = compareDates(range, parseCompare(args.against ?? "") ?? FUNNEL_COMPARE_DEFAULT);
        const rows = await funnelDays({
          ...readDates(range, compare, range),
          platforms: args.platforms,
          productIds: args.productIds,
          includeExcluded: args.include_excluded,
        });
        const { now: nowRows, before: beforeRows, silent } = funnelWindows(rows, range, compare);
        const current = sumDays(nowRows);
        const previous = sumDays(beforeRows);
        const fall = current && previous && biggestFall(current, previous);
        const blame = fall && stepBlame(nowRows, beforeRows, fall.from, fall.to);
        return ok(brand, rangeEcho(args.from, args.to), {
          ...funnelFigures(current),
          zeroReadAsNotReported: silent,
          against: compare && { ...compare, ...(previous ? funnelFigures(previous) : { results: "none" }) },
          fellMost: fall && {
            step: `${FUNNEL_STAGE_LABEL[fall.from]} → ${FUNNEL_STAGE_LABEL[fall.to]}`,
            rate: stepRateKey(fall.from, fall.to),
            now: fall.now,
            before: fall.before,
            mostlyOn: blame,
            conversionsAtOldRate: current && missedConversions(current, fall),
          },
          ...(args.by_day && {
            days: daysOf(range).flatMap((date) => {
              const day = sumDays(inRange(nowRows, { from: date, to: date }));
              return day ? [{ date, ...funnelFigures(day) }] : [];
            }),
          }),
        }, excludedEcho(args.include_excluded));
      }),
  );

  // 10 ─ get_data_freshness --------------------------------------------------
  server.registerTool(
    "get_data_freshness",
    {
      description:
        "Per platform, the latest date that has ANY performance record (the data horizon) plus the overall latest. Use this to caveat lag honestly — numbers for days after a platform's horizon are not-yet-uploaded, not zero. Dates are YYYY-MM-DD.",
      inputSchema: { brand: brandField },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const [perPlatform, overall] = await Promise.all([
          platformHorizons(),
          dataHorizon(),
        ]);
        return ok(brand, null, {
          latestOverall: overall,
          latestPerPlatform: perPlatform,
        });
      }),
  );

  // 11 ─ diagnose_campaign ---------------------------------------------------
  server.registerTool(
    "diagnose_campaign",
    {
      description:
        `Returns a full diagnostic bundle for ONE AD SET (${TWO_LEVELS} The bundle's own wording still says "campaign" for it) PLUS embedded instructions — its daily series and weekly history, every creative in it with cross-ad-set context, this brand's same-platform benchmarks, the budget position, and the house conventions. FOLLOW THE EMBEDDED INSTRUCTIONS EXACTLY: interview the user for the data this system does not have (reach and frequency, explicitly) BEFORE concluding anything, then render the report as an artifact. This system does not diagnose — you do, from this bundle.`,
      inputSchema: {
        brand: brandField,
        campaign: z
          .string()
          .describe(
            "Exact stored name of the ad set — the `campaign` field of list_campaigns (default level).",
          ),
        window_days: z
          .number()
          .int()
          .min(7)
          .max(120)
          .optional()
          .default(30)
          .describe("How many days of DAILY detail to include (7-120, default 30). Everything before it arrives as weekly rollups."),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const input = await campaignDiagnosisInput(brand, args.campaign, {
          windowDays: args.window_days,
          includeExcluded: args.include_excluded,
          todayIso: todayIso(),
        });
        if (!input) {
          throw new McpToolError(
            `No ad set named "${args.campaign}" in ${brand.name}. This tool reads ONE AD SET by its full stored name ("Campaign ➤ Ad set") — call list_campaigns (default level) for the exact names.`,
          );
        }
        const bundle = serializeDiagnosis(input);
        return ok(
          brand,
          rangeEcho(input.window.from, input.window.to),
          bundle as unknown as Record<string, unknown>,
          excludedEcho(args.include_excluded),
        );
      }),
  );

  // 12 ─ list_products -------------------------------------------------------
  server.registerTool(
    "list_products",
    {
      description:
        "The brand's products with their ids — the values the `productIds` filter of the other tools takes. Archived products are left out unless include_archived is true (their past records still exist).",
      inputSchema: {
        brand: brandField,
        include_archived: z
          .boolean()
          .optional()
          .default(false)
          .describe("Also list archived products."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const products = args.include_archived
          ? await listAllProductOptions()
          : await listProducts();
        return ok(brand, null, { products });
      }),
  );

  // 13 ─ get_budget ----------------------------------------------------------
  server.registerTool(
    "get_budget",
    {
      description:
        "One month of Budget, exactly as Budget → Daily reads it: the plan against actual spend — the brand total, each platform and each planned objective bucket — with pacing, the month-end projection, the reserve (planned, used, remaining), the store-revenue target against actual revenue, orders, and ROAS (actual, target, projected). SPEND IS USD; REVENUE IS SAR (the store's currency); ROAS converts spend at the brand's USD→SAR rate (`usd_to_sar_rate`, set on Admin → Brands — one rate for the whole brand). Pacing compares each platform through the days ITS data covers (not the calendar): `plan_to_date` is what the plan expected through that coverage and `deviation` = (actual − plan_to_date) ÷ plan_to_date (positive = ahead/overspending, negative = behind). Budget actuals are RAW totals — exclusions never apply here, by design. Revenue has no per-platform split in Budget. Each platform also carries `results` — PLATFORM-REPORTED purchases, purchase value (USD), ROAS (value ÷ spend) and CPA (spend ÷ purchases), over the same raw records and the same covered days as its `actual` spend; null = the platform doesn't report that field (never 0). These are the platforms' own claims, never compared with store revenue and with no target. Each platform row also says where its pace lands (`projected_month_end`) and what each remaining day must spend to land on plan (`needed_per_day`). `needs_attention` lists what wants a decision this month. EXTRA COSTS (`extra_costs`) are marketing money no platform upload reports: influencer deals, partnership ads. They count as spent on their own days, sit INSIDE `spend_usd` and ROAS, and stay OUT of every `platforms_usd` row, which is ad money only (each platform's own costs are in its `extra_costs`). `funding` says whether a cost raised the month's total (`on_top`, which also raises the revenue target) or came out of the plan (`from_plan`: a cost that names `platforms` comes off those platforms by its split; one that names none comes off the WHOLE budget, the reserve and every platform giving their share of the stored plan, `taken_from` = ['whole_budget']. `platforms_usd` plans are already net of it, and `reserve_usd.taken_by_extra_costs` is the reserve's share). `paid` is what was really paid when it differs from the plan; a cancelled cost counts for nothing. Viewing a month with no plan returns has_plan: false with the actuals only.",
      inputSchema: {
        brand: brandField,
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .optional()
          .describe("Month as YYYY-MM. Defaults to the current month (KSA)."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const today = todayIso();
        const month = resolveBudgetMonth(args.month, today);
        const from = monthStartIso(month);
        const to = monthEndIso(month);
        const [plans, costs, rate, platformCoverage, storeHorizon, series] = await Promise.all([
          budgetPlansForMonths([month]),
          extraCostsInRange(from, to),
          getUsdToSarRate(),
          platformHorizons(),
          storeDataHorizon(),
          budgetPacingSeries(from, to),
        ]);
        // THE model Budget → Daily draws (lib/budget-range.ts) — nothing is
        // re-derived here, so this tool and the page cannot disagree.
        const model = buildRangeModel({
          from,
          to,
          series,
          plans,
          costs,
          rate,
          platforms: [],
          coverage: platformCoverage,
          storeHorizon,
          today,
        });
        const plan = model.monthPlan;
        const hasPlan = !!plan && (plan.allocations.length > 0 || plan.reserveSpendUsd > 0);
        const { spend, revenue, roas } = model.card;
        const reservePlanned = plan?.reserveSpendUsd ?? 0;
        const reserveUsedUsd = model.reserve.kind === "month" ? model.reserve.used : 0;
        const reserveTakenUsd = model.reserve.kind === "month" ? model.reserve.taken : 0;
        const costBar = (c: { plan: number; actual: number } | undefined) => ({
          plan: r2(c?.plan ?? 0),
          spent: r2(c?.actual ?? 0),
        });
        const dayOfMonth = (iso: string | null) => (iso ? Number(iso.slice(8, 10)) : 0);
        const bar = (b: TrackerBar) => ({
          plan: r2(b.plan),
          plan_to_date: r2(b.planToDate),
          actual: r2(b.actual),
          delta: r2(b.delta),
          deviation: b.deviation,
          verdict: pacingVerdict(b.deviation),
        });
        return ok(brand, rangeEcho(from, to), {
          month,
          today,
          plan_mode: plan?.planMode ?? "curve",
          has_plan: hasPlan,
          usd_to_sar_rate: rate,
          day_of_month: elapsedDaysInMonth(month, today),
          days_in_month: daysInMonth(month),
          ads_data_through: latestCoverage(platformCoverage),
          ads_data_through_per_platform: platformCoverage,
          store_data_through: storeHorizon,
          spend_usd: {
            ...bar(spend.bar),
            projected_month_end: r2(spend.projected),
            projected_pct_of_plan:
              spend.projected !== null && spend.bar.plan > 0
                ? spend.projected / spend.bar.plan
                : null,
          },
          platforms_usd: model.board.platforms.map((p) => ({
            platform: p.key,
            ...bar(p),
            // Through this platform's own last covered day.
            data_through: p.lastData,
            projected_month_end: r2(p.projection),
            needed_per_day: r2(p.neededPerDay),
            extra_costs: costBar(model.costs.byPlatform.get(p.key)),
            buckets: p.buckets.map((b) => ({ objective: b.label, ...bar(b) })),
            unplanned: r2(p.unplanned),
            unplanned_buckets: p.unplannedBuckets.map((u) => ({
              objective: u.label,
              actual: r2(u.actual),
            })),
            results: {
              source: "platform-reported" as const,
              purchases: p.results.purchases,
              purchase_value_usd: p.results.purchaseValue,
              roas: r2(p.results.roas),
              cpa_usd: p.results.cpa,
            },
          })),
          unplanned_total_usd: r2(model.board.platforms.reduce((sum, p) => sum + p.unplanned, 0)),
          reserve_usd: {
            planned: r2(reservePlanned),
            used: r2(reserveUsedUsd),
            taken_by_extra_costs: r2(reserveTakenUsd),
            remaining: r2(Math.max(0, reservePlanned - reserveUsedUsd - reserveTakenUsd)),
          },
          // Days the plan leaves for later: no verdict, and never inside the figures above.
          not_planned_days: {
            days: plan?.unplannedDays ?? [],
            spent_usd: r2(spend.outside.amount),
            revenue_sar: r2(revenue.outside.amount),
          },
          extra_costs: {
            total_usd: costBar(model.costs.total),
            no_platform_usd: costBar(model.costs.unassigned),
            items: costs.map((c) => {
              const f = costFigures(c, today, rate, month);
              return {
                name: c.name,
                status: costStatus(c, today),
                note: c.note,
                // This month's part, USD.
                planned_usd: r2(f.planned),
                spent_usd: r2(f.spent),
                funding: c.funding,
                // A from-plan cost comes off the platforms it names, else the whole budget by share.
                taken_from:
                  c.funding !== "from_plan" ? [] : c.platforms.length > 0 ? c.platforms.map((x) => x.key) : ["whole_budget"],
                platforms: c.platforms.map((x) => x.key),
                revenue_target_added_sar: r2(c.revenueSar),
                // The whole deal, in the currency it was agreed in.
                agreed: { amount: r2(costTotal(c)), currency: c.currency },
                paid: c.paid,
                first_day: c.days[0]?.date ?? null,
                last_day: c.days.at(-1)?.date ?? null,
                days: c.days.length,
              };
            }),
          },
          revenue_sar: {
            target: r2(revenue.bar.plan),
            ...bar(revenue.bar),
            projected_month_end: r2(revenue.projected),
          },
          orders: series.days.reduce((sum, d) => sum + d.orders, 0),
          roas: {
            actual: r2(roas.actual),
            target: r2(roas.target),
            month_target: r2(roas.rangeTarget),
            projected: r2(roas.projected),
            deviation:
              roas.actual !== null && roas.target !== null
                ? pacingDeviation(roas.actual, roas.target)
                : null,
            // Revenue and spend both cut at this day of the month.
            through_day: dayOfMonth(roas.through),
          },
          // What Daily's "Needs attention" list shows, as data: platforms
          // more than 15% off pace (with the run-rate over REPORTED days and
          // what each remaining day needs), a projected reserve overshoot at
          // month end, spend with no plan, and stale uploads. Empty for a
          // month that is over or hasn't started.
          needs_attention: buildAttention(model, platformCoverage, today),
        });
      }),
  );

  // 13b ─ get_budget_review --------------------------------------------------
  server.registerTool(
    "get_budget_review",
    {
      description:
        "Budget months compared: for each of the last N months (default 12, ending with the current one) the actual spend against the plan the month ENDED with (`plan_usd`) AND the first plan saved for it (`first_plan_usd`) — a plan revised late always matches what was spent, so the gap between `vs_plan` and `vs_first_plan` is how far the plan was moved to meet reality. Also store revenue against its target (SAR), store ROAS against target, the reserve planned and used, and how many times the plan was saved. Deviations are (actual − base) ÷ base; only CLOSED months (`state: \"final\"`) are judged — the running month carries `pace_to_date` instead. `summary` aggregates the closed months; `plan_changes` is the newest plan revisions (who, when, note, planned total). `spend_usd` and `plan_usd` include extra costs (influencer deals, partnership ads), broken out in `extra_costs_usd`; `first_plan_usd` is the plan as first saved, before any. SPEND IS USD, REVENUE IS SAR; actuals are RAW (exclusions never apply in Budget).",
      inputSchema: {
        brand: brandField,
        months: z
          .number()
          .int()
          .min(1)
          .max(24)
          .optional()
          .describe("How many months to look back over, ending with the current month. Default 12."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const today = todayIso();
        const months: string[] = [];
        let cursor = monthKey(today);
        for (let i = 0; i < (args.months ?? 12); i++) {
          months.unshift(cursor);
          cursor = prevMonthKey(cursor);
        }
        const from = monthStartIso(months[0]!);
        const to = monthEndIso(months.at(-1)!);
        const [series, plans, costs, rate, coverage, storeHorizon, stats, log] = await Promise.all([
          budgetPacingSeries(from, to),
          budgetPlansForMonths(months),
          extraCostsInRange(from, to),
          getUsdToSarRate(),
          platformHorizons(),
          storeDataHorizon(),
          planRevisionStats(months),
          listPlanRevisionLog(months, 20),
        ]);
        const { rows, summary } = buildMonthReview({
          months,
          series,
          plans,
          costs,
          stats,
          rate,
          coverage,
          storeHorizon,
          today,
        });
        return ok(brand, rangeEcho(from, to), {
          usd_to_sar_rate: rate,
          summary: {
            closed_months_with_plan: summary.closed,
            months_within_15pct_of_plan: summary.onPlan,
            spend_vs_plan: summary.vsPlan,
            spend_vs_first_plan: summary.vsFirst,
            revenue_vs_target: summary.vsRevenue,
          },
          months: rows.map((r) => ({
            month: r.month,
            state: r.state,
            has_plan: r.hasPlan,
            spend_usd: r2(r.actual),
            plan_usd: r2(r.plan),
            first_plan_usd: r2(r.firstPlan),
            extra_costs_usd: { planned: r2(r.costsPlan), spent: r2(r.costsActual) },
            vs_plan: r.vsPlan,
            vs_first_plan: r.vsFirst,
            pace_to_date: r.paceToDate,
            revenue_sar: r2(r.revenue),
            revenue_target_sar: r2(r.revenueTarget),
            revenue_vs_target: r.vsRevenue,
            roas: r2(r.roas),
            roas_target: r2(r.roasTarget),
            reserve_usd: { planned: r2(r.reserve), used: r2(r.reserveUsed) },
            plan_saves: r.revisions,
          })),
          plan_changes: log.map((r) => ({
            month: r.month,
            saved_at: r.createdAt,
            saved_by: r.savedBy,
            note: r.note,
            planned_total_usd: r.readable ? r2(r.plannedTotal + r.reserveSpendUsd) : null,
            mode: r.mode,
          })),
        });
      }),
  );

  // 14 ─ get_store -----------------------------------------------------------
  server.registerTool(
    "get_store",
    {
      description:
        "The Store module for a range (defaults to the last 30 days): store orders and revenue — MONEY IS SAR here, never USD — per day and in total, split by the ad platform the order's UTM source maps to and by sales channel (website / application), plus Attribution (the app's Store → Attribution page): store orders against the conversions each ad platform CLAIMS, as COUNTS ONLY (never revenue). `attribution` answers how far a platform can be believed: `most_it_can_be` = orders with an ad UTM + every order without a UTM, which no honest claim passes (`claimed_above_it` is what does); per platform `utm_orders_per_100_claimed` (higher = more honest) over the SETTLED days only (`score_through`: the last 7 days of ads data are left out, still being counted) and null under 30 claimed, with `change_vs_own_past` and `vs_other_platforms` in points, the same score over website orders alone (the app loses most UTMs), and `estimated_orders` = an ESTIMATE that shares the orders without a UTM in proportion to UTM orders; `without_utm_share` = that share overall, for the app and for the website; `flags` = full Sunday–Saturday weeks whose no-UTM share jumped 5+ points above the four weeks before, or whose app orders fell clearly more than the website's; `not_from_ads` = the sources that are not ad platforms. `reconciliation` holds the same comparison as plain per-day counts. `delta` = claimed − store orders (positive = the platform over-claims); `delta_pct` and `match_rate` use store orders as the base and are null when the store recorded none. Orders whose source maps to no platform are `unattributed`. `salla_feed` says whether orders arrive automatically from Salla (`connected`) and when the last one did; a brand without it relies on manual uploads. `by_payment_method` splits orders by Salla's payment method (cod, mada, tabby_installment, tamara_installment, credit_card…; 'not reported' = an uploaded order or one Salla sent without it). `by_offer` splits orders by the Salla SPECIAL OFFER applied (e.g. buy two, the third free; several on one order are joined with ', '); 'no offer' = none, or an order Salla sent before 2026-11-23 13:42 Riyadh that has not been pulled again — before then offers arrived inside coupons. Coupons are not offers. Every `by_*` split (payment method, offer, Salla `status` slug, `city`, `coupon_code`, `shipping_company`; the top 10–20 values by orders) carries `lost_orders` = its orders cancelled, deleted or returned; `by_shipping_company.avg_days_to_deliver` = order day → Salla's delivered day, over delivered orders only. `outcomes` counts delivered, on-the-way, cancelled (incl. deleted) and returned orders (`refunded_orders`; the app says Returned) — they still count in every total; `outcomes.delivery_rate` = delivered ÷ (delivered + cancelled + returned + on the way): on-the-way orders count against it on purpose, so the newest days read low until they arrive, and orders not shipped yet are in neither half. `totals_sar.revenue_kept` = revenue without cancelled and returned orders. `cod_vs_prepaid` sets cash on delivery beside every order paid online (cards, wallets, instalments): orders, share, average order, the same delivery rate and the SAR lost to cancelled and returned orders, with the cities and ad platforms that bring the lost COD orders. `customers` splits orders into a customer's FIRST order with the brand (`new_orders`) and later ones (`returning_orders`) — a customer is their phone, else their Salla customer id; `history_from` is the brand's first order, before which no history exists — `repeat_customers_in_range` = customers with 2+ orders in the range. `promotions_sar` = what coupons and special offers gave away (excl. VAT) and the sale-price markdown. `gross_profit` covers every product in the range (same rule as top_products; `margin` = gross profit ÷ costed sales before VAT); its `on_orders_kept` counts only orders not cancelled or returned and is the figure on Store → Insights. `top_products` = the 10 best-selling products in the range by quantity (a product is its SKU, which carries the colour), with the orders they appear in, `sales_sar` = their line totals incl. VAT, `cogs_sar` = units × the unit cost the brand entered (Store → Products) in force on each order's date, and `gross_profit_sar` = sales BEFORE VAT (÷1.15) − COGS over the units that have a cost (null when none do; `units_without_cost` counts the rest, which are outside both figures); `sale_discount_sar` = the Salla SALE-PRICE markdown on those units, EXCL. VAT: Σ (regular price − price sold at) × units — separate from coupons and offers; lines Salla sent before 2026-11-23 14:46 Riyadh and not pulled since count 0. Every order counts whatever its status. `costs_waiting` = unit costs (SAR) the brand saved for SKUs that NO order carries yet (uploaded ahead of the product's first sale; Store → Products → Waiting): they are in no COGS figure until the SKU first sells, then apply by themselves and leave the list (`rows` = the first 200 by SKU; it ignores the range). Only Salla-feed orders carry products: `orders_without_products` counts the range's orders (uploads) the list can't see. A brand that has no store orders returns zeros — call get_data_freshness / see `store_data_through` before reading a gap as a real zero.",
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        include_excluded: z
          .boolean()
          .optional()
          .default(false)
          .describe("Count ad records marked excluded-from-aggregates on the CLAIMED side of Attribution. Store orders are never excluded."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = defaultRange(args.from, args.to);
        const [daily, byPlatform, byChannel, overview, recon, storeHorizon, connection, top, kpis, sections, payment, productTotals, keptProfit, utmDays, claimedDays, horizons, sources, waitingCosts] =
          await Promise.all([
            storeInsightsDaily(range.from, range.to),
            storeInsightsBreakdown(PLATFORM_LENS, range.from, range.to),
            storeInsightsBreakdown(CHANNEL_LENS, range.from, range.to),
            reconciliationOverview(range.from, range.to, args.include_excluded),
            reconciliationByPlatform(
              STORE_SOURCE_FIELD_KEY,
              range.from,
              range.to,
              args.include_excluded,
            ),
            storeDataHorizon(),
            storeConnectionStatus(),
            storeTopProducts(range.from, range.to),
            // The Insights page's own scans (2026-11-27), unfiltered: one
            // headline row and the six section lenses in one GROUP BY each.
            storeInsightsKpis(range.from, range.to),
            storeInsightsSections(range.from, range.to),
            storeInsightsPayment(range.from, range.to),
            storeInsightsProducts(range.from, range.to, {}, { limit: 0, costs: true }),
            storeInsightsProfit(range.from, range.to),
            // The Attribution page's own scans, history included (its flags
            // and each score's own past read the days before the range).
            utmDailyByBucket(historyFrom(range), range.to),
            utmClaimedDaily(historyFrom(range), range.to, args.include_excluded),
            platformDataHorizons(),
            utmSourceBreakdown(range.from, range.to),
            // Costs saved for SKUs nobody ordered yet (the cost file, 2026-12-28): not range-bound.
            listWaitingCosts(todayIso()),
          ]);
        const picture = attributionPicture(daysIn(utmDays, range), daysIn(claimedDays, range));
        const websiteScores = new Map(
          platformScores(scopeDays(utmDays, "website"), claimedDays, range, horizons).map((r) => [
            r.platform,
            r.score,
          ]),
        );
        const points = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
        const share4 = (v: number | null) => (v === null ? null : Math.round(v * 10000) / 10000);
        const withoutUtm = (channel?: "website" | "application") => {
          const f = noUtmFigure(utmDays, range, channel);
          return { orders: f.orders, without_utm: f.noUtm, share: share4(f.share) };
        };
        const lensRows = (lens: SectionLens, name: string, blank: string, top = 10) =>
          [...sections.lenses[lens]]
            .sort((a, b) => b.orders - a.orders)
            .slice(0, top)
            .map((b) => ({
              [name]: b.value ?? blank,
              orders: b.orders,
              revenue_sar: r2(b.revenue),
              lost_orders: b.lost,
            }));
        const pay = {
          cod: sumPay(payment.days.filter((d) => d.kind === "cod")),
          prepaid: sumPay(payment.days.filter((d) => d.kind === "prepaid")),
        };
        const paySide = (c: PayCounts) => ({
          orders: c.orders,
          share_of_orders: share4(share(c.orders, pay.cod.orders + pay.prepaid.orders)),
          revenue_sar: r2(c.revenue),
          aov_sar: r2(aov(c.revenue, c.orders)),
          delivery_rate: share4(deliveryRate(c)),
          delivered_orders: c.delivered,
          on_the_way_orders: c.onTheWay,
          lost_orders: c.lost,
          lost_sar: r2(c.lostRevenue),
        });
        const lostCod = (name: string, rows: readonly CodSource[], label: (v: string | null) => string) =>
          rows.map((c) => ({ [name]: label(c.value), cod_orders: c.orders, lost_orders: c.lost, lost_sar: r2(c.lostRevenue) }));
        const gp = grossProfit(productTotals.total);
        const gpKept = grossProfit(keptProfit);
        let orders = 0;
        let revenue = 0;
        for (const d of daily) {
          orders += d.orders;
          revenue += d.revenue;
        }
        const sums = sumPlatformDays(recon.rows, platformEnum);
        const claimedTotal = overview.reduce((a, r) => a + r.platformConv, 0);
        const bucketName = (v: string | null) =>
          v === null || v === UNATTRIBUTED ? "unattributed" : v;
        return ok(
          brand,
          rangeEcho(range.from, range.to),
          storeParts(currentActor().user, {
            store_data_through: storeHorizon,
            salla_feed: connection
              ? {
                  connected: true,
                  last_order_received_at: connection.lastEventAt,
                  last_catch_up_at: connection.lastPullAt,
                  catch_up_failed: connection.lastPullError !== null,
                  orders_today: connection.ordersToday,
                }
              : { connected: false },
            totals_sar: {
              orders,
              revenue: r2(revenue),
              revenue_kept: r2(kpis.keptRevenue),
              aov: orders > 0 ? r2(revenue / orders) : null,
            },
            by_platform: byPlatform.rows.map((b) => ({
              platform: bucketName(b.value),
              orders: b.orders,
              revenue_sar: r2(b.revenue),
            })),
            by_payment_method: lensRows("payment", "payment_method", "not reported", 20),
            by_offer: lensRows("offer", "offer", "no offer", 20),
            by_status: lensRows("status", "status", "not reported", 20),
            by_city: lensRows("city", "city", "not reported"),
            by_coupon: lensRows("coupon", "coupon_code", "no coupon"),
            by_shipping_company: [...sections.lenses.shipping]
              .sort((a, b) => b.orders - a.orders)
              .slice(0, 10)
              .map((b) => ({
                shipping_company: b.value ?? "not reported",
                orders: b.orders,
                lost_orders: b.lost,
                avg_days_to_deliver:
                  avgDeliveryDays(b) === null ? null : Math.round(avgDeliveryDays(b)! * 10) / 10,
              })),
            outcomes: {
              delivery_rate: share4(
                deliveryRate({
                  delivered: kpis.delivered,
                  lost: kpis.cancelled + kpis.refunded,
                  onTheWay: kpis.onTheWay,
                }),
              ),
              delivered_orders: kpis.delivered,
              on_the_way_orders: kpis.onTheWay,
              cancelled_orders: kpis.cancelled,
              refunded_orders: kpis.refunded,
            },
            cod_vs_prepaid: {
              cod: paySide(pay.cod),
              prepaid: paySide(pay.prepaid),
              orders_without_payment_method: payment.unknownOrders,
              lost_cod_by_city: lostCod("city", payment.codCities, (v) => v ?? "not reported"),
              lost_cod_by_platform: lostCod("platform", payment.codPlatforms, bucketName),
            },
            customers: {
              new_orders: kpis.newOrders,
              new_revenue_sar: r2(kpis.newRevenue),
              returning_orders: kpis.returningOrders,
              returning_revenue_sar: r2(kpis.returningRevenue),
              orders_without_customer: kpis.unknownCustomerOrders,
              customers: kpis.customers,
              repeat_customers_in_range: kpis.repeatCustomers,
              history_from: kpis.historyFrom,
            },
            promotions_sar: {
              coupon_orders: kpis.couponOrders,
              coupon_discount: r2(kpis.couponDiscount),
              offer_orders: kpis.offerOrders,
              offer_discount: r2(kpis.offerDiscount),
              sale_price_markdown: r2(productTotals.total.markdown),
            },
            gross_profit: {
              sales_sar: r2(productTotals.total.sales),
              costed_sales_before_vat_sar: r2(productTotals.total.costedSalesExVat),
              cogs_sar: r2(productTotals.total.cogs),
              gross_profit_sar: gp.profit === null ? null : r2(gp.profit),
              margin: gp.margin,
              units_without_cost: productTotals.total.unitsWithoutCost,
              on_orders_kept: {
                gross_profit_sar: gpKept.profit === null ? null : r2(gpKept.profit),
                margin: gpKept.margin,
                units_without_cost: keptProfit.unitsWithoutCost,
              },
            },
            by_channel: byChannel.rows.map((b) => ({
              channel: b.value ?? "unmapped",
              orders: b.orders,
              revenue_sar: r2(b.revenue),
            })),
            daily_sar: daily.map((d) => ({
              date: d.day,
              orders: d.orders,
              revenue: r2(d.revenue),
            })),
            costs_waiting: {
              count: waitingCosts.length,
              rows: waitingCosts.slice(0, 200).map((w) => ({ sku: w.sku, unit_cost_sar: r2(w.unitCost), saved_on: w.since.slice(0, 10) })),
            },
            top_products: {
              rows: top.rows.map((p) => ({
                sku: p.sku,
                name: p.name,
                quantity: p.quantity,
                orders: p.orders,
                sales_sar: r2(p.sales),
                cogs_sar: r2(p.cogs),
                gross_profit_sar: p.grossProfit === null ? null : r2(p.grossProfit),
                units_without_cost: p.unitsWithoutCost,
                sale_discount_sar: r2(p.saleDiscount),
              })),
              orders_without_products: top.ordersWithoutProducts,
            },
            attribution: {
              store_orders: picture.orders,
              claimed: picture.claimed,
              with_ad_utm: picture.adUtm,
              without_utm: picture.noUtm,
              other_source: picture.other,
              unmapped_source: picture.unmapped,
              most_it_can_be: picture.ceiling,
              claimed_above_it: picture.overCeiling,
              by_platform: platformScores(utmDays, claimedDays, range, horizons).map((r) => ({
                platform: r.platform,
                claimed: r.claimed,
                utm_orders: r.utm,
                utm_orders_per_100_claimed: points(r.score),
                utm_orders_per_100_claimed_website_only: points(websiteScores.get(r.platform) ?? null),
                score_through: r.scoreTo,
                change_vs_own_past: points(r.change),
                vs_other_platforms: points(r.vsOthers),
                estimated_orders: r.estimate,
              })),
              without_utm_share: {
                all: withoutUtm(),
                application: withoutUtm("application"),
                website: withoutUtm("website"),
              },
              flags: {
                no_utm_share_jumped: noUtmJumps(utmDays, range).map((j) => ({
                  week_from: j.from,
                  week_to: j.to,
                  share: share4(j.share),
                  four_weeks_before: share4(j.before),
                })),
                app_orders_dropped: appDrops(utmDays, range).map((d) => ({
                  week_from: d.from,
                  week_to: d.to,
                  app_change: share4(d.app),
                  website_change: share4(d.website),
                })),
              },
              not_from_ads: nonAdSources(sources.rows)
                .slice(0, 15)
                .map((r) => ({ source: r.label, orders: r.orders, revenue_sar: r2(r.revenue) })),
            },
            reconciliation: {
              store_orders: sums.storeOrders,
              claimed_conversions: claimedTotal,
              delta: reconDelta(sums.storeOrders, claimedTotal),
              delta_pct: reconDeltaPct(sums.storeOrders, claimedTotal),
              match_rate: reconMatchRate(sums.storeOrders, claimedTotal),
              unattributed_orders: sums.unattributed,
              unmapped_source_values: recon.unmappedValues,
              by_platform: platformEnum.map((p) => {
                const store = sums.store[p] ?? 0;
                const claimed = sums.claimed[p] ?? 0;
                return {
                  platform: p,
                  store_orders: store,
                  claimed_conversions: claimed,
                  delta: reconDelta(store, claimed),
                  delta_pct: reconDeltaPct(store, claimed),
                  match_rate: reconMatchRate(store, claimed),
                };
              }),
              daily: overview.map((r) => ({
                date: r.day,
                store_orders: r.storeOrders,
                claimed_conversions: r.platformConv,
              })),
            },
          }),
          excludedEcho(args.include_excluded),
        );
      }),
  );

  // 15 ─ get_landing_pages ---------------------------------------------------
  server.registerTool(
    "get_landing_pages",
    {
      description: `Ad performance per landing page for a range (defaults to the last 30 days). An ad name ending in " @code" sends traffic to that registered landing page; a row with landing_page null is the PRODUCT's own page (no code). Each row is one (product, landing page), optionally split by platform. Pass \`code\` for ONE landing page in depth instead — what its detail page shows: totals, by platform, by AD SET (\`by_campaign\` — ${TWO_LEVELS} Each row is ONE ad set: \`campaign\` its full stored name, \`ad_set\` its own name, \`parent_campaign\` + \`network\` the CAMPAIGN above it, with the ad set's objective) and by creative. Google is left out of both the list and one page in depth, as in the app, so the two always agree. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        productIds: productIdsField,
        by_platform: z
          .boolean()
          .optional()
          .default(false)
          .describe("Split every landing page's row by platform."),
        code: z
          .string()
          .optional()
          .describe('One landing page\'s code (with or without the "@") — returns that page in depth instead of the list.'),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = defaultRange(args.from, args.to);
        if (args.code !== undefined) {
          const code = args.code.trim().replace(/^@/, "");
          const page = await getLandingPageByCode(code);
          if (!page) throw new McpToolError(`No landing page with code "@${code}".`);
          const scope: KpiFilters = {
            landingPageIds: [page.id],
            // Google left out, as on the app's landing page and list (2026-12).
            platforms: [...PLATFORMS_WITH_CREATIVES],
            from: range.from,
            to: range.to,
            includeExcluded: args.include_excluded,
          };
          const [totals, byPlatform, byCampaign, creativeRows] = await Promise.all([
            kpis(scope),
            platformMix(scope),
            campaignMix(scope),
            landingPageCreatives(page.id, range, args.include_excluded ?? false),
          ]);
          const capped = capRows(creativeRows);
          return ok(
            brand,
            rangeEcho(range.from, range.to),
            {
              landing_page: {
                name: page.name,
                code: page.code,
                url: page.url,
                description: page.description,
                product: page.productName,
              },
              totals: {
                spend: r2(totals.spend),
                impressions: totals.impressions,
                clicks: totals.clicks,
                landing_page_views: totals.landingPageViews,
                conversions: totals.conversions,
                revenue: r2(totals.conversionValue),
                ctr: totals.ctr,
                cpm: r2(totals.cpm),
                cpa: r2(totals.cpa),
                roas: r2(totals.roas),
                cvr: totals.cvr,
              },
              by_platform: byPlatform.map((m) => ({
                platform: m.platform,
                spend: r2(m.spend),
                conversions: m.conversions,
                revenue: r2(m.conversionValue),
                cpa: r2(m.cpa),
                roas: r2(m.roas),
                ctr: m.ctr,
                cvr: m.cvr,
              })),
              // One row per AD SET (the key predates the two levels).
              by_campaign: byCampaign.map((m) => ({
                campaign: m.campaign,
                ad_set: adSetParts(m.campaign, m.platform).ad_set,
                parent_campaign: m.parentCampaign,
                network: m.network,
                objective: m.objective,
                platform: m.platform,
                spend: r2(m.spend),
                conversions: m.conversions,
                revenue: r2(m.conversionValue),
                cpa: r2(m.cpa),
                roas: r2(m.roas),
                ctr: m.ctr,
              })),
              truncated: capped.truncated,
              by_creative: capped.rows.map((c) => ({
                creative: c.name,
                product: c.productName,
                status: c.status,
                spend: r2(c.spend),
                conversions: c.conversions,
                revenue: r2(c.conversionValue),
                cpa: r2(c.cpa),
                roas: r2(c.roas),
                ctr: c.ctr,
                cvr: c.cvr,
              })),
            },
            excludedEcho(args.include_excluded),
          );
        }
        const all = await landingPageRollup(
          {
            from: range.from,
            to: range.to,
            platforms: args.platforms,
            productIds: args.productIds,
            includeExcluded: args.include_excluded,
          },
          { byPlatform: args.by_platform },
        );
        const { rows, truncated } = capRows(all);
        return ok(
          brand,
          rangeEcho(range.from, range.to),
          {
            truncated,
            landing_pages: rows.map((r) => ({
              product: r.productName,
              landing_page: r.landingPageId === null ? null : { name: r.name, code: r.code, url: r.url },
              platform: r.platform,
              creatives: r.creatives,
              spend: r2(r.spend),
              impressions: r.impressions,
              clicks: r.clicks,
              landing_page_views: r.landingPageViews,
              conversions: r.conversions,
              revenue: r2(r.conversionValue),
              ctr: r.ctr,
              cpc: r2(r.cpc),
              cpm: r2(r.cpm),
              cpa: r2(r.cpa),
              roas: r2(r.roas),
              cvr: r.cvr,
            })),
          },
          excludedEcho(args.include_excluded),
        );
      }),
  );

  // 16 ─ get_trends ----------------------------------------------------------
  server.registerTool(
    "get_trends",
    {
      description: `What is working, by CONCEPT — the Breakdown page's three views: performance rolled up by angle and by product (each with the same metrics for the prior equal-length window, for "vs previous") and by creative type (video / image / slides, optionally per platform), for a range (defaults to the last 30 days). A creative carrying several angles counts under each of them, so angle rows do not sum to the brand total; product rows do. Plus \`fatigue\` — the Fatigue page: one row per creative per platform (active and paused on that platform; stopped ones left out), judged from its launch on that platform (the typed launch date, or the platform's own first spend day when it is later or none is typed — launch_estimated) in days 1–7, 8–30 and 31–90, and its last 7 days with data on that platform against its best window. verdict: fatigued (ROAS down 30%+ from the launch week to the latest window — caught_by "windows" — or the last 7 days 30%+ below the best window — "recent" — or both), improving (up 15%+), holding, new (launch week only), low (under $150 in the three windows). Worst first. fatigue ignores the range: every launch is in it, under the platforms and products filters. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        productIds: productIdsField,
        types_by_platform: z
          .boolean()
          .optional()
          .default(false)
          .describe("Split the creative-type rollup by platform."),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = defaultRange(args.from, args.to);
        const f = {
          from: range.from,
          to: range.to,
          platforms: args.platforms,
          productIds: args.productIds,
          includeExcluded: args.include_excluded,
        };
        const [angles, productRows, types, launches, statuses] = await Promise.all([
          angleRollup(f),
          angleRollup(f, "product"),
          typeRollup(f, { byPlatform: args.types_by_platform }),
          launchFatigue({
            platforms: args.platforms?.length ? args.platforms : undefined,
            productIds: args.productIds?.length ? args.productIds : undefined,
            includeExcluded: args.include_excluded,
          }),
          creativeStatusMap(),
        ]);
        // The Fatigue page's rows: each judged on its platform, active and
        // paused there (the page's switch, both ways), worst first.
        const fatigue = launches
          .map((r) => ({ r, status: statuses.get(r.creativeId)?.perPlatform[r.platform] }))
          .filter((x) => x.status === "active" || x.status === "pause")
          .map(({ r, status }) => ({ r, status, a: assessFatigue(r.w1, r.w2, r.w3, r.recent) }))
          .sort(
            (x, y) =>
              FATIGUE_TIER_ORDER[x.a.tier] - FATIGUE_TIER_ORDER[y.a.tier] ||
              (worstDrop(y.a) ?? -Infinity) - (worstDrop(x.a) ?? -Infinity),
          );
        const fatigueCapped = capRows(fatigue);
        const metrics = (m: {
          creatives: number;
          spend: number;
          impressions: number;
          clicks: number;
          conversions: number;
          revenue: number;
          ctr: number | null;
          cvr: number | null;
          cpa: number | null;
          cpm: number | null;
          cpc: number | null;
          roas: number | null;
        }) => ({
          creatives: m.creatives,
          spend: r2(m.spend),
          impressions: m.impressions,
          clicks: m.clicks,
          conversions: m.conversions,
          revenue: r2(m.revenue),
          ctr: m.ctr,
          cvr: m.cvr,
          cpa: r2(m.cpa),
          cpm: r2(m.cpm),
          cpc: r2(m.cpc),
          roas: r2(m.roas),
        });
        const capped = capRows(angles);
        return ok(
          brand,
          rangeEcho(range.from, range.to),
          {
            truncated: capped.truncated,
            by_angle: capped.rows.map((a) => ({
              angle: a.angle,
              ...metrics(a),
              landing_page_views: a.landingPageViews,
              prev: a.prev ? metrics(a.prev) : null,
            })),
            by_product: productRows.map((a) => ({
              product: a.angle,
              ...metrics(a),
              landing_page_views: a.landingPageViews,
              prev: a.prev ? metrics(a.prev) : null,
            })),
            fatigue_truncated: fatigueCapped.truncated,
            fatigue: fatigueCapped.rows.map(({ r, status, a }) => ({
              creative: r.name,
              platform: r.platform,
              status,
              launch_date: r.launchDate,
              launch_estimated: r.derived,
              verdict: a.tier,
              caught_by: a.caughtBy,
              roas_days_1_7: r2(a.w1.roas),
              roas_days_8_30: r2(a.w2.roas),
              roas_days_31_90: r2(a.w3.roas),
              roas_last_7_days: r2(a.recent.roas),
              spend_last_7_days: r2(a.recent.spend),
              best_window_roas: r2(a.bestRoas),
              drop_from_launch_week: a.drop,
              last_7_days_below_best: a.recentDrop,
            })),
            by_type: types.map((t) => ({
              type: t.type,
              platform: t.platform,
              creatives: t.creatives,
              spend: r2(t.spend),
              impressions: t.impressions,
              clicks: t.clicks,
              ctr: t.ctr,
              cpc: r2(t.cpc),
              cpa: r2(t.cpa),
              roas: r2(t.roas),
              cvr: t.cvr,
            })),
          },
          excludedEcho(args.include_excluded),
        );
      }),
  );

  // ── Canvas patterns (2026-11-20) ─────────────────────────────────────────
  // The Canvas insight strip as data: the SAME `canvasGraph` + `canvasInsights`
  // the page draws (statuses = the Canvas default, everything but Terminated),
  // each pattern's entities detailed through `inspectFor` — no new math.
  server.registerTool(
    "get_canvas_patterns",
    {
      description: `The Canvas's campaign↔creative patterns for a range (defaults to the last 30 days), exactly as the Canvas insight strip shows them. A "pairing" is one creative inside one campaign; its Rate is the brand's Rate rule (Good / Decent / Bad by ROAS, N/A under the minimum spend; the override of the platform the pairing ran on applies) over the pairing's range sums, given only once it had a FAIR TEST in the range — the minimum spend on at least ${MIN_SPEND_DAYS} separate days with spend in that ad set (or campaign); N/A otherwise. Patterns (absent when empty): no_live_creatives — campaigns where nothing is spending now; idle_active — active creatives with no spend in the range; losing_everywhere — creatives rated Bad in 2+ campaigns and Good/Decent in none; leans_on_one — campaigns with 2+ creatives where one took ≥70% of the spend; unscaled_winner — creatives in ONE campaign whose pairing is rated Good and still live; launched — creatives and campaigns whose first-ever spend falls inside the range (first_spend_day; judged under the platforms filter and include_excluded); most_shared — the creative feeding the most campaigns. Terminated creatives are left out, as on the Canvas. ${TWO_LEVELS} So at the default \`level: "ad_set"\` every "campaign" above is an AD SET (the Canvas's default); \`level: "campaign"\` reads the same patterns per CAMPAIGN — a campaign's ad sets folded into one pairing per creative (its spend and revenue summed; live when it is still spending on any of its platforms; rated by its platform's rules, or the brand default when it ran on two) — and each campaign item carries \`network\` and \`ad_sets\`. ${CONVENTIONS}`,
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        platforms: platformsField,
        productIds: productIdsField,
        level: z
          .enum(["ad_set", "campaign"])
          .default("ad_set")
          .describe(
            'What a "campaign" in the patterns is: "ad_set" (default, the Canvas\'s default) or "campaign" (each campaign\'s ad sets folded together).',
          ),
        include_excluded: includeExcludedField,
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const range = defaultRange(args.from, args.to);
        const graph = await canvasGraph({
          from: range.from,
          to: range.to,
          platforms: args.platforms && args.platforms.length > 0 ? args.platforms : undefined,
          statuses: CANVAS_DEFAULT_STATUSES,
          productIds: args.productIds && args.productIds.length > 0 ? args.productIds : undefined,
          includeExcluded: args.include_excluded,
          level: args.level === "campaign" ? "campaign" : "adset",
        });
        const detail = (id: string) => inspectFor(id, graph);
        const pairing = (p: InspectorPairing) => ({
          name: p.other.name,
          spend: r2(p.edge.spend),
          roas: r2(p.edge.roas),
          rate: p.edge.rate,
          live: p.edge.live,
          last_spend_day: p.edge.lastSpendDay,
        });
        const items = (key: CanvasInsight["key"], ids: string[]) =>
          ids.flatMap((id) => {
            const d = detail(id);
            if (!d) return [];
            const n = d.node;
            const base = {
              kind: n.kind,
              name: n.name,
              status: n.status,
              spend: r2(n.spend),
              roas: r2(d.roas),
              // A CAMPAIGN (level "campaign") says which network it is on and
              // how many ad sets it has — its name is unique only per network.
              ...(n.kind === "campaign" && n.level === "campaign"
                ? { network: n.network, ad_sets: n.adSets }
                : {}),
            };
            switch (key) {
              case "losing-everywhere":
                return [{ ...base, bad_in: d.pairings.filter((p) => p.edge.rate === "bad").map(pairing) }];
              case "leans-on-one": {
                const top = [...d.pairings].sort((a, b) => b.edge.spend - a.edge.spend)[0];
                return [{
                  ...base,
                  creatives_in_range: n.kind === "campaign" ? n.totalChildren : null,
                  top_creative: top ? pairing(top) : null,
                  top_share: top?.share !== undefined && top.share !== null ? r2(top.share) : null,
                }];
              }
              case "unscaled-winner":
                return [{ ...base, campaign: d.pairings[0] ? pairing(d.pairings[0]) : null }];
              case "launched":
                return [{ ...base, first_spend_day: n.launchedOn }];
              case "most-shared":
                return [{ ...base, campaigns: d.pairings.map(pairing) }];
              case "no-live-creatives":
                return [{ ...base, creatives_in_range: n.kind === "campaign" ? n.totalChildren : null }];
              case "idle-active":
                return [base];
            }
          });
        return ok(
          brand,
          rangeEcho(range.from, range.to),
          {
            // What a "campaign" item below IS — an ad set, or a campaign.
            level: graph.level === "campaign" ? "campaign" : "ad_set",
            // Set when the Canvas's size cap trimmed the graph: patterns are
            // computed over what the Canvas draws, as on the page.
            truncated: graph.truncated
              ? {
                  shown_pairings: graph.truncated.shownEdges,
                  total_pairings: graph.truncated.totalEdges,
                }
              : null,
            patterns: canvasInsights(graph).map((i) => ({
              key: i.key.replaceAll("-", "_"),
              label: i.label,
              items: items(i.key, i.focusIds),
            })),
          },
          excludedEcho(args.include_excluded),
        );
      }),
  );

  // ── Home (2026-12-25) ─────────────────────────────────────────────────────
  server.registerTool(
    "get_home",
    {
      description:
        "Home: how a brand is doing across its modules, and what needs action now. The first tool for \"how is the month going\"; get_budget, get_store and get_actual_cml go deeper. Defaults to this month so far. `spend_usd` = ad spend plus Budget's extra costs, with what each platform spent; `revenue_sar` = the STORE's revenue, never the platforms' claims; `roas` = that revenue over that spend at `usd_to_sar_rate`. Beside each, Budget's own plan: `plan` = the whole range's (this month so far is judged as the whole month), `plan_to_date` and `deviation` (positive = ahead) through the days that are uploaded. `cml` = Pricing · Results' CML % and SAR beside its plan; null while a sold product has no cost or an order lists no products (`incomplete_because`). `yesterday` = the same numbers for yesterday; null = not in yet, never zero. `by_day` = ad spend (no extra costs) and store revenue per day, with how many of the running platforms are uploaded. `orders` = store orders; `net_revenue_sar` = Pricing's (before VAT, after discounts; null without a live setup); `ad_cost_per_order_usd` = spend over store orders, only over days every running platform is uploaded; `store` = Store · Insights' average order, gross profit (null while a sold unit has no cost), and delivered / on the way / lost and new-customer shares; each beside `period_before`, the equal period right before the dates. `ads_running_now` / `ads_getting_tired` = today's, whatever the dates. `needs_attention` = what is wrong NOW, most important first, whatever dates were asked for: no store orders for longer than the store's own normal, ads not uploaded for two days, a product sold with no cost, the month's spend more than 10% off plan, CML below target A, a platform's share of ad spend 10 points off its planned share, creatives getting tired. Parts the member can't open in the app are left out.",
      inputSchema: { brand: brandField, from: fromField, to: toField },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const { user } = currentActor();
        const has = (p: Permission) => can(user, p);
        const see = homeAccess(has);
        const today = todayIso();
        const range = homeRange(args.from, args.to, today);
        const want = factsWanted(has);
        const [money, cml, facts, stats] = await Promise.all([
          see.spend || see.revenue ? homeMoney(brand.id, range, today) : null,
          see.cml ? homeCml(brand.id, range, today, true) : null,
          want ? homeFacts(brand.id, today, want) : null,
          homeStats(brand.id, range, today, see),
        ]);
        const items = facts ? visibleHomeItems(homeItems(facts), has) : [];
        return ok(brand, rangeEcho(range.from, range.to), homePayload({ see, money, cml, items, stats }));
      }),
  );

  // ── Home · All your brands (2026-12-27) ───────────────────────────────────
  server.registerTool(
    "get_brands_overview",
    {
      description:
        "Home's \"All your brands\" part: every brand you can open side by side, and what they add up to. Defaults to this month so far. Per brand: `orders`, `revenue_sar` (the STORE's revenue), `average_order_sar`, `net_revenue_sar` and `cml_pct` (Pricing's: before VAT, after discounts; null without a live Pricing setup, `cml_incomplete` while a sold product has no cost), `spend_usd` (ad spend plus Budget's extra costs), `roas` (store revenue over that spend at the brand's own USD→SAR rate, over the days both are in), and `spend_vs_plan` / `revenue_vs_plan` (positive = ahead; null = no plan). `all_brands` = the totals: counts and money are sums; `average_order_sar`, `roas` and `cml_pct` divide the SUMS of their parts, never an average of the brands' ratios, and a brand missing one side of a ratio is left out of both (`brands_without_cml`). Store money is SAR and ad spend USD: never add the two. Parts you can't open in the app are left out. get_home goes deeper on one brand.",
      inputSchema: { from: fromField, to: toField },
    },
    async (args) => {
      const { user } = currentActor();
      const see = homeAccess((p: Permission) => can(user, p));
      const today = todayIso();
      const range = homeRange(args.from, args.to, today);
      const brands = await allowedAccountsForUser(user);
      const rows = await Promise.all(
        brands.map(async (b) => ({ id: b.id, name: b.name, figures: await homeBrandFigures(b.id, range, today, see) })),
      );
      return { content: [{ type: "text" as const, text: JSON.stringify({ range, ...brandsPayload(rows, see) }) }] };
    },
  );

  // ── Pricing · Results (2026-11-27, user decision; rebuilt 2026-12-25) ────
  // The SAME `pricingResults` the page reads, so the two state one number.
  server.registerTool(
    "get_actual_cml",
    {
      description:
        "Pricing · Results: the REAL clean money left (CML) for a range (defaults to the last 30 days) beside what was PLANNED for it, from the Store's orders, Store → Products and the Ads uploads' spend. MONEY IS SAR BEFORE VAT (ad spend is converted from USD at the brand's one USD→SAR rate, `usd_to_sar_rate`). CML = net revenue − COGS − ad spend − extra costs; the shipping cost and payment fees are NOT in it. `headline` = what the page leads with, each beside its plan and the equal period before: CML % and net revenue first, then COGS, ads and extra costs as shares of net revenue, CML in SAR, and orders. Orders and net revenue cover every day; CML and every share leave out `days_without_ads` (days whose ad spend isn't uploaded, on both sides), so a missing upload never reads as a good day; `whole_range` has the SAR totals over every day. `plan_from` says which setup each stretch of days is held to: by default the one that was LIVE that day; `against: \"now\"` holds every day to the current live setup instead. EXTRA COSTS = Budget → Extra costs whose day has come (influencer deals, partnership ads); no product carries them, so they lower the total CML and never a product's. NET REVENUE = what customers paid after coupons and offers, plus shipping and COD fees, before VAT. Delivered orders count in full; lost orders (cancelled, deleted, refunded) count for nothing but their ads still count; OPEN orders are held to the brand's one `delivery_rate`, per order day and counted in orders: the orders a day already lost count toward it, only the rest is expected to fail, spread evenly over its open orders (each counts at `counts_at`). COGS = units × the cost in force on the order's day. CML and every share are WITHHELD (null, `complete: false`, see `incomplete_because`) while a sold unit has no cost or an order lists no products; never guess them. `ad_spend_shared_by` = how the brand shares ad spend between products: `revenue` (the default: every product carries the same share of its net revenue) or `advertising` (each carries what was spent on its own ads: the links and percentages of Store → Products · Ad costs, else the same name; `ad_spend_sharing` lists them and `ad_spend_not_tied` what no product carries). It never changes the brand's CML. `products` = by most revenue: orders and net revenue beside the plan's, shares of its net revenue, CML, and `sold_as`: how its orders sold (full price, a discount to the nearest 5%, or 2+ units) with the plan's share of each. An order with two products counts once in each. `sold_but_not_planned` = products the plan gives no orders. `sales_mix` = each product's SHARE of what sold beside the share the plan gave it, `by_orders` and `by_net_revenue`: 100% is the product lines added up (shipping fees and orders without products stay out), `plan_share` is null for nothing planned, and `not_in_the_plan` is everything sold outside the plan as one line, held in net revenue against the plan's other products (`plan_share_of_other_products`; that line has no orders). `needs_adjusting_most` = the planned product whose CML is furthest below its plan in SAR over the days with ads (null when none is, or CML is withheld). `plan_bridge` walks the planned CML to the real one over the days with ads (volume, mix, delivery, price, cogs, ads, extra_costs, not_in_plan); the steps add up to the gap. `by_day` = each day, its plan beside it. Needs access to Pricing's pages.",
      inputSchema: {
        brand: brandField,
        from: fromField,
        to: toField,
        against: z
          .enum(PLAN_AGAINST)
          .optional()
          .describe("then (default) = each day against the setup live that day; now = every day against the current live setup."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        // Refuses without the module's permission.
        const { version } = await pricingSetup(brand.id, undefined);
        const range = defaultRange(args.from, args.to);
        const out = await pricingResults(range.from, range.to, args.against ?? "then");
        if (!out) throw new McpToolError("This brand has no live Pricing setup yet. Choose one in Pricing → Lab.");
        return ok(brand, rangeEcho(range.from, range.to), { ...actualCmlPayload(out), usd_to_sar_rate: version.data.settings.usdToSar });
      }),
  );

  // ── Pricing · the Lab and Plan (2026-12-25) ─────────────────────────────
  server.registerTool(
    "get_pricing_setup",
    {
      description:
        "Pricing · Lab and Plan: what the brand sells at and what it leaves. Reads ONE setup: the LIVE one by default (each brand has one: its prices, offers, targets and plan), or a saved scenario by name or id; `setups` lists them all. MONEY IS SAR (ad cost per order also in USD, converted at `usd_to_sar_rate`) and per DELIVERED order; percentages are fractions of net revenue (after VAT and discounts). For each product: list price incl. VAT, unit cost, and its offers with what the customer pays, COGS, marketing (ad spend per placed order ÷ delivery rate), CML (net revenue − COGS − marketing; shipping cost and payment fees are not in it), the platform ROAS and cost per placed order, and the ROAS needed / highest cost per placed order that still reaches target A (minimum) and B (goal); null = out of reach even with no ads. `status` compares the offer with every target that is on. `plan` = the setup's plan over its own `dates` (null = none chosen, 30 days): what it starts from (orders a day, or revenue to reach) and what sets the ad spend (each offer's own ad cost, or the CML target to end at), the revenue target (incl. VAT) and the ad spend target, orders, net revenue, Budget's extra costs on those dates (they come off the CML), CML, the blended ROAS beside the one targets A and B need, and the mix with each offer's orders, units and share of the ad spend. The same revenue and spend are in get_budget only once someone commits the plan there. These are PLANNED figures; get_actual_cml has what really happened. A member's unapplied changes are private and never appear here. Needs access to Pricing's pages.",
      inputSchema: {
        brand: brandField,
        setup: z.string().optional().describe("Setup (scenario) name or id. Omit for the live one."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const { version, all } = await pricingSetup(brand.id, args.setup);
        const plan = planOf(version.data);
        const dates = plan && planDates(plan);
        const extras = dates ? await plannedExtraDays(brand.id, dates.from, dates.to) : [];
        return ok(brand, null, pricingSetupPayload(version, all, extras));
      }),
  );

  // ── Reports (2026-12-30) ─────────────────────────────────────────────────
  server.registerTool(
    "list_reports",
    {
      description:
        "Reports: the brand's reports. A report is a document of blocks (key figures, a statement, a table, a chart, a ranked table, budget pace, CML, text, insights) over one period; figures, a statement, a table and a chart can mix numbers from Ads, Budget, Store and Pricing in one block; it REFILLS on every open unless its dates are fixed. A SAVED VERSION is a frozen copy: its numbers and words never change. Returns each report's id, name, period, block count, saved versions and how many public links are live. Read one with get_report. Needs access to Reports.",
      inputSchema: { brand: brandField },
    },
    async (args) => withBrand(args.brand, async (brand) => ok(brand, null, reportListPayload(await listReports(brand.id)))),
  );

  server.registerTool(
    "get_report",
    {
      description:
        "Reports: ONE report with the numbers each block shows. By default the LIVE report, worked out now; pass `version` (its number) for a saved version, frozen as it was saved. Every block comes with its heading, its settings and its figures, and `before` = the same figure in the dates the report compares with (`compared_with`, null = no comparison; `comparison` names the choice: the period before, the same days last year, the month before, or other dates). A figures block and a statement (`lines`) can hold numbers from DIFFERENT pages: each says `from` (Ads, Budget, Store or Pricing — the page that worked it out; the report computes nothing), its `unit`, its `plan` where its page plans it (Pricing's net revenue, CML and shares), and `no_number_because` or `withheld` when it has no value. A TABLE block comes row by row: `one_row_per` (day, week, month, platform, campaign, ad set, creative, product or landing page; a period row is `FROM..TO`, weeks start on Sunday), `columns` (each with `from`, its page, and its `unit`), then `rows` and `total`, where every cell is keyed by its figure and holds `value`, plus `before` and `plan` where the column shows them; `total` is each number for the whole period from its own page, never the rows added up. A chart may carry a `second_metric`, `one_point_per` (day, week, month), `running_total`, a `plan` per point, or be split (`split_by`, each point's `by_series`). A table ranked `sold` is Pricing's products sold (orders, net revenue and CML in SAR). UNITS: ad figures (spend, revenue, cost per purchase, CPM, CPC) are USD as the platforms report them; budget pace is spend in USD and store revenue in SAR; CML is SAR and a share of net revenue (a fraction). `shown_in` is how the report prints money (USD/SAR at `usd_to_sar_rate`); the values here are NOT converted. Ratios are fractions (CTR 0.012 = 1.2%). Ad blocks follow `counts_excluded_records`; budget pace and CML always count every record. A block from a page closed to you says `withheld`. Text and insight blocks carry their words. Needs access to Reports.",
      inputSchema: {
        brand: brandField,
        report: z.string().describe("Report name or id (list_reports)."),
        version: z.number().int().positive().optional().describe("A saved version's number. Omit for the live report."),
      },
    },
    async (args) =>
      withBrand(args.brand, async (brand) => {
        const all = await listReports(brand.id);
        const needle = args.report.trim().toLowerCase();
        const found = all.find((r) => r.id === args.report || r.name.trim().toLowerCase() === needle);
        if (!found) {
          throw new McpToolError(
            all.length === 0
              ? "This brand has no reports yet."
              : `Unknown report "${args.report}". Reports: ${all.map((r) => r.name).join(", ")}.`,
          );
        }
        const { user } = currentActor();
        const see = (p: Permission) => can(user, p);
        const versions = await listReportVersions(brand.id, found.id);
        if (args.version !== undefined) {
          const summary = versions.find((v) => v.number === args.version);
          const row = summary ? await getReportVersion(brand.id, found.id, summary.id) : null;
          if (!summary || !row) {
            throw new McpToolError(
              versions.length === 0
                ? "This report has no saved version yet."
                : `No version ${args.version}. Saved versions: ${versions.map((v) => v.number).join(", ")}.`,
            );
          }
          const snapshot = withholdFor(row.snapshot, see);
          return ok(
            brand,
            rangeEcho(snapshot.results.range.from, snapshot.results.range.to),
            reportPayload(snapshot, { number: row.number, label: row.label, saved_at: row.createdAt }, versions),
          );
        }
        const report = await getReport(brand.id, found.id);
        if (!report) throw new McpToolError("That report can't be read. Open it in the app.");
        const results = await computeReport(report.data, { brand: brand.id, today: todayIso(), see });
        return ok(
          brand,
          rangeEcho(results.range.from, results.range.to),
          reportPayload({ name: report.name, doc: report.data, results }, null, versions),
        );
      }),
  );
}

/**
 * The Pricing setup a tool reads, by name or id; omitted = the live one.
 * A member's private trial is never read: it is theirs, on their screen.
 */
async function pricingSetup(brandId: string, wanted: string | undefined): Promise<{ version: VersionRow; all: VersionRow[] }> {
  const all = await listVersions(brandId);
  if (all.length === 0) {
    throw new McpToolError("This brand has no Pricing setup yet — open Pricing in the app to create one.");
  }
  if (!wanted) return { version: all.find((v) => v.liveSince) ?? all[0]!, all };
  const needle = wanted.trim().toLowerCase();
  const version = all.find((v) => v.id === wanted || v.name.trim().toLowerCase() === needle);
  if (!version) throw new McpToolError(`Unknown Pricing setup "${wanted}". Setups: ${all.map((v) => v.name).join(", ")}.`);
  return { version, all };
}

/**
 * Campaign/portfolio tools require a bounded range; the default is the app's
 * own "Last 30 days" (`defaultDateRange(30)`: the 30 days ending YESTERDAY in
 * KSA), so the model is handed a window the app actually shows (C-25). One
 * bound given: the other makes the same 30-day window around it.
 */
function defaultRange(from?: string, to?: string): { from: string; to: string } {
  if (from && to) return { from, to };
  if (!from && !to) return defaultDateRange(30);
  if (to) return { from: shiftIso(to, -29), to };
  return { from: from!, to: shiftIso(from!, 29) };
}
