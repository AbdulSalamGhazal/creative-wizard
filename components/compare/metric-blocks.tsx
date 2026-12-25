"use client";

import { useCallback } from "react";
import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { Check, ChevronDown, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CompareMetric } from "@/db/queries/performance";
import {
  COMPARE_METRICS,
  COMPARE_METRIC_LABEL,
  MAX_COMPARE_BLOCKS,
} from "@/lib/compare-params";
import { useNavTransition } from "@/lib/nav-progress";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

function useMetricsUrl() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // useNavTransition, not React's: the bar shows while Compare re-queries
  // (W3-6 — its sibling Compare control already did).
  const [, startTransition] = useNavTransition();

  return useCallback(
    (nextMetrics: CompareMetric[]) => {
      const next = new URLSearchParams(searchParams.toString());
      // Default is a single Spend block — keep the URL clean for it.
      if (nextMetrics.length === 1 && nextMetrics[0] === "spend") {
        next.delete("metrics");
      } else if (nextMetrics.length === 0) {
        next.set("metrics", "spend");
      } else {
        next.set("metrics", nextMetrics.join(","));
      }
      const qs = next.toString();
      startTransition(() =>
        router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }),
      );
    },
    [pathname, router, searchParams, startTransition],
  );
}

/**
 * Header controls for one metric block: switch this block's metric (to one
 * not already shown) or remove the block. The last block can't be removed.
 */
export function MetricBlockHeader({
  metric,
  metrics,
}: {
  metric: CompareMetric;
  metrics: CompareMetric[];
}) {
  const writeMetrics = useMetricsUrl();

  const changeTo = (m: CompareMetric) => {
    if (m === metric) return;
    // Replace this position; drop any existing occurrence of the new metric.
    const next = metrics
      .filter((x) => x !== m)
      .map((x) => (x === metric ? m : x));
    writeMetrics(next);
  };

  const remove = () => writeMetrics(metrics.filter((m) => m !== metric));

  const taken = new Set(metrics);

  return (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* The chart's ChartHeader shows the metric label as the title, so the
              trigger is a compact switcher instead of repeating the label. */}
          <button
            type="button"
            aria-label={`Change metric (currently ${COMPARE_METRIC_LABEL[metric]})`}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-line text-[11px] font-medium text-ink-2 hover:text-ink hover:bg-surface-2 transition-colors"
          >
            Change
            <ChevronDown className="w-3 h-3 text-ink-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          {COMPARE_METRICS.map((m) => {
            const isCurrent = m === metric;
            const usedElsewhere = taken.has(m) && !isCurrent;
            return (
              <DropdownMenuItem
                key={m}
                disabled={usedElsewhere}
                onSelect={() => changeTo(m)}
              >
                <span className="flex-1">{COMPARE_METRIC_LABEL[m]}</span>
                {isCurrent && <Check className="w-3.5 h-3.5 text-brand" />}
                {usedElsewhere && (
                  <span className="text-[10px] text-ink-2">shown</span>
                )}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>

      {metrics.length > 1 && (
        <button
          type="button"
          onClick={remove}
          className="ml-auto text-ink-3 hover:text-neg transition-colors"
          aria-label={`Remove ${COMPARE_METRIC_LABEL[metric]} block`}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Which numbers are charted: every metric as a pill, pressed = its chart is
 * drawn. The last one can't be unticked, and past the cap the rest wait.
 */
export function MetricPicks({ metrics }: { metrics: CompareMetric[] }) {
  const writeMetrics = useMetricsUrl();
  const taken = new Set(metrics);
  const full = metrics.length >= MAX_COMPARE_BLOCKS;

  return (
    <section
      aria-label="Charts"
      className={cn(panelClass(), "flex flex-wrap items-center gap-x-4 gap-y-3")}
    >
      <h2 className="flex items-baseline gap-2 text-base font-bold tracking-tight text-ink">
        Charts
        <span className="text-xs font-medium tabular-nums tracking-normal text-ink-2">
          {metrics.length} of {MAX_COMPARE_BLOCKS}
        </span>
      </h2>
      <div className="flex flex-wrap gap-2">
        {COMPARE_METRICS.map((m) => {
          const on = taken.has(m);
          const reason = on
            ? metrics.length === 1
              ? "One chart always stays"
              : undefined
            : full
              ? `Up to ${MAX_COMPARE_BLOCKS} charts — remove one first`
              : undefined;
          const pill = (
            <button
              type="button"
              aria-pressed={on}
              disabled={reason !== undefined}
              onClick={() =>
                writeMetrics(on ? metrics.filter((x) => x !== m) : [...metrics, m])
              }
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors",
                on
                  ? "bg-module-soft-2 text-module-ink"
                  : "bg-surface-2 text-ink-2 hover:text-ink disabled:opacity-50",
              )}
            >
              {on && <Check className="h-3.5 w-3.5" aria-hidden />}
              {COMPARE_METRIC_LABEL[m]}
            </button>
          );
          return (
            <DisabledReason key={m} disabled={reason !== undefined} reason={reason ?? ""}>
              {pill}
            </DisabledReason>
          );
        })}
      </div>
    </section>
  );
}
