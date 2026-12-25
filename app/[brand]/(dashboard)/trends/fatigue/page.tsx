import { Badge } from "@/components/ui/badge";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { ParamSwitch } from "@/components/filters/param-switch";
import { launchFatigue, type LaunchFatigueFilters } from "@/db/queries/performance";
import { creativeStatusMap } from "@/db/queries/creative-status";
import { listProducts } from "@/db/queries/products";
import { listAllAngles } from "@/db/queries/creatives";
import { FilterStrip } from "@/components/filters/filter-strip";
import { FatigueView, type LaunchFatigueViewRow } from "@/components/trends/launch-fatigue";
import {
  assessFatigue,
  FATIGUE_TIER_ORDER,
  worstDrop,
  ZERO_SUMS,
  type FatigueTier,
  type FatigueWindowSums,
} from "@/lib/launch-fatigue";
import {
  dashboardFiltersSchema,
  FATIGUE_SHOW_DEFAULT,
  fatigueShowSchema,
  fatigueVerdictSchema,
  STRIP_FILTER_KEYS,
} from "@/validators/filters";
import { LIFETIME_FLOOR, presetLabel, todayIso } from "@/lib/date-presets";
import { resolveIncludeExcluded, resolveStripFilters } from "@/db/queries/user-prefs";
import { pickFirst } from "@/lib/url";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

const SHOW_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "all", label: "Active + paused" },
] as const;

export const metadata = { title: "Analyzers · Fatigue" };

/**
 * Fatigue (2026-12, list 13; ex-Launches): which ads are getting tired, worst
 * first. One row per creative per platform; each judged from its launch on
 * that platform in three windows, and its last 7 days against its best one.
 */
