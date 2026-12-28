import { Sparkline } from "@/components/charts/sparkline";
import { MetricCard } from "@/components/overview/metric-card";
import { pct, usd } from "@/lib/format";
import type { ExplainKey } from "@/lib/explain/catalog";
import { FUNNEL_METRIC_COLOR } from "@/lib/palette";
import type { FunnelOverview, FunnelDailyPoint } from "@/db/queries/funnel";

type RateKey =
  | "cpm"
  | "ctr"
  | "voc"
  | "atcRate"
  | "apRate"
  | "purchaseRate"
  | "cvr";

/** Colors match the trend-chart lines + funnel viz so the page reads as one set. */
const RATES: Array<{
  key: RateKey;
  label: string;
  color: string;
  inverted?: boolean;
}> = [
  { key: "cpm", label: "CPM", color: FUNNEL_METRIC_COLOR.cpm, inverted: true },
  { key: "ctr", label: "CTR", color: FUNNEL_METRIC_COLOR.ctr },
  { key: "voc", label: "VOC", color: FUNNEL_METRIC_COLOR.voc },
  { key: "atcRate", label: "ATC", color: FUNNEL_METRIC_COLOR.atcRate },
  { key: "apRate", label: "AP", color: FUNNEL_METRIC_COLOR.apRate },
  { key: "purchaseRate", label: "CvR (AP)", color: FUNNEL_METRIC_COLOR.purchaseRate },
  { key: "cvr", label: "CvR (LP)", color: FUNNEL_METRIC_COLOR.cvr },
];

/**
 * The seven headline funnel rates as colorful stat tiles — CPM, CTR and
 * CvR (LP) large, the four steps between them smaller beside them; same
 * language as the dashboard's "Funnel rates" card: a colored marker + label, a
 * big value with a delta, and a sparkline of the rate's daily trend. CPM is
 * lower-is-better (inverted). CvR (AP) = conversions / add-payment;
 * CvR (LP) = conversions / LP views.
 */
export function FunnelRateTiles({
  overview,
  daily,
}: {
  overview: FunnelOverview;
  daily: FunnelDailyPoint[];
}) {
  const c = overview.current;

  // Low-traffic days produce garbage rates (1 impression → 100% CTR) that blow
  // up the autoscale and flatten every normal day. Clamp the series to its
  // 10th–90th percentile, then lightly smooth it, exactly like the dashboard.
  const series = (key: RateKey): number[] => {
    let vals = daily.map((d) => d[key]).filter((v): v is number => v !== null);
    if (vals.length < 5) return vals;
    const sorted = [...vals].sort((a, b) => a - b);
    const at = (p: number) => sorted[Math.round(p * (sorted.length - 1))]!;
    const lo = at(0.1);
    const hi = at(0.9);
    if (hi > lo) vals = vals.map((v) => Math.min(hi, Math.max(lo, v)));
    return vals.map((_, i) => {
      const s = Math.max(0, i - 1);
      const e = Math.min(vals.length, i + 2);
      const w = vals.slice(s, e);
      return w.reduce((a, b) => a + b, 0) / w.length;
    });
  };

  // Explanation mode: ATC, AP and the two CvRs say what they are a share of.
  // Words only: a platform that does not report a step is dropped from both
  // sides of its rate, so the page's plain totals would not divide to it.
  const explainFor = (key: RateKey): { k: ExplainKey } | undefined =>
    key === "atcRate" || key === "apRate" || key === "cvr" || key === "purchaseRate"
      ? { k: "ads.funnelTiles" }
      : undefined;

  const tile = (r: (typeof RATES)[number], size: "md" | "sm") => (
    <MetricCard
      key={r.key}
      label={r.label}
      value={r.key === "cpm" ? usd(c.cpm) : pct(c[r.key])}
      dot={r.color}
      delta={overview.deltas[r.key]}
      deltaInverted={r.inverted}
      hideBreakdown
      size={size}
      explain={explainFor(r.key)}
    >
      <div className={size === "sm" ? "mt-1.5" : "mt-2.5"}>
        <Sparkline
          values={series(r.key)}
          color={r.color}
          width={200}
          height={size === "sm" ? 24 : 60}
          baseline="data"
          responsive
        />
      </div>
    </MetricCard>
  );

  // CPM, CTR and CvR lead, full size (2026-12, Ads list 9.5: the three the
  // user judges a funnel by); the four middle steps sit beside them, smaller —
  // under them where the page is narrow.
  return (
    <div className="grid grid-cols-1 gap-3 @4xl/main:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="grid grid-cols-1 gap-3 @xl/main:grid-cols-3">
        {RATES.filter((r) => LEAD.has(r.key)).map((r) => tile(r, "md"))}
      </div>
      <div className="grid grid-cols-2 gap-3 @xl/main:grid-cols-4 @4xl/main:grid-cols-2">
        {RATES.filter((r) => !LEAD.has(r.key)).map((r) => tile(r, "sm"))}
      </div>
    </div>
  );
}

/** The three lead rates, in `RATES` order: CPM · CTR · CvR (LP). */
const LEAD: ReadonlySet<RateKey> = new Set<RateKey>(["cpm", "ctr", "cvr"]);

