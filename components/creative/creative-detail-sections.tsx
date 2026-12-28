import {
  campaignMix,
  campaignMixPeriods,
  creativeDailyMetrics,
  kpisWithDelta,
  launchFatigue,
  platformMix,
} from "@/db/queries/performance";
import { getFairTests } from "@/db/queries/fair-test";
import { getRatingConfig } from "@/db/queries/rating";
import { rulesForScope } from "@/lib/rating";
import { assessFatigue, combinePlatformFatigue } from "@/lib/launch-fatigue";
import { RateChip } from "@/components/rating/rate-chip";
import { Explain } from "@/components/explain/explain";
import { InfoTip } from "@/components/ui/info-tip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { PLATFORM_LABEL } from "@/lib/palette";
import {
  CreativePlatformCards,
  type CreativePlatformCard,
} from "@/components/creative/creative-platform-cards";
import {
  CreativeFatigue,
  type CreativeFatigueRow,
} from "@/components/creative/creative-fatigue";
import {
  creativeDeletionSummary,
  creativeRecords,
  listCreativeSequence,
  type CreativeListFilters,
} from "@/db/queries/creatives";
import {
  creativePlatformFirstDays,
  earliestOf,
  latestOf,
  platformHorizons,
  resolveEntityBounds,
  resolvePlatformBounds,
} from "@/db/queries/series-bounds";
import { CreativeDetailNav } from "@/components/creative/creative-detail-nav";
import { DeleteCreativeDialog } from "@/components/creative/delete-creative-dialog";
import { CreativePerfLineChart } from "@/components/charts/creative-perf-line";
import { CreativeCampaignsTable } from "@/components/creative/creative-campaigns-table";
import { ParamSwitch } from "@/components/filters/param-switch";
import { PERIOD_BREAKDOWNS, breakdownOptions, type PeriodBreakdown } from "@/lib/row-breakdown";
import { CreativeRecordsTable } from "@/components/creative/creative-records-table";
import { MetricCard } from "@/components/overview/metric-card";
import { int, pct, roas, usd, usd0 } from "@/lib/format";
import { creativeVideoFunnel } from "@/db/queries/trends";
import { CreativeVideoCurve } from "@/components/creative/creative-video-curve";
import { EmptyState } from "@/components/ui/empty-state";
import { computeDelta, deltaVsLabel } from "@/lib/period";
import { DangerZone } from "@/components/ui/callout";

/**
 * Creative detail's STREAMED sections (D11, 2026-10). The page renders the
 * editable header as soon as the creative and its status are in; each of
 * these is an async server component inside its own `<Suspense>`, so the
 * pager, the analytics and the records/activity arrive as their queries
 * finish instead of the whole page waiting on its slowest one. Each has a
 * same-shape skeleton in `creative-detail-skeletons.tsx`.
 */

type Range = { from: string; to: string };

/** A section's heading, above cards that stand on the page. */
const SECTION = "text-base font-bold tracking-tight text-ink";

/** Prev / next over the Library's sequence for the filters in the URL. */
export async function CreativePager({
  name,
  filters,
  navQuery,
  backHref,
}: {
  name: string;
  filters: CreativeListFilters;
  /** The query string every detail link carries (list context + range). */
  navQuery: string;
  backHref: string;
}) {
  const seqNames = await listCreativeSequence(filters);
  const idx = seqNames.indexOf(name);
  const detailHref = (nm: string) =>
    `/library/${encodeURIComponent(nm)}${navQuery ? `?${navQuery}` : ""}`;
  const prevName = idx > 0 ? (seqNames[idx - 1] ?? null) : null;
  const nextName = idx >= 0 && idx < seqNames.length - 1 ? (seqNames[idx + 1] ?? null) : null;
  return (
    <CreativeDetailNav
      position={idx >= 0 ? idx + 1 : null}
      total={seqNames.length}
      prevHref={prevName ? detailHref(prevName) : null}
      nextHref={nextName ? detailHref(nextName) : null}
      backHref={backHref}
    />
  );
}

