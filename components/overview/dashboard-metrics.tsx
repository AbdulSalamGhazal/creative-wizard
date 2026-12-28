import { ExplainSign } from "@/components/explain/explain";
import { Banknote, DollarSign, Receipt, Target, TrendingUp } from "lucide-react";
import {
  metricBreakdown,
  type BreakdownDimension,
  type KpiFilters,
  type Kpis,
  type KpisWithDelta,
  type MetricBreakdownRow,
} from "@/db/queries/performance";
import { MetricCard, type BreakdownBar } from "@/components/overview/metric-card";
import { MetricTileButton } from "@/components/overview/metric-tile-button";
import { isoDaysBetween } from "@/lib/budget";
import { computeDelta, deltaVsLabel } from "@/lib/period";
import {
  ALL_PLATFORMS,
  PLATFORM_COLOR,
  PLATFORM_LABEL,
  PLATFORM_SHORT,
  swatchColor,
} from "@/lib/palette";
import { int, intCompact, roas, usd, usd0, usdCompact } from "@/lib/format";

const CAMPAIGN_LIMIT = 8;

type Pick = (r: MetricBreakdownRow) => number | null;

/**
 * The headline Dashboard metrics — Spend, Conversions, Revenue, CPA, ROAS, and
 * Running ads — each with a per-dimension breakdown below it. By platform it is
 * small upright bars with no names or figures (Studio, 2026-12-27), in the
 * platforms' own order so a column means the same platform on every tile; a
 * pinned platform's campaigns or ad sets keep the named rows, because two
 * letters can't name a campaign. Composition
 * metrics (Spend/Conversions/Revenue) render share bars; ratio/count metrics
 * (CPA/ROAS/Running) render value-comparison bars (scaled to the max). The
 * dimension is platform normally, or campaign when pinned to a single platform.
 *
 * "Running ads" is the count of creatives whose live status is Active (from the
 * dynamic status model) — a current-state figure, so it reflects the platform
 * filter but not the date window.
 */
