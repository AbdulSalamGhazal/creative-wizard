"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { StoreHeading } from "@/components/store/store-card";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TotalLabel } from "@/components/ui/total-label";
import { useTableColumns } from "@/components/ui/use-table-columns";
import type { RangeBucket } from "@/lib/budget";
import { downloadCsv, matrixToCsv, todayStamp } from "@/lib/csv-export";
import type { DateRangeValue } from "@/lib/date-presets";
import { int, monthDay, signedInt, signedPct } from "@/lib/format";
import { PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/palette";
import { reconDeltaTone, reconPctReadable } from "@/lib/reconciliation";
import {
  SCORE_MIN_CLAIMED,
  platformScores,
  scopeDays,
  scoreSeries,
  sumScores,
  type ClaimedDay,
  type Horizons,
  type OrdersScope,
  type PlatformScoreRow,
} from "@/lib/store-attribution";
import type { UtmBucketDay } from "@/lib/store-utms";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { TrendLines } from "./trend-lines";

const score0 = (v: number | null) => (v === null ? "—" : String(Math.round(v)));

/** Why a platform has no score, in the reader's words. */
function noScoreReason(r: PlatformScoreRow): string {
  if (r.scoreTo === null) return "Every day in the range is still being counted by the platform";
  return `Only ${int(r.scoreClaimed)} claimed — a score needs ${SCORE_MIN_CLAIMED}`;
}

/**
 * Which platform to believe (list 3.6–3.11): what each one claimed beside the
 * orders its UTMs show, as "UTM orders per 100 claimed", for the range and
 * over time. Instagram and Facebook stay apart, with no Meta line.
 */
export function PlatformSection({
  daily,
  claimed,
  range,
  buckets,
  horizons,
}: {
  /** With the history before the range — the score's own past reads it. */
  daily: readonly UtmBucketDay[];
  claimed: readonly ClaimedDay[];
  range: DateRangeValue;
  buckets: readonly RangeBucket[];
  horizons: Horizons;
}) {
  const [scope, setScope] = useState<OrdersScope>("all");
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: "claimed", dir: "desc" });
  const scoped = useMemo(() => scopeDays(daily, scope), [daily, scope]);
  const rows = useMemo(
    () => platformScores(scoped, claimed, range, horizons),
    [scoped, claimed, range, horizons],
  );
  const totals = useMemo(() => sumScores(rows), [rows]);
  const platforms = useMemo(() => rows.map((r) => r.platform), [rows]);
  const points = useMemo(
    () => scoreSeries(scoped, claimed, buckets, platforms, horizons),
    [scoped, claimed, buckets, platforms, horizons],
  );
  const scoreTo = rows.reduce<string | null>(
    (a, r) => (r.scoreTo !== null && (a === null || r.scoreTo > a) ? r.scoreTo : a),
    null,
  );

  const columns = useMemo((): DataColumn<PlatformScoreRow>[] => {
    const num = (v: string, cls?: string, title?: string) => (
      <span className={cn("tabular-nums", cls)} title={title}>
        {v}
      </span>
    );
    const points = (v: number | null, title: string) =>
      num(
        v === null ? "—" : signedInt(Math.round(v)),
        v !== null && Math.round(v) <= -10 ? "text-warn" : undefined,
        title,
      );
    return [
      {
        key: "platform",
        label: "Platform",
        pinned: true,
        sortable: true,
        sortValue: (r) => PLATFORM_LABEL[r.platform],
        defaultSortDir: "asc",
        total: () => <TotalLabel />,
        render: (r) => (
          <span className="inline-flex items-center gap-2">
            <PlatformLogo platform={r.platform} />
            {PLATFORM_LABEL[r.platform]}
          </span>
        ),
      },
      {
        key: "claimed",
        label: "Claimed",
        align: "right",
        sortable: true,
        sortValue: (r) => r.claimed,
        render: (r) => num(int(r.claimed)),
        total: () => num(int(totals.claimed)),
      },
      {
        key: "utm",
        label: "UTM orders",
        align: "right",
        sortable: true,
        sortValue: (r) => r.utm,
        render: (r) => num(int(r.utm)),
        total: () => num(int(totals.utm)),
      },
      {
        key: "score",
        label: "UTM orders per 100 claimed",
        align: "right",
        sortable: true,
        sortValue: (r) => r.score,
        render: (r) => (
          <div className="flex items-center justify-end gap-2">
            {r.score !== null && (
              <span className="relative h-1.5 w-16 shrink-0 rounded-full bg-surface-2" aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 rounded-full"
                  style={{ width: `${Math.min(100, r.score)}%`, background: PLATFORM_COLOR[r.platform] }}
                />
              </span>
            )}
            {num(
              score0(r.score),
              r.score === null ? "w-8 text-ink-2" : "w-8 font-medium text-ink",
              r.score === null
                ? noScoreReason(r)
                : `${int(r.scoreUtm)} UTM orders for ${int(r.scoreClaimed)} claimed, to ${monthDay(r.scoreTo)}`,
            )}
          </div>
        ),
        total: () => num(score0(totals.score)),
      },
      {
        key: "change",
        explain: "store.scoreVs",
        label: "vs its past",
        align: "right",
        sortable: true,
        info: "Points above or below the same platform over the same number of days just before.",
        sortValue: (r) => r.change,
        render: (r) =>
          points(
            r.change,
            r.before === null ? "No score for the days before" : `${score0(r.before)} in the days before`,
          ),
      },
      {
        key: "vsOthers",
        label: "vs the others",
        align: "right",
        sortable: true,
        info: "Points above or below the other platforms taken together.",
        sortValue: (r) => r.vsOthers,
        render: (r) =>
          points(
            r.vsOthers,
            r.others === null ? "The others have no score" : `The others together: ${score0(r.others)}`,
          ),
      },
      {
        key: "delta",
        explain: "store.claimDifference",
        label: "Difference",
        align: "right",
        sortable: true,
        sortValue: (r) => r.delta,
        render: (r) => num(signedInt(r.delta)),
        total: () => num(signedInt(totals.delta)),
      },
      {
        key: "deltaPct",
        label: "Difference %",
        align: "right",
        sortable: true,
        sortValue: (r) => r.deltaPct,
        render: (r) =>
          num(
            signedPct(r.deltaPct),
            !reconPctReadable(r.utm)
              ? "text-ink-2"
              : reconDeltaTone(r.deltaPct) === "warn"
                ? "text-warn"
                : undefined,
            "The difference as a share of UTM orders",
          ),
        total: () => num(signedPct(totals.deltaPct)),
      },
      {
        key: "estimate",
        label: "Estimated orders",
        align: "right",
        sortable: true,
        info: "An estimate: the platform's UTM orders plus its part of the orders without a UTM, shared in proportion to UTM orders. It assumes every platform loses UTMs at the same rate.",
        sortValue: (r) => r.estimate,
        render: (r) => num(r.estimate === null ? "—" : `≈ ${int(r.estimate)}`, "italic text-ink-2"),
        total: () => num(totals.estimate === null ? "—" : `≈ ${int(totals.estimate)}`, "italic"),
      },
    ];
  }, [totals]);
  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.STORE_UTM_ACCURACY,
    hideable: columnKeys,
    defaults: columnKeys,
  });

  const exportCsv = () =>
    downloadCsv(
      `attribution-platforms-${todayStamp()}.csv`,
      matrixToCsv(
        [
          "Platform",
          "Claimed",
          "UTM orders",
          "Difference",
          "Difference %",
          "UTM orders per 100 claimed",
          "Score counts days to",
          "vs its past (points)",
          "vs the others (points)",
          "Estimated orders",
        ],
        rows.map((r) => [
          PLATFORM_LABEL[r.platform],
          r.claimed,
          r.utm,
          r.delta,
          r.deltaPct === null ? "" : (r.deltaPct * 100).toFixed(1),
          r.score === null ? "" : r.score.toFixed(1),
          r.score === null ? "" : (r.scoreTo ?? ""),
          r.change === null ? "" : r.change.toFixed(1),
          r.vsOthers === null ? "" : r.vsOthers.toFixed(1),
          r.estimate ?? "",
        ]),
      ),
    );

  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <DataTable
            heading={
              <StoreHeading
                title="Which platform to believe"
                info={
                  <>
                    Of every 100 orders a platform claims, how many arrived with its UTM. Higher is
                    more honest; it is rarely 100, because some clicks lose their UTM. To keep it
                    fair, the last 7 days are left out (platforms are still adding claims there), a
                    platform with under {SCORE_MIN_CLAIMED} claimed orders gets no score, and each
                    one is read against its own past first, then against the others.
                  </>
                }
              >
                <SegmentedControl<OrdersScope>
                  ariaLabel="Which store orders to count"
                  value={scope}
                  onChange={setScope}
                  options={[
                    { value: "all", label: "All orders" },
                    { value: "website", label: "Website only", title: "The app loses most of its UTMs, so the website shows the cleaner score" },
                  ]}
                />
                <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0}>
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </Button>
              </StoreHeading>
            }
            columns={columns}
            {...cols.tableProps}
            rows={rows}
            rowKey={(r) => r.platform}
            sort={sort.key}
            dir={sort.dir}
            onSort={(key, dir) => setSort({ key, dir })}
            showTotals={rows.length > 1}
            minWidthClass="min-w-[860px]"
            empty={
              <EmptyState
                title="No platform data in this range."
                hint="Upload ads, and map your UTM sources to platforms."
                size="sm"
              />
            }
          />
        {rows.length > 0 && scoreTo !== null && scoreTo < range.to && (
        <p className="px-1 text-xs text-ink-2">Scores count days to {monthDay(scoreTo)}.</p>
          )}
      </div>
      {rows.length > 0 && (
      <TrendLines
            title="UTM orders per 100 claimed"
            summary="UTM orders per 100 claimed orders over time, one line per platform"
            series={platforms.map((p) => ({ key: p, label: PLATFORM_LABEL[p], color: PLATFORM_COLOR[p] }))}
            points={points}
            format={(v) => String(Math.round(v))}
            emptyText={`No platform reaches ${SCORE_MIN_CLAIMED} claimed orders in one step. Group by a longer one.`}
          />
      )}
    </section>
  );
}