/**
 * Everything the results read, in ONE batch: the page starts it and hands the
 * promise to `CreativeResults` (the tiles, inside the Results card) and
 * `CreativeAnalyticsBody` (the chart and tables below it).
 */
export async function creativeAnalytics({
  creativeId,
  range,
  includeExcluded,
  isVideo = false,
  split,
}: {
  creativeId: string;
  range: Range;
  includeExcluded: boolean;
  /** A video also shows its viewers: hook/hold/complete + the curve (17.7). */
  isVideo?: boolean;
  /** "Break down by" on the Ad sets table (2026-12, list 18.17): `?by=`
   *  and the open ad set (`?open=`). */
  split?: { by?: PeriodBreakdown; open?: string };
}) {
  // Edge-fill bounds. Per-platform lines trail to each platform's own horizon
  // (a paused channel shows its pause); the grouped total trails to the
  // account data horizon and leads from the creative's first-ever day — both
  // derived from the per-platform reads (W2-4).
  const [pHorizons, pFirstDays] = await Promise.all([
    platformHorizons(),
    creativePlatformFirstDays(creativeId),
  ]);
  const platformEdges = resolvePlatformBounds({
    from: range.from,
    to: range.to,
    firstDays: pFirstDays,
    horizons: pHorizons,
  });
  const groupBounds = resolveEntityBounds({
    from: range.from,
    to: range.to,
    firstEver: earliestOf(pFirstDays),
    horizon: latestOf(pHorizons),
  });

  const scope = { creativeIds: [creativeId], ...range, includeExcluded };
  const [kd, byPlatform, byCampaign, dailyRows, video, fairTests, ratingConfig, fatigueRows] =
    await Promise.all([
      kpisWithDelta(scope),
      platformMix(scope),
      campaignMix(scope),
      creativeDailyMetrics(scope, platformEdges),
      isVideo ? creativeVideoFunnel(creativeId, { ...range, includeExcluded }) : Promise.resolve(null),
      getFairTests(range.from, range.to, includeExcluded),
      getRatingConfig(),
      // Fatigue counts from the launch on each platform, never the dates
      // picked; the Excluded switch applies (2026-12, list 4.16).
      launchFatigue({ creativeIds: [creativeId], includeExcluded }),
    ]);
  // The ONE open ad set's periods — read only while it is listed.
  const openAdSet =
    split?.by && byCampaign.some((c) => c.campaignId === split.open) ? split.open! : null;
  const periods =
    split?.by && openAdSet ? await campaignMixPeriods(scope, openAdSet, split.by) : [];

  // Fatigue per platform (4.16a) and all together (4.16): the platforms'
  // windows added up, so the overall line is the sum of the rows below it.
  const fatigue: CreativeFatigueRow[] = fatigueRows
    .map((r) => ({
      platform: r.platform,
      launchDate: r.launchDate,
      derived: r.derived,
      daysSinceLaunch: r.daysSinceLaunch,
      assessment: assessFatigue(r.w1, r.w2, r.w3, r.recent),
    }))
    .sort((a, b) => {
      const sa = a.assessment.w1.spend + a.assessment.w2.spend + a.assessment.w3.spend;
      const sb = b.assessment.w1.spend + b.assessment.w2.spend + b.assessment.w3.spend;
      return sb - sa;
    });
  const fatigueTotal = combinePlatformFatigue(fatigueRows);
  const fatigueByPlatform = new Map(fatigue.map((f) => [f.platform, f]));

  // Each platform side by side (4.14) with its Rate (4.15): heaviest spend
  // first, a platform that spent nothing in these dates left out.
  const cards: CreativePlatformCard[] = byPlatform
    .filter((p) => p.spend > 0)
    .sort((a, b) => b.spend - a.spend)
    .map((p) => {
      const f = fatigueByPlatform.get(p.platform);
      return {
        platform: p.platform,
        spend: p.spend,
        conversions: p.conversions,
        conversionValue: p.conversionValue,
        cpa: p.cpa,
        roas: p.roas,
        rate: {
          block: fairTests.byPlatform.get(`${creativeId}|${p.platform}`),
          rules: rulesForScope(ratingConfig, p.platform),
        },
        fatigue: f ? { assessment: f.assessment, daysSinceLaunch: f.daysSinceLaunch } : undefined,
      };
    });

  return {
    kd,
    cards,
    groupBounds,
    dailyRows,
    fatigue,
    fatigueTotal,
    video,
    byCampaign,
    byPlatform,
    openAdSet,
    periods,
    split,
    range,
    overall: {
      block: fairTests.total.get(creativeId),
      rules: rulesForScope(ratingConfig, "total"),
    },
  };
}

