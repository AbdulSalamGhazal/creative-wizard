import { PlatformLogo } from "@/components/platform/platform-logo";
import Link from "@/components/nav/link";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Eye,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { pct, roas, usd } from "@/lib/format";
import {
  CHANGE_DROP,
  CHANGE_TIER_TONE,
  CHANGE_WATCH,
  type ChangeAssessment,
  type ChangeMetricDelta,
  type ChangeMetricKey,
  type ChangeTier,
} from "@/lib/change-radar";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";

export interface ChangeRadarRow {
  key: string;
  label: string;
  /** Set when the row IS a platform: its logo goes before the name. */
  platform?: string;
  sub: string | null;
  /** The row's own page; null for a row that has none (a platform). */
  href: string | null;
  /** Current-window spend as a share of the account total (0..1). */
  share: number | null;
  curSpend: number;
  prevSpend: number;
  assessment: ChangeAssessment;
}

const TIER_META: Record<
  ChangeTier,
  { label: string; icon: React.ComponentType<{ className?: string }> | null }
> = {
  drop: { label: "Big drop", icon: AlertTriangle },
  watch: { label: "Watch", icon: Eye },
  gone: { label: "Gone", icon: ArrowDownRight },
  new: { label: "New", icon: Sparkles },
  stable: { label: "Stable", icon: null },
  low: { label: "Low spend", icon: null },
};

const METRIC_LABEL: Record<ChangeMetricKey, string> = {
  spend: "Spend",
  roas: "ROAS",
  cpa: "CPA",
  ctr: "CTR",
  cvr: "CvR",
};

function fmtValue(key: ChangeMetricKey, v: number | null): string {
  if (v === null) return "—";
  switch (key) {
    case "spend":
    case "cpa":
      return usd(v);
    case "roas":
      return roas(v);
    case "ctr":
    case "cvr":
      return pct(v);
  }
}

function fmtChange(change: number): string {
  return `${change >= 0 ? "+" : "−"}${Math.round(Math.abs(change) * 100)}%`;
}

const METRICS: ChangeMetricKey[] = ["spend", "roas", "cpa", "ctr", "cvr"];
/** The wide layout's columns, shared by the header line and every row. */
const COLS = "@4xl/main:grid @4xl/main:grid-cols-[minmax(0,1fr)_repeat(5,6.5rem)] @4xl/main:items-center @4xl/main:gap-x-3";

/**
 * One sorted list — the page IS the warning system. Each row: the verdict, the
 * entity and the metric that drove the change, then every key metric in its own
 * column with its direction-aware delta vs the prior window. On a narrow page
 * the columns fold into a labelled line under the name.
 */
