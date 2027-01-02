"use client";

import { useMemo } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TotalLabel } from "@/components/ui/total-label";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { useTableSort } from "@/components/ui/use-table-sort";
import { ListHeading } from "@/components/creative/list-heading";
import { ChangeText } from "@/components/funnel/change-text";
import { useFunnelDates } from "@/components/funnel/use-funnel-dates";
import { addDays } from "@/lib/period";
import { int, monthDay, ratePct, roas, usd, usd0, weekday } from "@/lib/format";
import { cn } from "@/lib/utils";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { TABLE_KEYS } from "@/lib/table-columns";
import {
  FUNNEL_RATE_LABEL,
  drawnStages,
  stepRateKey,
  type FunnelRateKey,
  type FunnelStageKey,
} from "@/lib/funnel-drop";
import {
  daysOf,
  inRange,
  stretch,
  sumDays,
  type FunnelDayRow,
  type FunnelRange,
  type FunnelSum,
} from "@/lib/funnel-days";

interface Day {
  date: string;
  /** NULL: nothing was recorded that day. */
  sum: FunnelSum | null;
  weekBefore: FunnelSum | null;
  /** In the page's range (A), and in the dates it is compared with (B). */
  a: boolean;
  b: boolean;
}

/** Every column there can be: one a brand doesn't report keeps its choice. */
const COLUMN_KEYS = [
  "spend", "impressions", "ctr", "voc", "atcRate", "apRate", "purchaseRate", "cvr", "cpa",
  "clicks", "landingPageViews", "conversionValue", "cpm", "roas",
];
/** Offered, hidden by default: what the same scan already carries. */
const DEFAULT_HIDDEN = ["clicks", "landingPageViews", "conversionValue", "cpm", "roas"];

/** How far from the listed days' own rate a day is shaded. */
const SHADE_FROM = 0.1;

/**
 * Every day of the range on one line (a range under a week is listed inside
 * its two weeks): each rate over the count it produced, shaded when it is a
 * tenth over or under the rate of the days listed. A and B on a day set the
 * page's two windows; Shift stretches one to the day pressed.
 */
export function FunnelDaysTable({
  rows,
  range,
  listed: shown,
  compare,
  current,
}: {
  rows: readonly FunnelDayRow[];
  range: FunnelRange;
  listed: FunnelRange & { same: boolean };
  compare: FunnelRange | null;
  /** The range's own total: the days listed beside it never enter it. */
  current: FunnelSum;
}) {
  const { setRange, setAgainst } = useFunnelDates();
  const sorting = useTableSort("day", "desc");

  const days = useMemo<Day[]>(
    () =>
      daysOf(shown).map((date) => {
        const week = addDays(date, -7);
        return {
          date,
          sum: sumDays(inRange(rows, { from: date, to: date })),
          weekBefore: sumDays(inRange(rows, { from: week, to: week })),
          a: date >= range.from && date <= range.to,
          b: compare !== null && date >= compare.from && date <= compare.to,
        };
      }),
    [rows, range, shown, compare],
  );
  const usual = useMemo(() => sumDays(inRange(rows, shown)), [rows, shown]);

  const columns = useMemo<DataColumn<Day>[]>(() => {
    const figure = (
      key: string,
      label: string,
      pick: (s: FunnelSum) => number | null,
      fmt: (v: number | null) => string,
    ): DataColumn<Day> => ({
      key,
      label,
      align: "right",
      sortable: true,
      sortValue: (d) => d.sum && pick(d.sum),
      render: (d) => (d.sum ? fmt(pick(d.sum)) : "—"),
      total: () => fmt(pick(current)),
    });
    const stages = drawnStages(current);
    const steps = stages.slice(1).flatMap((to, i): DataColumn<Day>[] => {
      const rate = stepRateKey(stages[i]!, to);
      return rate ? [step(rate, to, current, usual)] : [];
    });
    const lpToSale: DataColumn<Day>[] =
      current.cvr === null || stepRateKey(stages[stages.length - 2]!, "conversions") === "cvr"
        ? []
        : [
            {
              key: "cvr",
              label: FUNNEL_RATE_LABEL.cvr,
              info: "The change under it is against the same day a week before.",
              align: "right",
              sortable: true,
              sortValue: (d) => d.sum?.cvr ?? null,
              csvColumns: [
                { label: FUNNEL_RATE_LABEL.cvr, value: (d) => d.sum?.cvr ?? null },
                { label: `${FUNNEL_RATE_LABEL.cvr} a week before`, value: (d) => d.weekBefore?.cvr ?? null },
              ],
              render: (d) => (
                <span className="font-semibold text-ink">
                  {ratePct(d.sum?.cvr)}
                  {d.sum && <ChangeText now={d.sum.cvr} before={d.weekBefore?.cvr} tone="rate" />}
                </span>
              ),
              total: () => ratePct(current.cvr),
            },
          ];
    return [
      {
        key: "day",
        label: "Day",
        pinned: true,
        sortable: true,
        sortValue: (d) => d.date,
        render: (d) => (
          <span className="flex items-center gap-2.5">
            <span className="flex gap-1">
              <PickDay
                side="A"
                on={d.a}
                date={d.date}
                onPick={(far) => setRange(far ? stretch(range, d.date) : { from: d.date, to: d.date }, shown)}
              />
              <PickDay
                side="B"
                on={d.b}
                date={d.date}
                onPick={(far) =>
                  setAgainst(far && compare ? stretch(compare, d.date) : { from: d.date, to: d.date })
                }
              />
            </span>
            <span className="whitespace-nowrap text-ink">
              <span className="inline-block w-9 font-semibold">{weekday(d.date)}</span>
              {monthDay(d.date)}
              {!d.sum && <span className="block text-xs text-ink-2">No results</span>}
            </span>
          </span>
        ),
        total: () => <TotalLabel suffix={`${current.days} ${current.days === 1 ? "day" : "days"}`} />,
      },
      figure("spend", METRIC_LABEL.spend, (s) => s.spend, usd0),
      figure("impressions", METRIC_LABEL.impressions, (s) => s.impressions, int),
      ...steps,
      ...lpToSale,
      figure("cpa", METRIC_LABEL.cpa, (s) => s.cpa, usd),
      figure("clicks", METRIC_LABEL.clicks, (s) => s.clicks, int),
      figure("landingPageViews", METRIC_LABEL.landingPageViews, (s) => s.landingPageViews, int),
      figure("conversionValue", METRIC_LABEL.revenue, (s) => s.conversionValue, usd),
      figure("cpm", METRIC_LABEL.cpm, (s) => s.cpm, usd),
      figure("roas", METRIC_LABEL.roas, (s) => s.roas, roas),
    ];
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the two writers are rebuilt each render
  }, [current, usual, range, compare, shown]);

  const cols = useTableColumns({
    tableKey: TABLE_KEYS.FUNNEL_DAYS,
    hideable: COLUMN_KEYS,
    defaults: COLUMN_KEYS,
    defaultHidden: DEFAULT_HIDDEN,
  });

  return (
    <DataTable
      heading={
        <ListHeading title="Day by day">
          <ShadeKey className={UNDER}>10% under these days&rsquo; rate</ShadeKey>
          <ShadeKey className={OVER}>10% over</ShadeKey>
        </ListHeading>
      }
      columns={columns}
      rows={days}
      rowKey={(d) => d.date}
      {...sorting}
      {...cols.tableProps}
      showTotals
      pageSize={31}
      minWidthClass="min-w-max"
      csvFileName="funnel-days"
      // A short range is picked out of its two weeks; a Sunday opens a week.
      rowClassName={(d) =>
        cn(
          !shown.same && (d.a ? "[&>td]:bg-module-soft" : d.b && "[&>td]:bg-surface-2"),
          sorting.sort === "day" && weekday(d.date) === "Sun" && "[&>td]:border-b-2 [&>td]:border-line-2",
        )
      }
      empty={<EmptyState title="No days in this range." kind="filtered" />}
    />
  );
}