type Analytics = Promise<Awaited<ReturnType<typeof creativeAnalytics>>>;

/**
 * The Results card's body: the five headline tiles, the Rate (overall and per
 * platform), then the same numbers over time — in the one card (Studio,
 * 2026-12-27), under a hairline.
 */
export async function CreativeResults({ data }: { data: Analytics }) {
  const { kd, cards, overall, range, dailyRows, groupBounds } = await data;
  // Revenue's delta isn't in the delta bundle, so derive it like the Dashboard does.
  const k = kd.current;
  const d = kd.delta;
  const revenueDelta = computeDelta(kd.current.conversionValue, kd.previous.conversionValue);
  // "vs Oct 1 – Oct 7: $10,412" on each delta chip's title (R-050).
  const vs = (previous: string) =>
    deltaVsLabel(range.from, range.to, previous);
  const p = kd.previous;
  const tile = { variant: "quiet", size: "sm", hideBreakdown: true } as const;

  return (
    <>
      <div className="grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3">
        <MetricCard {...tile} label="Spend" value={usd0(k.spend)} delta={d.spend} deltaVs={vs(usd0(p.spend))} />
        <MetricCard {...tile} label="Conversions" value={int(k.conversions)} delta={d.conversions} deltaVs={vs(int(p.conversions))} />
        <MetricCard {...tile} label="Revenue" value={usd0(k.conversionValue)} delta={revenueDelta} deltaVs={vs(usd0(p.conversionValue))} />
        <MetricCard {...tile} label="CPA" value={usd(k.cpa)} delta={d.cpa} deltaInverted deltaVs={vs(usd(p.cpa))} />
        <MetricCard {...tile} label="ROAS" value={roas(k.roas)} delta={d.roas} deltaVs={vs(roas(p.roas))} />
      </div>
      {cards.length > 0 && (
        // The overall Rate, on the Ads Total's scope and the default rules
        // (4.15), then each platform's by its own.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-2">
          <span className="inline-flex items-center gap-2">
            <span className="text-label">Rate</span>
            <Explain
              k="ads.rate"
              steps={
                overall.block
                  ? [
                      { label: "Spend in these dates", value: usd(overall.block.spend) },
                      { label: "Days with spend", value: int(overall.block.spendDays) },
                      { label: "Minimum spend for a fair test", value: usd(overall.rules.minSpend) },
                      { label: "ROAS the platforms report", value: roas(overall.block.roas) },
                    ]
                  : undefined
              }
            >
              <RateChip block={overall.block} rules={overall.rules} />
            </Explain>
          </span>
          {cards.length > 1 &&
            cards.map((c) => (
              <span key={c.platform} className="inline-flex items-center gap-1.5">
                <PlatformLogo platform={c.platform} />
                <span className="sr-only">{PLATFORM_LABEL[c.platform]}</span>
                <RateChip block={c.rate.block} rules={c.rate.rules} />
              </span>
            ))}
        </div>
      )}
      <div className="border-t border-line pt-4">
        <CreativePerfLineChart
          bare
          title="Performance over time"
          rows={dailyRows}
          fillFrom={groupBounds.fillFrom}
          fillTo={groupBounds.fillTo}
        />
      </div>
    </>
  );
}

