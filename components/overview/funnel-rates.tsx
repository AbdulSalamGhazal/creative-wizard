import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { Sparkline } from "@/components/charts/sparkline";
import { computeDelta, type Delta } from "@/lib/period";
import { pct, usd, signedPct } from "@/lib/format";
import { FUNNEL_METRIC_COLOR } from "@/lib/palette";
import { DoorLink, MetricCard } from "@/components/overview/metric-card";
import type { DailyRatesRow, Kpis, KpisWithDelta } from "@/db/queries/performance";

type RateKey = "cpm" | "ctr" | "voc" | "cvr";

// One shared source for funnel metric colors (lib/palette) — the old local map
// used the Facebook blue for CPM and disagreed with /funnel on CTR + VOC.
const COLOR = FUNNEL_METRIC_COLOR;

/**
 * The four funnel efficiency rates — CPM, CTR, VOC, CvR — as colorful stat
 * tiles: a colored marker + label, a big value with a delta, and a tiny
 * sparkline of the rate's daily trend. CPM is lower-is-better (inverted).
 *
 * GOOGLE IS EXCLUDED from all four (phase 2, a user decision): it reports no
 * funnel steps, so every funnel surface is all-or-nothing on it. `voc`/`cvr`
 * are google-free through the lib/metrics guard; CPM/CTR come from the
 * funnel-scoped `funnelCpm`/`funnelCtr`, and `dailyFunnelRates` uses the same
 * scope, so the sparklines match the numbers above them. The card says so in a
 * title tooltip rather than a visible line — the dashboard is dense enough.
 */
export function FunnelRates({
  k,
  kd,
  daily,
  href,
}: {
  k: Kpis;
  kd: KpisWithDelta | null;
  daily: DailyRatesRow[];
  /** Funnel, on the same dates; null for someone it is closed to. */
  href: string | null;
}) {
  // Low-traffic days produce garbage rates (1 impression → 100% CTR) that blow
  // up the autoscale and flatten every normal day. Clamp the series to its
  // 10th–90th percentile (kills outliers even if several days are bad), then
  // lightly smooth it so the sparkline shows a clean trend.
  const series = (key: RateKey): number[] => {
    let vals = daily.map((d) => d[key]).filter((v): v is number => v !== null);
    if (vals.length < 5) return vals;
    const sorted = [...vals].sort((a, b) => a - b);
    const at = (p: number) => sorted[Math.round(p * (sorted.length - 1))]!;
    const lo = at(0.1);
    const hi = at(0.9);
    if (hi > lo) vals = vals.map((v) => Math.min(hi, Math.max(lo, v)));
    // 3-point moving average.
    return vals.map((_, i) => {
      const s = Math.max(0, i - 1);
      const e = Math.min(vals.length, i + 2);
      const w = vals.slice(s, e);
      return w.reduce((a, b) => a + b, 0) / w.length;
    });
  };

  const rates: Array<{
    key: RateKey;
    label: string;
    value: string;
    delta?: Delta;
    inverted?: boolean;
  }> = [
    {
      key: "cpm",
      label: "CPM",
      value: usd(k.funnelCpm),
      delta: kd?.delta.funnelCpm,
      inverted: true,
    },
    { key: "ctr", label: "CTR", value: pct(k.funnelCtr), delta: kd?.delta.funnelCtr },
    {
      key: "voc",
      label: "VOC",
      value: pct(k.voc),
      delta: kd ? computeDelta(kd.current.voc, kd.previous.voc) : undefined,
    },
    { key: "cvr", label: "CvR", value: pct(k.cvr), delta: kd?.delta.cvr },
  ];

  return (
    <section className={cn(panelClass(), "flex h-full min-w-0 flex-col gap-3")} aria-labelledby="funnel-rates">
      <header className="flex items-center justify-between gap-3">
        <h2
          id="funnel-rates"
          className="text-base font-bold tracking-tight text-ink"
          title="Google is excluded — it doesn't report funnel steps."
        >
          Funnel rates
        </h2>
        {href && <DoorLink href={href} label="Funnel" />}
      </header>
      <div className="grid flex-1 grid-cols-1 gap-2 @xl/main:grid-cols-2 @4xl/main:grid-cols-1">
        {rates.map((r) => {
          const color = COLOR[r.key];
          return (
            // The house tile's quiet variant (R-010): nested in this card, so
            // borderless, one under another beside the chart.
            <MetricCard
              key={r.key}
              variant="quiet"
              size="sm"
              label={r.label}
              value={r.value}
              dot={color}
              aside={r.delta ? <Trend delta={r.delta} inverted={r.inverted} /> : null}
              hideBreakdown
              explain={{ k: "ads.funnelRates" }}
              trend={<Sparkline values={series(r.key)} color={color} height={34} baseline="data" responsive />}
            />
          );
        })}
      </div>
    </section>
  );
}

function Trend({ delta, inverted }: { delta: Delta; inverted?: boolean }) {
  if (delta.mode !== "pct") {
    return <span className="text-xs text-ink-2">—</span>;
  }
  const p = delta.pct ?? 0;
  const up = p >= 0;
  const good = inverted ? !up : up;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${
        good ? "text-pos" : "text-neg"
      }`}
    >
      <Icon className="h-3.5 w-3.5" />
      {signedPct(p)}
    </span>
  );
}
