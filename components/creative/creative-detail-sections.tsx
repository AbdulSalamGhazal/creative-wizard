import { DollarSign, Target, Banknote, Receipt, TrendingUp } from "lucide-react";
import {
  campaignMix,
  creativeDailyMetrics,
  kpisWithDelta,
  platformMix,
} from "@/db/queries/performance";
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
 * Inside the Analytics card: the headline tiles (the Dashboard's five, with
 * period-over-period deltas, total-only), the over-time chart and the
 * campaigns table.
 */
export async function CreativeAnalyticsBody({
  creativeId,
  range,
  includeExcluded,
  isVideo = false,
}: {
  creativeId: string;
  range: Range;
  includeExcluded: boolean;
  /** A video also shows its viewers: hook/hold/complete + the curve (17.7). */
  isVideo?: boolean;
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
  const [kd, byPlatform, byCampaign, dailyRows, video] = await Promise.all([
    kpisWithDelta(scope),
    platformMix(scope),
    campaignMix(scope),
    creativeDailyMetrics(scope, platformEdges),
    isVideo ? creativeVideoFunnel(creativeId, { ...range, includeExcluded }) : Promise.resolve(null),
  ]);

  // Revenue's delta isn't in the delta bundle, so derive it like the Dashboard does.
  const k = kd.current;
  const d = kd.delta;
  const revenueDelta = computeDelta(kd.current.conversionValue, kd.previous.conversionValue);
  // "vs Oct 1 – Oct 7: $10,412" on each delta chip's title (R-050).
  const vs = (previous: string) =>
    deltaVsLabel(range.from, range.to, previous);
  const p = kd.previous;

  return (
    <>
      <div className="grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3">
        <MetricCard label="Spend" value={usd0(k.spend)} icon={DollarSign} delta={d.spend} deltaVs={vs(usd0(p.spend))} hideBreakdown />
        <MetricCard label="Conversions" value={int(k.conversions)} icon={Target} delta={d.conversions} deltaVs={vs(int(p.conversions))} hideBreakdown />
        <MetricCard label="Revenue" value={usd0(k.conversionValue)} icon={Banknote} delta={revenueDelta} deltaVs={vs(usd0(p.conversionValue))} hideBreakdown />
        <MetricCard label="CPA" value={usd(k.cpa)} icon={Receipt} delta={d.cpa} deltaInverted deltaVs={vs(usd(p.cpa))} hideBreakdown />
        <MetricCard label="ROAS" value={roas(k.roas)} icon={TrendingUp} delta={d.roas} deltaVs={vs(roas(p.roas))} hideBreakdown />
      </div>

      <CreativePerfLineChart
        title="Performance over time"
        rows={dailyRows}
        fillFrom={groupBounds.fillFrom}
        fillTo={groupBounds.fillTo}
      />

      {video && <CreativeViewers funnel={video} />}

      <div>
        <h3 className="text-sm font-medium text-ink mb-3">Ad sets</h3>
        <CreativeCampaignsTable campaigns={byCampaign} platforms={byPlatform} />
      </div>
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
      <h3 className="text-sm font-medium text-ink">Viewers</h3>
      {funnel.v2s > 0 ? (
        <div className="grid grid-cols-1 @3xl/main:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] gap-3">
          <div className="grid grid-cols-3 @3xl/main:grid-cols-1 gap-3">
            <MetricCard label="Hook rate" value={pct(funnel.hookRate)} hideBreakdown />
            <MetricCard label="Hold rate" value={pct(funnel.holdRate)} hideBreakdown />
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
              <p className="text-xs text-ink-3 mt-0.5 max-w-xl">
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