export default async function FatiguePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/trends/fatigue", "Fatigue");
  if (refused) return refused;

  const params = await searchParams;
  const [products, angles] = await Promise.all([listProducts(), listAllAngles()]);
  // Remembered filters (D20): only the ones this page's queries apply.
  const applies = STRIP_FILTER_KEYS;
  const resolved = await resolveStripFilters(params, {
    keys: applies,
    platforms: PLATFORMS_WITH_CREATIVES,
    productIds: products.map((p) => p.id),
    angles,
  });
  const parsed = dashboardFiltersSchema.parse({
    from: pickFirst(params.from),
    to: pickFirst(params.to),
    productIds: resolved.productIds,
    platforms: resolved.platforms,
    types: resolved.types,
    angles: resolved.angles,
    includeExcluded: pickFirst(params.includeExcluded),
  });
  const show = fatigueShowSchema.parse(pickFirst(params.show));
  const verdict = fatigueVerdictSchema.parse(pickFirst(params.verdict) ?? null);

  // Effective Excluded state: URL param wins, else the user's saved default.
  const includeExcluded = await resolveIncludeExcluded(
    pickFirst(params.includeExcluded),
  );

  // "Launched between" (list 13.18): the date picks rows by their LAUNCH (the
  // cohort), not a performance window — only applied when both ends are real.
  const rawFrom = pickFirst(params.from);
  const rawTo = pickFirst(params.to);
  const cohort =
    rawFrom && rawTo && ISO.test(rawFrom) && ISO.test(rawTo) && rawFrom <= rawTo
      ? { launchedFrom: rawFrom, launchedTo: rawTo }
      : {};

  const filters: LaunchFatigueFilters = {
    ...cohort,
    platforms: parsed.platforms.length > 0 ? parsed.platforms : undefined,
    productIds: parsed.productIds.length > 0 ? parsed.productIds : undefined,
    types: parsed.types.length > 0 ? parsed.types : undefined,
    angles: parsed.angles.length > 0 ? parsed.angles : undefined,
    includeExcluded,
  };

  const [raw, statusMap] = await Promise.all([launchFatigue(filters), creativeStatusMap()]);

  // Only ACTIVE rows by default; the switch adds the paused ones (list 13.19).
  // A row is the creative ON ITS PLATFORM, so it is that platform's status.
  // Stopped (terminated) rows never show — there is nothing left to save.
  const shown = raw.filter((r) => {
    const st = statusMap.get(r.creativeId)?.perPlatform[r.platform];
    return st === "active" || (show === "all" && st === "pause");
  });

  const rows: LaunchFatigueViewRow[] = shown
    .map((r) => ({
      creativeId: r.creativeId,
      platform: r.platform,
      name: r.name,
      productName: r.productName,
      type: r.type,
      launchDate: r.launchDate,
      derived: r.derived,
      daysSinceLaunch: r.daysSinceLaunch,
      href: `/library/${encodeURIComponent(r.name)}`,
      priority: r.priority,
      stages: r.stages,
      assessment: assessFatigue(r.w1, r.w2, r.w3, r.recent),
      outcomes: {
        w1: { conversions: r.w1.conversions, revenue: r.w1.conversionValue },
        w2: { conversions: r.w2.conversions, revenue: r.w2.conversionValue },
        w3: { conversions: r.w3.conversions, revenue: r.w3.conversionValue },
      },
    }))
    .sort((a, b) => {
      const t =
        FATIGUE_TIER_ORDER[a.assessment.tier] -
        FATIGUE_TIER_ORDER[b.assessment.tier];
      if (t !== 0) return t;
      // Within fatigued, the biggest drop first (list 13.12) — the worse of
      // the two tests; otherwise newest launch first.
      if (a.assessment.tier === "fatigued" && b.assessment.tier === "fatigued") {
        return (worstDrop(b.assessment) ?? 0) - (worstDrop(a.assessment) ?? 0);
      }
      return b.launchDate.localeCompare(a.launchDate);
    });

  // Portfolio summary across every row in view: blended window sums →
  // assessment, plus the verdict tally.
  const counts: Record<FatigueTier, number> = {
    fatigued: 0,
    improving: 0,
    holding: 0,
    new: 0,
    low: 0,
  };
  for (const r of rows) counts[r.assessment.tier] += 1;

  const port: Record<"w1" | "w2" | "w3", FatigueWindowSums> = {
    w1: { ...ZERO_SUMS },
    w2: { ...ZERO_SUMS },
    w3: { ...ZERO_SUMS },
  };
  for (const r of shown) {
    for (const k of ["w1", "w2", "w3"] as const) {
      port[k].spend += r[k].spend;
      port[k].conversionValue += r[k].conversionValue;
      port[k].clicks += r[k].clicks;
      port[k].impressions += r[k].impressions;
      port[k].conversions += r[k].conversions;
      port[k].landingPageViews += r[k].landingPageViews;
    }
  }
  const portfolio = assessFatigue(port.w1, port.w2, port.w3);
  const totalSpend = port.w1.spend + port.w2.spend + port.w3.spend;
  const estimatedCount = rows.filter((r) => r.derived).length;

  const cohortLabel = cohort.launchedFrom
    ? presetLabel(cohort.launchedFrom, cohort.launchedTo!)
    : "all launches";

  return (
    <PageShell>
      <PageHeader
        eyebrow="Analyzers"
        title="Fatigue"
        info={
          <>
            Each creative on each platform, judged from its launch there: ROAS
            in days 1&ndash;7, 8&ndash;30 and 31&ndash;90. Fatigued = ROAS fell
            30% or more by the latest window, or the last 7 days are 30% or
            more below its best window. Improving = up 15% or more. Under $150
            gets no verdict.
          </>
        }
        rightSlot={
          <Badge
            variant="outline"
            className="h-auto max-w-full whitespace-normal rounded-md text-left text-ink-2"
          >
            {rows.length} launch{rows.length === 1 ? "" : "es"} · {cohortLabel}
          </Badge>
        }
      />
      <FilterStrip
        includeExcludedDefault={includeExcluded}
        products={products}
        angles={angles}
        defaultFrom={LIFETIME_FLOOR}
        defaultTo={todayIso()}
        rememberDate={false}
        dateName="Launched between"
        platformScope="creative"
        applies={applies}
        resolvedFilters={resolved}
      />

      <FatigueView
        rows={rows}
        initialVerdict={verdict}
        toolbar={
          <ParamSwitch
            param="show"
            label="Show"
            options={SHOW_OPTIONS}
            value={show}
            defaultValue={FATIGUE_SHOW_DEFAULT}
            ariaLabel="Show only active ads, or paused ones too"
          />
        }
        summary={{
          count: rows.length,
          totalSpend,
          estimatedCount,
          counts,
          w1: portfolio.w1,
          w2: portfolio.w2,
          w3: portfolio.w3,
          drop: portfolio.drop,
        }}
      />
    </PageShell>
  );
}
