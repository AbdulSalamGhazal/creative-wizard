"use client";

import { useState } from "react";
import { TrendingDown } from "lucide-react";
import { int, pct, intCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { computeDelta } from "@/lib/period";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { InfoTip } from "@/components/ui/info-tip";
import { Explain } from "@/components/explain/explain";
import { FUNNEL_METRIC_COLOR } from "@/lib/palette";
import {
  biggestFall,
  drawnStages,
  stepName,
  stepRate,
  type FunnelStageKey,
} from "@/lib/funnel-drop";
import type { FunnelTotals } from "@/db/queries/funnel";
import { panelClass } from "@/components/ui/panel";

/**
 * The classic funnel: the stages stacked top to bottom — a middle stage the
 * brand never reports (Add to cart, Add payment) is left out, not drawn as
 * a zero, and its neighbours join into one step — each bar as long
 * as its count — HONEST lengths (2026-12, Ads list 9.10: the old log scale
 * made 50 conversions look like a third of a million impressions). Between
 * two stages, the share LOST on that step. The step whose pass-through rate
 * fell the most against the previous period is marked in the behind colour
 * (9.9, `biggestFall`); nothing fell → nothing is marked.
 *
 * Compare toggle ("vs previous period") draws a faded shadow bar at the
 * comparison's value behind each stage, plus a dashed marker at exactly where
 * it landed and a per-row delta — so the gap between the solid bar and the
 * shadow IS the difference.
 */

// Each stage is colored by the rate LEAVING it, from the shared
// FUNNEL_METRIC_COLOR map — so a stage bar reads the same hue as its rate tile
// on the /funnel page (theme-aware CSS vars, legible on the light themes). The
// terminal Conversions stage has no leaving rate, so it takes the CvR color.
const STAGES: Record<FunnelStageKey, { label: string; color: string }> = {
  impressions: { label: "Impressions", color: FUNNEL_METRIC_COLOR.ctr },
  clicks: { label: "Clicks", color: FUNNEL_METRIC_COLOR.voc },
  landingPageViews: { label: "LP views", color: FUNNEL_METRIC_COLOR.atcRate },
  addToCart: { label: "Add to cart", color: FUNNEL_METRIC_COLOR.apRate },
  addPayment: { label: "Add payment", color: FUNNEL_METRIC_COLOR.purchaseRate },
  conversions: { label: "Conversions", color: FUNNEL_METRIC_COLOR.cvr },
};

export function FunnelStages({
  totals,
  compareTotals,
}: {
  totals: FunnelTotals;
  compareTotals: FunnelTotals;
}) {
  const [compare, setCompare] = useState(false);

  // A stage nobody reports is left out, never drawn as a zero (drawnStages).
  const stages = drawnStages(totals);
  const counts = stages.map((k) => totals[k]);
  const cmpCounts = stages.map((k) => compareTotals[k]);

  // Linear: a bar's length is its count over the biggest count drawn. A
  // non-zero count keeps a sliver so it never reads as nothing.
  const pool = compare ? [...counts, ...cmpCounts] : counts;
  const maxC = Math.max(...pool, 1);
  const widthOf = (c: number) => (c <= 0 ? 0 : Math.max(0.6, (100 * c) / maxC));

  const overall = totals.impressions > 0 ? totals.conversions / totals.impressions : null;
  const fall = biggestFall(totals, compareTotals, stages);

  return (
    <div className={cn(panelClass(), "@container flex flex-col")}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <h3 className="text-base font-bold tracking-tight text-ink">Volume by stage</h3>
          <InfoTip label="How the funnel is drawn">
            Bars are to scale. Between two stages: the share lost on that step.
            Amber marks the step whose rate fell the most against the previous
            period.
            {compare && " Shaded bar + dashed line = previous period."}
          </InfoTip>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-xs text-ink-2 tabular-nums">
            {intCompact(totals.impressions)} → {int(totals.conversions)} ·{" "}
            <Explain
              k="ads.funnelOverall"
              value={pct(overall)}
              steps={[
                { label: "Conversions", value: int(totals.conversions) },
                { label: "Impressions", value: int(totals.impressions) },
              ]}
            >
              {pct(overall)}
            </Explain>{" "}
            overall
          </span>
          <button
            type="button"
            onClick={() => setCompare((v) => !v)}
            aria-pressed={compare}
            className={cn(
              "h-8 px-3 rounded-full border text-xs font-semibold transition-colors shrink-0",
              compare
                ? "border-transparent bg-module-soft-2 text-module-ink"
                : "border-line text-ink-2 hover:text-ink hover:bg-surface-2",
            )}
          >
            vs previous period
          </button>
        </div>
      </div>

      {/* Beside the taller chart the stages spread to fill the card. */}
      <div className="flex flex-1 flex-col justify-between">
        {stages.map((key, i) => {
          const s = STAGES[key];
          const next = stages[i + 1];
          const count = counts[i] ?? 0;
          const cmp = cmpCounts[i] ?? 0;
          const rate = next ? stepRate(totals, key, next) : null;
          const marked = fall?.from === key;
          const curW = widthOf(count);
          const cmpW = widthOf(cmp);
          return (
            // Name · bar · count in one line; in a narrow card the bar drops
            // under the other two.
            <div
              key={key}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @md:grid-cols-[6.5rem_minmax(0,1fr)_auto]"
            >
              <span className="text-[13px] font-semibold text-ink">{s.label}</span>
              <span className="flex min-w-20 items-baseline justify-end gap-2 @md:order-last">
                {compare && <DeltaBadge delta={computeDelta(count, cmp)} />}
                <span className="text-sm font-semibold text-ink tabular-nums">{int(count)}</span>
              </span>
              <div className="relative col-span-2 mt-1 h-7 overflow-hidden rounded-sm bg-surface-2 @md:col-span-1 @md:mt-0">
                {compare && (
                  <div
                    className="absolute inset-y-0 left-0"
                    style={{ width: `${cmpW}%`, background: s.color, opacity: 0.2 }}
                  />
                )}
                <div
                  className="absolute inset-y-0 left-0 rounded-r-sm"
                  style={{ width: `${curW}%`, background: s.color, opacity: 0.9 }}
                />
                {compare && (
                  <div
                    className="absolute inset-y-0 border-l border-dashed"
                    style={{
                      left: `${cmpW}%`,
                      borderColor: "color-mix(in srgb, var(--ink) 55%, transparent)",
                    }}
                  />
                )}
              </div>
              {/* The step to the next stage: the share lost on it. */}
              {next && (
                <div
                  className={cn(
                    "order-last col-span-full flex items-center gap-1.5 py-2 pl-1 text-xs tabular-nums @md:pl-[7.25rem]",
                    marked ? "text-warn font-semibold" : "text-ink-2",
                  )}
                  title={
                    marked && fall
                      ? `${stepName(fall.from, fall.to)} fell ${pct(-fall.change)} against the previous period: ${pct(fall.before)} → ${pct(fall.now)}`
                      : undefined
                  }
                >
                  {marked ? (
                    <TrendingDown className="size-3.5" aria-hidden />
                  ) : (
                    <span aria-hidden>↓</span>
                  )}
                  <span>
                    {rate !== null ? `−${pct(1 - rate)}` : "—"}
                    <span className="sr-only"> lost on this step</span>
                  </span>
                  {marked && fall && (
                    <span className="font-normal">
                      <span className="sr-only">
                        ; the biggest fall against the previous period —{" "}
                        {stepName(fall.from, fall.to)}
                      </span>{" "}
                      was −{pct(1 - fall.before)}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