/** Under the Results card: each platform, viewers, fatigue and where it runs. */
export async function CreativeAnalyticsBody({ data }: { data: Analytics }) {
  const {
    cards,
    fatigue,
    fatigueTotal,
    video,
    byCampaign,
    byPlatform,
    openAdSet,
    periods,
    split,
  } = await data;
  return (
    <>
      {cards.length > 0 && (
        <div className="space-y-3">
          <h3 className={SECTION}>Each platform, side by side</h3>
          <CreativePlatformCards cards={cards} />
        </div>
      )}

      {video && <CreativeViewers funnel={video} />}

      <div className="space-y-3">
        <h3 className={`inline-flex items-center gap-1.5 ${SECTION}`}>
          Fatigue
          <InfoTip label="How fatigue is read">
            ROAS in days 1–7, 8–30 and 31–90 after the launch on each platform,
            and the last 7 days against its best window. The dates picked above
            don&apos;t change it.
          </InfoTip>
        </h3>
        <CreativeFatigue
          rows={fatigue}
          total={
            fatigueTotal
              ? {
                  launchDate: fatigueTotal.launchDate,
                  derived: fatigueTotal.derived,
                  daysSinceLaunch: fatigueTotal.daysSinceLaunch,
                  assessment: fatigueTotal.assessment,
                }
              : null
          }
        />
      </div>

      <CreativeCampaignsTable
        title="Where it runs"
        toolbar={
          <ParamSwitch
            param="by"
            label="Break down by"
            options={breakdownOptions(PERIOD_BREAKDOWNS)}
            value={split?.by ?? "off"}
            defaultValue="off"
            ariaLabel="Break an ad set down by day, week or month"
          />
        }
        campaigns={byCampaign}
        platforms={byPlatform}
        split={split?.by ? { by: split.by, open: openAdSet, periods } : undefined}
      />
    </>
  );
}

/**
 * A video's viewers in the dates shown (17.7, 2026-12 — from the Video page,
 * which went): the hook, hold and complete rates Ads shows for it, and where
 * viewers leave. A video with no views in the dates says so instead of a flat
 * curve at zero.
 */
function CreativeViewers({ funnel }: { funnel: Awaited<ReturnType<typeof creativeVideoFunnel>> }) {
  return (
    <section className="space-y-3">
      <h3 className={SECTION}>Viewers</h3>
      {funnel.v2s > 0 ? (
        <div className="grid grid-cols-1 @3xl/main:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] gap-3">
          <div className="grid grid-cols-3 @3xl/main:grid-cols-1 gap-3">
            <MetricCard label="Hook rate" value={pct(funnel.hookRate)} hideBreakdown explain={{ k: "ads.hookHold" }} />
            <MetricCard label="Hold rate" value={pct(funnel.holdRate)} hideBreakdown explain={{ k: "ads.hookHold" }} />
            <MetricCard label="Complete rate" value={pct(funnel.completeRate)} hideBreakdown />
          </div>
          <CreativeVideoCurve funnel={funnel} />
        </div>
      ) : (
        <EmptyState title="No video views in these dates." hint="Try a wider date range." />
      )}
    </section>
  );
}

/** The records block, the activity feed and (with the permission) the danger zone. */
export async function CreativeRecordsActivity({
  creativeId,
  creativeName,
  range,
  recordsTitle,
  canDelete,
}: {
  creativeId: string;
  creativeName: string;
  range: Range;
  recordsTitle: string;
  canDelete: boolean;
}) {
  // The creative's history moved to the rail's Activity (2026-11-07) — one
  // home, and it now includes what other pages did to it.
  const [records, deletionSummary] = await Promise.all([
    creativeRecords(creativeId, range),
    canDelete ? creativeDeletionSummary(creativeId) : Promise.resolve(null),
  ]);

  return (
    <>
      {/* Records (own block, collapsed by default) */}
      <CreativeRecordsTable rows={records} title={recordsTitle} />

      {/* Danger zone (delete permission only) */}
      {deletionSummary && (
        <DangerZone>
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-sm font-medium text-ink">Delete this creative</h2>
              <p className="text-xs text-ink-2 mt-0.5 max-w-xl">
                Permanently removes the creative, its angles, and all{" "}
                {int(deletionSummary.records)} of its performance
                records. This can&apos;t be undone and affects no other creative.
              </p>
            </div>
            <DeleteCreativeDialog
              creativeId={creativeId}
              creativeName={creativeName}
              summary={deletionSummary}
            />
          </div>
        </DangerZone>
      )}
    </>
  );
}
