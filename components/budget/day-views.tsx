"use client";

import { useMemo, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TooltipProps } from "recharts";
import { ChartHeader, ChartShell, ExpandButton, plotClass } from "@/components/charts/chart-shell";
import { CHART_CURSOR, ChartTooltip } from "@/components/charts/chart-tooltip";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { useTableSort } from "@/components/ui/use-table-sort";
import { panelClass } from "@/components/ui/panel";
import { PACING_COLOR } from "@/lib/palette";
import { int, monthDay, roas as fmtRoas, signedPct } from "@/lib/format";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { isStrongTone, pacingTone, round2, type PacingTone } from "@/lib/budget";
import type { DayCell } from "@/lib/budget-daily";
import { CARD_TITLE, PacingDevCell, toneText } from "@/components/budget/budget-shared";
import { Delta } from "@/components/budget/day-panel";

/**
 * Daily's three views of the same day cells: Calendar (the month at a glance),
 * Bars (each day's miss around zero) and Table (every figure, with a CSV).
 * A cell judges AD money; `costOn` says what extra costs add to a day.
 */

/** The card's title, the same in all three views. */
const DAYS_TITLE = "Each day against its plan";

/** The card's day counts and its view switch, drawn in each view's own heading. */
interface HeadingSlots {
  counts: ReactNode;
  viewSwitch: ReactNode;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A day cell's fill for its tone — the direction colour, strong or faint; never a new hex. */
function toneCell(tone: PacingTone): string {
  if (tone.direction === "muted") return "bg-surface-2";
  if (tone.direction === "ahead") return tone.strength === "strong" ? "bg-ahead/25" : "bg-ahead/10";
  return tone.strength === "strong" ? "bg-behind/25" : "bg-behind/10";
}

// ── Calendar ─────────────────────────────────────────────────────────────────

export function Calendar({
  grid,
  day,
  onPick,
  words,
  compact,
  costOn,
  counts,
  viewSwitch,
}: HeadingSlots & {
  grid: DayCell[];
  day: string;
  onPick: (date: string) => void;
  words: (c: DayCell) => string;
  compact: (usd: number) => string;
  /** Extra costs on a day, USD (0 = none). */
  costOn: (date: string) => number;
}) {
  const first = grid[0];
  if (!first) return null;
  const offset = new Date(`${first.date}T00:00:00Z`).getUTCDay();
  return (
    <section className={panelClass()} aria-label="Days of the month">
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className={CARD_TITLE}>{DAYS_TITLE}</h2>
        {counts}
        <div className="ml-auto">{viewSwitch}</div>
      </header>
      <div className="grid grid-cols-7 gap-1.5 text-center text-xs text-ink-2" aria-hidden="true">
        {WEEKDAYS.map((w) => (
          <span key={w} className="py-1">
            <span className="sm:hidden">{w.slice(0, 1)}</span>
            <span className="hidden sm:inline">{w}</span>
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {Array.from({ length: offset }, (_, i) => (
          <span key={`pad-${i}`} />
        ))}
        {grid.map((c) => {
          const tone = pacingTone(c.deviation);
          const selected = c.date === day;
          return (
            <button
              key={c.date}
              type="button"
              onClick={() => onPick(c.date)}
              aria-pressed={selected}
              aria-label={words(c)}
              className={cn(
                "flex min-h-14 flex-col items-start justify-between overflow-hidden rounded-md px-1 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand sm:min-h-16 sm:px-2",
                c.state === "judged" && toneCell(tone),
                c.state === "no_plan" && "bg-surface-2",
                // Today before its upload reads as the plan it is waiting on,
                // like the days after it — only a PAST unreported day is dashed.
                c.state === "not_reported" && !c.upcoming && "border border-dashed border-line-2",
                c.upcoming && (c.unplanned ? "border border-dotted border-line" : "border border-line"),
                selected && "ring-2 ring-ink",
              )}
            >
              <span className="flex w-full items-center justify-between text-xs tabular-nums text-ink-2">
                {Number(c.date.slice(8))}
                {costOn(c.date) > 0 && (
                  <span className="h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
                )}
              </span>
              <span className="w-full whitespace-nowrap text-xs tracking-tighter tabular-nums sm:tracking-normal">
                {c.state === "judged" ? (
                  // Three digits step down a size on a phone; four don't fit at
                  // any size, and the day's own panel has the figure.
                  <span className={cn(toneText(tone, "text-ink-2"), (c.deviation ?? 0) >= 0.995 && "max-sm:text-[10px]")}>
                    {(c.deviation ?? 0) >= 9.995 ? ">999%" : signedPct(c.deviation, 0)}
                  </span>
                ) : c.state === "no_plan" ? (
                  <span className="text-ink">{compact(c.actual ?? 0)}</span>
                ) : c.upcoming ? (
                  <span className="text-ink-2">{c.plan > 0 ? compact(c.plan) : c.unplanned ? "—" : ""}</span>
                ) : (
                  <span className="text-ink-3">—</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-2">
        <Key className="bg-ahead/25" label="over plan" />
        <Key className="bg-behind/25" label="under plan" />
        <Key className="border border-dashed border-line-2" label="not reported yet" />
        <Key className="border border-line" label="planned" />
        {grid.some((c) => c.unplanned) && <Key className="border border-dotted border-line-2" label="not planned yet" />}
        {grid.some((c) => costOn(c.date) > 0) && (
          <Key className="scale-50 rounded-full bg-brand" label="extra cost" />
        )}
      </p>
    </section>
  );
}

function Key({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("h-3 w-3 rounded-sm", className)} aria-hidden="true" />
      {label}
    </span>
  );
}

// ── Bars ─────────────────────────────────────────────────────────────────────

interface BarPoint {
  date: string;
  label: string;
  delta: number | null;
  code: 1 | -1 | 0;
  cell: DayCell;
}

export function DeviationBars({
  grid,
  day,
  onPick,
  title,
  toDisplay,
  fmt,
  compact,
  counts,
  viewSwitch,
}: HeadingSlots & {
  grid: DayCell[];
  day: string;
  onPick: (date: string) => void;
  title: string;
  toDisplay: (usd: number) => number;
  fmt: (usd: number) => string;
  compact: (usd: number) => string;
}) {
  const data: BarPoint[] = grid.map((c) => {
    const tone = pacingTone(c.deviation);
    return {
      date: c.date,
      label: String(Number(c.date.slice(8))),
      delta: c.delta === null ? null : round2(toDisplay(c.delta)),
      code: isStrongTone(tone) ? (tone.direction === "ahead" ? 1 : -1) : 0,
      cell: c,
    };
  });
  const tip = ({ active, payload }: TooltipProps<number, string>) => {
    const p = payload?.[0]?.payload as BarPoint | undefined;
    if (!active || !p) return null;
    const c = p.cell;
    return (
      <ChartTooltip>
        <div className="mb-1 font-medium text-ink">{monthDay(c.date)}</div>
        {c.state === "judged" ? (
          <>
            <p className="tabular-nums">
              {fmt(c.actual ?? 0)} of {fmt(c.plan)}
            </p>
            <Delta delta={c.delta} deviation={c.deviation} fmt={fmt} />
          </>
        ) : (
          <p className="text-ink-2">{c.state === "not_reported" ? "not reported yet" : "no verdict"}</p>
        )}
      </ChartTooltip>
    );
  };
  return (
    <ChartShell summary={`Each day's spend against that day's plan, ${title}: bars above zero are over plan, below zero under.`}>
      {({ inFull, toggleExpand }) => (
        <>
          <ChartHeader
            title={DAYS_TITLE}
            picker={counts}
            controls={
              <>
                {viewSwitch}
                <ExpandButton inFull={inFull} onClick={toggleExpand} />
              </>
            }
          />
          <div className={plotClass(inFull, "md")}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                accessibilityLayer
                data={data}
                margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
                onClick={(s) => {
                  const date = (s?.activePayload?.[0]?.payload as BarPoint | undefined)?.date;
                  if (date) onPick(date);
                }}
              >
                <CartesianGrid stroke="var(--line)" strokeDasharray="3 5" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                  axisLine={false} tickLine={false}
                  tickMargin={6}
                  interval="preserveStartEnd"
                  minTickGap={12}
                />
                <YAxis
                  width={56}
                  tick={{ fill: "var(--ink-3)", fontSize: 11 }}
                  axisLine={false} tickLine={false}
                  tickFormatter={(v: number) => compact(spendBack(v, toDisplay))}
                />
                <ReferenceLine y={0} stroke="var(--ink-3)" strokeWidth={1} />
                <Tooltip cursor={CHART_CURSOR} content={tip} />
                <Bar dataKey="delta" isAnimationActive={false} radius={6} className="cursor-pointer">
                  {data.map((p) => (
                    <Cell
                      key={p.date}
                      fill={p.code === 1 ? PACING_COLOR.ahead : p.code === -1 ? PACING_COLOR.behind : "var(--ink-3)"}
                      fillOpacity={p.date === day ? 1 : 0.7}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </ChartShell>
  );
}

/** The axis ticks arrive in the display currency; the compact formatter takes USD. */
function spendBack(displayValue: number, toDisplay: (usd: number) => number): number {
  const perUsd = toDisplay(1);
  return perUsd > 0 ? displayValue / perUsd : displayValue;
}

// ── Table ────────────────────────────────────────────────────────────────────

/** A day's state, in words — the Daily table's optional State column. */
const DAY_STATE_LABEL: Record<DayCell["state"], string> = {
  judged: "Judged",
  no_plan: "No plan",
  not_reported: "Not reported",
  future: "Upcoming",
};

const dayStateLabel = (c: DayCell) => (c.unplanned ? "Not planned" : DAY_STATE_LABEL[c.state]);

export function DayTable({
  grid,
  day,
  onPick,
  fmt,
  fmtCents,
  toDisplay,
  csvName,
  costOn,
  counts,
  viewSwitch,
}: HeadingSlots & {
  grid: DayCell[];
  day: string;
  onPick: (date: string) => void;
  fmt: (usd: number) => string;
  fmtCents: (usd: number) => string;
  toDisplay: (usd: number) => number;
  csvName: string;
  costOn: (date: string) => number;
}) {
  const columns: DataColumn<DayCell>[] = useMemo(() => {
    const money = (usd: number | null) => (usd === null ? null : round2(toDisplay(usd)));
    const dash = <span className="text-ink-3">—</span>;
    const reported = grid.filter((c) => c.actual !== null);
    const judged = grid.filter((c) => c.state === "judged");
    const sum = (rows: DayCell[], pick: (c: DayCell) => number) => rows.reduce((s, c) => s + pick(c), 0);
    return [
      {
        key: "date",
        label: "Day",
        pinned: true,
        sortable: true,
        defaultSortDir: "asc",
        sortValue: (c) => c.date,
        csv: (c) => c.date,
        render: (c) => <span className="tabular-nums">{c.date}</span>,
        total: () => <span className="text-ink-2">Total</span>,
      },
      {
        key: "plan",
        label: "Planned",
        align: "right",
        sortable: true,
        sortValue: (c) => c.plan,
        csv: (c) => (c.unplanned ? "" : money(c.plan)),
        render: (c) => (c.unplanned ? <span className="text-ink-2">Not planned</span> : <span className="tabular-nums">{fmt(c.plan)}</span>),
        total: () => <span className="tabular-nums">{fmt(sum(grid, (c) => c.plan))}</span>,
      },
      {
        key: "actual",
        label: "Spent",
        align: "right",
        sortable: true,
        sortValue: (c) => c.actual,
        csv: (c) => money(c.actual),
        render: (c) =>
          c.actual === null ? (
            <span className="text-xs text-ink-2">
              {c.state === "future" ? "" : "not reported"}
            </span>
          ) : (
            <span className="tabular-nums">{fmt(c.actual)}</span>
          ),
        total: () => <span className="tabular-nums">{fmt(sum(reported, (c) => c.actual ?? 0))}</span>,
      },
      {
        key: "delta",
        label: "Δ",
        align: "right",
        sortable: true,
        sortValue: (c) => c.delta,
        csv: (c) => money(c.delta),
        render: (c) => <Delta delta={c.delta} deviation={null} fmt={fmt} className="text-xs" />,
        total: () => (
          <span className="tabular-nums">
            {judged.length === 0 ? "—" : fmt(sum(judged, (c) => c.delta ?? 0))}
          </span>
        ),
      },
      {
        key: "deviation",
        label: "Δ%",
        align: "right",
        sortable: true,
        sortValue: (c) => c.deviation,
        csv: (c) => (c.deviation === null ? null : Math.round(c.deviation * 1000) / 10),
        render: (c) => <PacingDevCell deviation={c.deviation} />,
      },
      {
        key: "purchases",
        label: "Purchases (platform)",
        align: "right",
        sortable: true,
        sortValue: (c) => c.results.purchases,
        csv: (c) => c.results.purchases,
        render: (c) => <span className="tabular-nums">{int(c.results.purchases)}</span>,
      },
      {
        key: "roas",
        label: "ROAS (platform)",
        align: "right",
        sortable: true,
        sortValue: (c) => c.results.roas,
        csv: (c) => (c.results.roas === null ? null : Math.round(c.results.roas * 100) / 100),
        render: (c) => <span className="tabular-nums">{fmtRoas(c.results.roas)}</span>,
      },
      {
        key: "cpa",
        label: "CPA (platform)",
        align: "right",
        sortable: true,
        sortValue: (c) => c.results.cpa,
        csv: (c) => money(c.results.cpa),
        render: (c) =>
          c.results.cpa === null ? dash : <span className="tabular-nums">{fmtCents(c.results.cpa)}</span>,
      },
      {
        key: "value",
        label: "Purchase value (platform)",
        align: "right",
        sortable: true,
        sortValue: (c) => c.results.purchaseValue,
        csv: (c) => money(c.results.purchaseValue),
        render: (c) =>
          c.results.purchaseValue === null ? (
            dash
          ) : (
            <span className="tabular-nums">{fmt(c.results.purchaseValue)}</span>
          ),
      },
      {
        key: "extra",
        label: "Extra costs",
        align: "right",
        sortable: true,
        sortValue: (c) => costOn(c.date),
        csv: (c) => money(costOn(c.date)),
        render: (c) =>
          costOn(c.date) > 0 ? <span className="tabular-nums">{fmt(costOn(c.date))}</span> : dash,
        total: () => <span className="tabular-nums">{fmt(sum(grid, (c) => costOn(c.date)))}</span>,
      },
      {
        key: "state",
        label: "State",
        sortable: true,
        sortValue: (c) => dayStateLabel(c),
        csv: (c) => dayStateLabel(c),
        render: (c) => <span className="text-xs text-ink-2">{dayStateLabel(c)}</span>,
      },
      {
        key: "reporting",
        label: "Platforms reported",
        align: "right",
        csv: (c) => `${c.reporting}/${c.platforms}`,
        render: (c) => (
          <span className="tabular-nums text-ink-2">
            {c.reporting}/{c.platforms}
          </span>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grid, csvName, costOn]);
  const sorting = useTableSort("date", "asc");
  const keys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.BUDGET_DAILY,
    hideable: keys,
    defaults: keys,
    defaultHidden: ["extra", "reporting", "value", "state"],
  });
  return (
    <DataTable<DayCell>
      heading={
        <>
          <h2 className={CARD_TITLE}>{DAYS_TITLE}</h2>
          {counts}
          <div className="ml-auto">{viewSwitch}</div>
        </>
      }
      columns={columns}
      {...cols.tableProps}
      rows={grid}
      rowKey={(c) => c.date}
      {...sorting}
      showTotals
      onRowClick={(c) => onPick(c.date)}
      rowClassName={(c) => cn("cursor-pointer", c.date === day && "bg-surface-2/60")}
      minWidthClass="min-w-[760px]"
      csvFileName={csvName}
    />
  );
}
