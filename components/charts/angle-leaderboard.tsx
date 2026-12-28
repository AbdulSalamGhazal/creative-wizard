"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useMemo, useState, type ReactNode } from "react";
import Link from "@/components/nav/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { MetricPicker } from "@/components/charts/metric-picker";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Chip } from "@/components/ui/chip";
import { ExplainSign } from "@/components/explain/explain";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { PLATFORM_LABEL, swatchColor, type PlatformKey } from "@/lib/palette";
import { int, pct, roas, usd } from "@/lib/format";
import { mixVerdicts, type MixVerdict } from "@/lib/mix-balance";

/** The metrics a leaderboard can rank by. The Dashboard ranks by spend only. */
export type AngleLeaderboardMetric =
  | "spend"
  | "conversions"
  | "revenue"
  | "roas"
  | "cpa"
  | "cpm"
  | "ctr"
  | "cvr"
  | "hookRate";

/** A row the leaderboard can rank: an angle, its spend, and any other metric
 *  the caller carries (`AngleMixRow` has spend only; `AngleRollupRow` all). */
export type AngleLeaderboardRow = { angle: string; spend: number } & Partial<
  Record<Exclude<AngleLeaderboardMetric, "spend">, number | null>
>;

const METRICS: Array<{
  key: AngleLeaderboardMetric;
  label: string;
  fmt: (v: number) => string;
  /** Lower is better (CPA, CPM) — ranks ascending. */
  lower?: boolean;
}> = [
  { key: "spend", label: METRIC_LABEL.spend, fmt: usd },
  { key: "conversions", label: METRIC_LABEL.conversions, fmt: int },
  { key: "revenue", label: METRIC_LABEL.revenue, fmt: usd },
  { key: "roas", label: METRIC_LABEL.roas, fmt: (v) => roas(v) },
  { key: "cpa", label: METRIC_LABEL.cpa, fmt: usd, lower: true },
  { key: "cpm", label: METRIC_LABEL.cpm, fmt: usd, lower: true },
  { key: "ctr", label: METRIC_LABEL.ctr, fmt: (v) => pct(v) },
  { key: "cvr", label: METRIC_LABEL.cvr, fmt: (v) => pct(v) },
  { key: "hookRate", label: METRIC_LABEL.hookRate, fmt: (v) => pct(v) },
];

/**
 * THE angle leaderboard (D28, 2026-10) — ranked horizontal bars. A donut is
 * wrong for angles: a creative can carry several, so slices overlap and never
 * sum to a whole; ranked bars compare magnitudes honestly. There were two
 * components of this name (the Dashboard's top-8 by spend, and Trends'
 * top-10 with a metric picker and Library links); now one, with three props:
 * `limit`, `picker` (rank by any metric; direction-aware) and `linked` (each
 * angle opens the filtered Library). Bars wear the angle's own swatch colour.
 */