const UNDER = "bg-neg/15";
const OVER = "bg-pos/15";

function ShadeKey({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
      <span className={cn("size-3 rounded-xs", className)} aria-hidden />
      {children}
    </span>
  );
}

/** Put this day in A (the page's dates) or B (what they are compared with). */
function PickDay({
  side,
  on,
  date,
  onPick,
}: {
  side: "A" | "B";
  on: boolean;
  date: string;
  onPick: (far: boolean) => void;
}) {
  const what = side === "A" ? "Show this day" : "Compare with this day";
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${what}: ${weekday(date)}, ${monthDay(date)}`}
      title={`${what}. Hold Shift to stretch ${side} to here`}
      onClick={(e) => onPick(e.shiftKey)}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-xs text-xs font-bold transition-colors",
        !on
          ? "bg-surface-3 text-ink-2 hover:text-ink"
          : side === "A"
            ? "bg-primary text-on-module"
            : "bg-ink text-surface",
      )}
    >
      {side}
    </button>
  );
}

/** A step's rate over the count it produced, shaded against `usual`. */
function step(
  rate: FunnelRateKey,
  to: FunnelStageKey,
  current: FunnelSum,
  usual: FunnelSum | null,
): DataColumn<Day> {
  const cell = (s: FunnelSum | null, shade = true) => {
    const mine = s?.[rate] ?? null;
    const base = usual?.[rate] ?? null;
    const off = shade && mine !== null && base ? mine / base - 1 : 0;
    return (
      <span
        className={cn(
          "-mx-2 -my-1 inline-block rounded-xs px-2 py-1 text-ink",
          off <= -SHADE_FROM ? UNDER : off >= SHADE_FROM && OVER,
        )}
        title={
          Math.abs(off) >= SHADE_FROM
            ? `${Math.round(Math.abs(off) * 100)}% ${off < 0 ? "under" : "over"} these days' rate, ${ratePct(base)}`
            : undefined
        }
      >
        {ratePct(mine)}
        {s && <span className="block text-xs text-ink-2">{int(s[to])}</span>}
      </span>
    );
  };
  return {
    key: rate,
    label: FUNNEL_RATE_LABEL[rate],
    align: "right",
    sortable: true,
    sortValue: (d) => d.sum?.[rate] ?? null,
    csvColumns: [
      { label: FUNNEL_RATE_LABEL[rate], value: (d) => d.sum?.[rate] ?? null },
      { label: METRIC_LABEL[to], value: (d) => d.sum?.[to] ?? null },
    ],
    render: (d) => cell(d.sum),
    total: () => cell(current, false),
  };
}
