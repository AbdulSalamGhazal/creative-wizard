"use client";

import { useState } from "react";
import { TrendingDown } from "lucide-react";
import { int, pct, intCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { computeDelta } from "@/lib/period";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { InfoTip } from "@/components/ui/info-tip";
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
    <div className={panelClass()}>
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <div className="flex items-center gap-1.5">
          <h3 className="text-sm font-medium text-ink">Volume by stage</h3>
          <InfoTip label="How the funnel is drawn">
            Bars are to scale. Between two stages: the share lost on that step.
            Amber marks the step whose rate fell the most against the previous
            period.
            {compare && " Shaded bar + dashed line = previous period."}
          </InfoTip>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[11px] text-ink-3 tabular-nums">
            {intCompact(totals.impressions)} → {int(totals.conversions)} ·{" "}
            {pct(overall)} overall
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

      <div>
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
            <div key={key}>
              <div className="flex items-baseline justify-between gap-2 mb-1">
                <span className="text-xs text-ink-2">{s.label}</span>
                <span className="flex items-baseline gap-2">
                  {compare && <DeltaBadge delta={computeDelta(count, cmp)} />}
                  <span className="text-xs text-ink tabular-nums">{int(count)}</span>
                </span>
              </div>
              <div className="relative h-7 rounded-sm bg-surface-2/50 overflow-hidden">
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
                    "flex items-center gap-1.5 py-1.5 pl-1 text-[11px] tabular-nums",
                    marked ? "text-warn font-medium" : "text-ink-3",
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