export function AngleLeaderboard({
  rows: allRows,
  title = "Angle mix",
  limit = 8,
  picker = false,
  linked = false,
  platformRows,
  balance = false,
  noun = "angle",
  links,
}: {
  rows: AngleLeaderboardRow[];
  title?: ReactNode;
  limit?: number;
  picker?: boolean;
  linked?: boolean;
  /** The same rows per platform (Breakdown, 2026-12, list 12.13): a platform
   *  switch — All, then each platform with spend — picks which set ranks. */
  platformRows?: Array<AngleLeaderboardRow & { platform: PlatformKey }>;
  /** Show each row's share of spend and ROAS, and say which rows we have
   *  too much or too little of (list 12.10–12.12). */
  balance?: boolean;
  noun?: "angle" | "product";
  /** Row label → its Library address (products); angles build their own. */
  links?: Record<string, string>;
}) {
  const [metricKey, setMetricKey] = useState<AngleLeaderboardMetric>("spend");
  const metric = METRICS.find((m) => m.key === metricKey)!;
  const [platform, setPlatform] = useState<PlatformKey | "all">("all");

  const platformOptions = useMemo(() => {
    if (!platformRows) return [];
    const spent = new Set(platformRows.filter((r) => r.spend > 0).map((r) => r.platform));
    return (Object.keys(PLATFORM_LABEL) as PlatformKey[]).filter((p) => spent.has(p));
  }, [platformRows]);
  const rows = useMemo(
    () =>
      platform === "all" || !platformRows
        ? allRows
        : platformRows.filter((r) => r.platform === platform),
    [allRows, platformRows, platform],
  );
  const verdicts = useMemo(
    () => (balance ? mixVerdicts(rows) : new Map<string, MixVerdict>()),
    [balance, rows],
  );
  const share = useMemo(() => {
    const total = rows.reduce((t, r) => t + r.spend, 0);
    return (r: { spend: number }) => (total > 0 ? r.spend / total : null);
  }, [rows]);
  const hrefFor = (label: string) =>
    links?.[label] ?? `/library?angles=${encodeURIComponent(label)}`;
  const tagged = (v: MixVerdict) =>
    [...verdicts.entries()].filter(([, x]) => x === v).map(([k]) => k);

  const ranked = useMemo(() => {
    // A zero spend has nothing to rank, and a cost of 0 is no data, not a win.
    const keep = (v: number) => (metricKey === "spend" || metric.lower ? v > 0 : v >= 0);
    const top = rows
      .map((r) => ({
        angle: r.angle,
        spend: r.spend,
        roas: r.roas ?? null,
        value: (r[metricKey] ?? null) as number | null,
      }))
      .filter(
        (r): r is { angle: string; spend: number; roas: number | null; value: number } =>
          r.value !== null && keep(r.value),
      )
      .sort((a, b) => (metric.lower ? a.value - b.value : b.value - a.value))
      .slice(0, limit);
    const max = top.reduce((m, r) => Math.max(m, Math.abs(r.value)), 0);
    return { top, max };
  }, [rows, metricKey, metric.lower, limit]);

  return (
    <Card className="flex h-full flex-col">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle>
          {picker ? (
            <>
              Top {noun}s by {metric.label}
              {metric.lower && <span className="font-normal text-ink-2"> · lower is better</span>}
            </>
          ) : (
            title
          )}
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          {platformRows && platformOptions.length > 1 && (
            <SegmentedControl
              ariaLabel={`Rank the ${noun}s on all platforms or on one`}
              options={[
                { value: "all", label: "All" },
                ...platformOptions.map((p) => ({
                  value: p,
                  label: PLATFORM_LABEL[p],
                  icon: <PlatformLogo platform={p} />,
                })),
              ]}
              value={platform}
              onChange={(v) => setPlatform(v as PlatformKey | "all")}
            />
          )}
          {picker && (
            <MetricPicker
              options={METRICS.map((m) => ({ value: m.key, label: m.label }))}
              value={metricKey}
              onChange={setMetricKey}
            />
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {/* Too little / too much (list 12.10–12.12) — named in full here,
            because an angle we have too little of rarely makes a top 10 by
            spend. */}
        {balance && (tagged("little").length > 0 || tagged("much").length > 0) && (
          <div className="space-y-1 text-xs leading-relaxed">
            {tagged("little").length > 0 && (
              <p className="text-ink-2">
                <span className="text-pos">Too little</span>
                <ExplainSign k="ads.mixBalance" className="ml-1 align-middle" /> · {tagged("little").join(", ")}
              </p>
            )}
            {tagged("much").length > 0 && (
              <p className="text-ink-2">
                <span className="text-warn">Too much</span>
                {tagged("little").length === 0 && (
                  <ExplainSign k="ads.mixBalance" className="ml-1 align-middle" />
                )}{" "}
                · {tagged("much").join(", ")}
              </p>
            )}
          </div>
        )}
        {ranked.top.length === 0 ? (
          <EmptyState
            className="flex flex-1 flex-col items-center justify-center py-8"
            title={
              metricKey === "spend"
                ? `No spend on any ${noun} in this window.`
                : `No ${noun}s with ${metric.label} in this window.`
            }
            kind="filtered"
            buttons={false}
          />
        ) : (
          <ol className="flex flex-1 flex-col justify-around gap-2.5">
            {ranked.top.map((r, i) => {
              const width = ranked.max > 0 ? Math.max((Math.abs(r.value) / ranked.max) * 100, 2) : 0;
              const name = (
                <span className="truncate" title={r.angle}>
                  {r.angle}
                </span>
              );
              return (
                <li key={r.angle} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 text-ink-2">
                      <span className="w-4 shrink-0 text-right tabular-nums text-ink-3">{i + 1}</span>
                      {linked ? (
                        <Link
                          prefetch="intent"
                          href={hrefFor(r.angle)}
                          className="flex min-w-0 text-ink transition-colors hover:text-brand"
                        >
                          {name}
                        </Link>
                      ) : (
                        name
                      )}
                      {verdicts.get(r.angle) === "little" && (
                        <Chip size="sm" tone="pos">
                          Too little
                        </Chip>
                      )}
                      {verdicts.get(r.angle) === "much" && (
                        <Chip size="sm" tone="warn">
                          Too much
                        </Chip>
                      )}
                    </span>
                    <span className="tabular-nums shrink-0 font-semibold text-ink">{metric.fmt(r.value)}</span>
                  </div>
                  {balance && (
                    <div className="ml-6 flex gap-3 text-xs tabular-nums text-ink-2">
                      <span>
                        {pct(share(r))} of spend
                        {i === 0 && <ExplainSign k="ads.shareOfSpend" className="ml-1 align-middle" />}
                      </span>
                      <span>ROAS {roas(r.roas)}</span>
                    </div>
                  )}
                  <div className="ml-6 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${width}%`, background: swatchColor(r.angle) }}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