export function ChangeRadar({ rows }: { rows: ChangeRadarRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        size="lg"
        title="No data in this window or the one before it."
        kind="filtered"
      />
    );
  }

  return (
    <div>
      <div aria-hidden className={cn("hidden px-3 pb-2 text-label text-ink-2", COLS)}>
        <span>Item</span>
        {METRICS.map((k) => (
          <span key={k} className="text-right">
            {METRIC_LABEL[k]}
          </span>
        ))}
      </div>
      <ul className="divide-y divide-line">
        {rows.map((r) => {
          const meta = TIER_META[r.assessment.tier];
          const TierIcon = meta.icon;
          const isGone = r.assessment.tier === "gone";
          const warned = r.assessment.tier === "drop" || r.assessment.tier === "watch";
          const worst = r.assessment.worst;
          const byKey = new Map(r.assessment.metrics.map((m) => [m.key, m]));
          return (
            <li
              key={r.key}
              className={cn(
                "space-y-2.5 px-3 py-3 transition-colors hover:bg-surface-2 @4xl/main:space-y-0",
                COLS,
                r.assessment.tier === "low" && "opacity-90",
              )}
            >
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-x-2">
                  <Chip tone={CHANGE_TIER_TONE[r.assessment.tier]}>
                    {TierIcon && <TierIcon />}
                    {meta.label}
                  </Chip>
                  {r.href ? (
                    <Link
                      prefetch="intent"
                      href={r.href}
                      title={r.label}
                      dir="auto"
                      className="min-w-0 truncate text-sm font-semibold text-ink transition-colors hover:text-module-ink"
                    >
                      {r.label}
                    </Link>
                  ) : (
                    <span title={r.label} dir="auto" className="min-w-0 truncate text-sm font-semibold text-ink">
                      {r.platform && <PlatformLogo platform={r.platform} className="mr-1.5" />}
                      {r.label}
                    </span>
                  )}
                  {/* What drove the warning — the single loudest deterioration. */}
                  {warned && worst && worst.change !== null && (
                    <span
                      className={cn(
                        "inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] font-semibold tabular-nums",
                        r.assessment.tier === "drop" ? "text-neg" : "text-warn",
                      )}
                    >
                      {worst.change >= 0 ? (
                        <ArrowUpRight className="h-3 w-3" />
                      ) : (
                        <ArrowDownRight className="h-3 w-3" />
                      )}
                      {METRIC_LABEL[worst.key]} {fmtChange(worst.change)}
                    </span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-ink-2">
                  {/* Spend share — anchors each row's weight at a glance. */}
                  {!isGone && r.share !== null && (
                    <span className="h-1 w-16 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                      <span
                        className="block h-full rounded-full bg-brand/60"
                        style={{ width: `${Math.max(r.share * 100, 1.5)}%` }}
                      />
                    </span>
                  )}
                  <span>
                    {isGone
                      ? `had ${usd(r.prevSpend)} in the prior window · nothing in this one`
                      : r.share !== null
                        ? `${pct(r.share)} of spend`
                        : ""}
                    {r.assessment.tier === "new" && " · no data in the prior window"}
                    {r.sub && ` · ${r.sub}`}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-x-3 gap-y-2 @xl/main:grid-cols-5 @4xl/main:contents">
                {METRICS.map((k) => {
                  const m = byKey.get(k);
                  return m ? (
                    <MetricCell key={k} metric={m} showPrevValue={isGone} isWorst={warned && worst?.key === k} />
                  ) : (
                    <span key={k} />
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function MetricCell({
  metric,
  showPrevValue,
  isWorst,
}: {
  metric: ChangeMetricDelta;
  /** "Gone" rows show the prior window's values (current is all zero). */
  showPrevValue: boolean;
  isWorst: boolean;
}) {
  const d = metric.deterioration;
  const severity =
    d !== null && d >= CHANGE_DROP ? "text-neg" : d !== null && d >= CHANGE_WATCH ? "text-warn" : null;

  // The ARROW shows the value's direction, the COLOR whether that direction is
  // good (CPA falling = green ↓, ROAS falling = red ↓). Spend stays
  // informational (muted); tiny moves stay muted too.
  const change = metric.change;
  let deltaClass = "text-ink-2";
  if (d !== null && Math.abs(d) >= 0.05) deltaClass = d < 0 ? "text-pos" : "text-neg";

  return (
    <div className="min-w-0 tabular-nums @4xl/main:text-right">
      <div className="text-[11px] text-ink-2 @4xl/main:sr-only">{METRIC_LABEL[metric.key]}</div>
      <div
        className={cn(
          "flex items-center gap-1 text-[13px] font-semibold @4xl/main:justify-end",
          severity ?? "text-ink",
          showPrevValue && "font-normal text-ink-2",
        )}
        title={showPrevValue ? "In the prior window" : undefined}
      >
        {isWorst && <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />}
        {fmtValue(metric.key, showPrevValue ? metric.prev : metric.cur)}
      </div>
      {change !== null && !showPrevValue && (
        <div
          className={cn(
            "flex items-center gap-0.5 text-[11px] @4xl/main:justify-end",
            severity ?? deltaClass,
          )}
        >
          {change >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
          {fmtChange(change)}
        </div>
      )}
    </div>
  );
}