export async function DashboardMetrics({
  filters,
  dimension,
  kpis: kpisPromise,
}: {
  filters: KpiFilters;
  dimension: BreakdownDimension;
  /** The page's ONE KPI fetch (`dashboardKpis`), shared with the funnel card. */
  kpis: Promise<{ k: Kpis; kd: KpisWithDelta | null }>;
}) {
  const [{ k, kd }, full] = await Promise.all([
    kpisPromise,
    metricBreakdown(filters, dimension),
  ]);
  const d = kd?.delta;
  const revenueDelta = kd
    ? computeDelta(kd.current.conversionValue, kd.previous.conversionValue)
    : undefined;
  // No spend ⇒ the range has no data at all — every card is empty, so suppress
  // the delta chips (a red "Gone" beside a "—" value reads as an error).
  const empty = k.spend == null;
  // "vs Oct 1 – Oct 7: $10,412" on each delta chip's title (R-050).
  const vs = (previous: string) =>
    kd && filters.from && filters.to ? deltaVsLabel(filters.from, filters.to, previous) : undefined;

  const days = filters.from && filters.to ? isoDaysBetween(filters.from, filters.to).length : 0;
  const below = `vs previous ${days === 1 ? "day" : `${days} days`}`;

  // A pinned platform's breakout — by campaign (the default) or by ad set.
  const isCampaign = dimension !== "platform";
  const platformOrder = (key: string) => (ALL_PLATFORMS as readonly string[]).indexOf(key);
  const shown = isCampaign
    ? full.slice(0, CAMPAIGN_LIMIT)
    : [...full].sort((a, b) => platformOrder(a.key) - platformOrder(b.key));
  const moreCount = full.length - shown.length;

  const labelFor = (key: string) =>
    isCampaign ? key : PLATFORM_LABEL[key as keyof typeof PLATFORM_LABEL] ?? key;
  const shortFor = (key: string) =>
    isCampaign ? undefined : PLATFORM_SHORT[key as keyof typeof PLATFORM_SHORT];
  const colorFor = (key: string) =>
    isCampaign
      ? swatchColor(key)
      : PLATFORM_COLOR[key as keyof typeof PLATFORM_COLOR] ?? "var(--ink-3)";

  // Magnitude: bar = this group's value relative to the LARGEST in the set (so
  // the biggest bar is full-width and the rest scale against it — same as the
  // ratio bars). The figure still shows the absolute value. Zero-rows dropped.
  const shareBars = (pick: Pick, fmt: (v: number | null) => string): BreakdownBar[] => {
    const rows = shown.filter((r) => (pick(r) ?? 0) > 0);
    const max = rows.reduce((m, r) => Math.max(m, pick(r) ?? 0), 0);
    return rows.map((r) => ({
      key: r.key,
      label: labelFor(r.key),
      short: shortFor(r.key),
      color: colorFor(r.key),
      fraction: max > 0 ? (pick(r) ?? 0) / max : 0,
      display: fmt(pick(r)),
    }));
  };

  // Ratio: bar = this group's value relative to the largest in the set. Groups
  // with no value are dropped.
  const valueBars = (pick: Pick, fmt: (v: number) => string): BreakdownBar[] => {
    const rows = shown.filter((r) => (pick(r) ?? 0) > 0);
    const vals = rows.map((r) => pick(r)).filter((v): v is number => v !== null);
    const max = vals.length ? Math.max(...vals) : 0;
    return rows.map((r) => {
      const v = pick(r)!;
      return {
        key: r.key,
        label: labelFor(r.key),
        short: shortFor(r.key),
        color: colorFor(r.key),
        fraction: max > 0 ? v / max : 0,
        display: fmt(v),
      };
    });
  };

  // A breakdown is a comparison: with ONE platform (or campaign) contributing
  // it only repeats the headline in a rounder format, so it shows from two
  // (R-120). None at all still says "No data in this range."
  const breakdown = (bars: BreakdownBar[]) => ({
    bars,
    barLayout: isCampaign ? ("rows" as const) : ("columns" as const),
    hideBreakdown: bars.length === 1,
  });

  return (
    <div className="space-y-3">
      {/* The tiles are the chart's metric selector (R-070): pressing one
          plots it in the chart below. */}
      <div className="grid grid-cols-2 @xl/main:grid-cols-3 @4xl/main:grid-cols-5 gap-3">
        <MetricTileButton metric="spend" label="Spend">
          <MetricCard
            label="Spend"
            explain={{ k: "ads.spend" }}
            value={usd0(k.spend)}
            icon={DollarSign}
            delta={d?.spend}
            deltaVs={kd ? vs(usd0(kd.previous.spend)) : undefined}
            deltaBelow={
              <>
                {below} <ExplainSign k="ads.vsPrevious" className="align-middle" />
              </>
            }
            {...breakdown(shareBars((r) => r.spend, usdCompact))}
            empty={empty}
          />
        </MetricTileButton>
        <MetricTileButton metric="conversions" label="Conversions">
          <MetricCard
            label="Conversions"
            explain={{ k: "ads.platformClaims" }}
            value={int(k.conversions)}
            icon={Target}
            delta={d?.conversions}
            deltaVs={kd ? vs(int(kd.previous.conversions)) : undefined}
            deltaBelow={below}
            {...breakdown(shareBars((r) => r.conversions, intCompact))}
            empty={empty}
          />
        </MetricTileButton>
        <MetricTileButton metric="revenue" label="Revenue">
          <MetricCard
            label="Revenue"
            explain={{ k: "ads.platformClaims" }}
            value={usd0(k.conversionValue)}
            icon={Banknote}
            delta={revenueDelta}
            deltaVs={kd ? vs(usd0(kd.previous.conversionValue)) : undefined}
            deltaBelow={below}
            {...breakdown(shareBars((r) => r.conversionValue, usdCompact))}
            empty={empty}
          />
        </MetricTileButton>
        <MetricTileButton metric="cpa" label="CPA">
          <MetricCard
            label="CPA"
            explain={{ k: "ads.platformClaims" }}
            value={usd(k.cpa)}
            icon={Receipt}
            delta={d?.cpa}
            deltaInverted
            deltaVs={kd ? vs(usd(kd.previous.cpa)) : undefined}
            deltaBelow={below}
            {...breakdown(valueBars((r) => r.cpa, usd))}
            empty={empty}
          />
        </MetricTileButton>
        <MetricTileButton metric="roas" label="ROAS">
          <MetricCard
            label="ROAS"
            explain={{ k: "ads.platformClaims" }}
            value={roas(k.roas)}
            icon={TrendingUp}
            delta={d?.roas}
            deltaVs={kd ? vs(roas(kd.previous.roas)) : undefined}
            deltaBelow={below}
            {...breakdown(valueBars((r) => r.roas, (v) => roas(v)))}
            empty={empty}
          />
        </MetricTileButton>
      </div>
      {isCampaign && moreCount > 0 && (
        <p className="text-[11px] text-ink-2">
          Showing the top {CAMPAIGN_LIMIT}{" "}
          {dimension === "parent_campaign" ? "campaigns" : "ad sets"} by spend · {moreCount} more
          not shown.
        </p>
      )}
    </div>
  );
}
