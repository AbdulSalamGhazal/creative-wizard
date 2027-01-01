"use client";

import { useMemo, type ReactNode } from "react";
import Link from "@/components/nav/link";
import { Chip } from "@/components/ui/chip";
import { Button } from "@/components/ui/button";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { compareSortValues, DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { useTableSort } from "@/components/ui/use-table-sort";
import { TotalLabel } from "@/components/ui/total-label";
import { sortGrouped } from "@/lib/group-sort";
import { TABLE_KEYS } from "@/lib/table-columns";
import { Sparkline } from "@/components/charts/sparkline";
import { int, pct1, roas as fmtRoas, signedPct } from "@/lib/format";
import { InfoTip } from "@/components/ui/info-tip";
import { Explain } from "@/components/explain/explain";
import { useExplainMode } from "@/components/explain/explain-mode";
import { cn } from "@/lib/utils";
import {
  MUTED_TONE,
  combineResults,
  daysLeftAfter,
  groupTrackerByObjective,
  monthLabel,
  neededPerDay,
  planUsedShare,
  remainingPlan,
  pacingTone,
  rangeProjection,
  round2,
  type RangeBar,
  type RangePlatform,
  type ResultFigures,
  type TrackerBar,
  type TrackerCounts,
} from "@/lib/budget";
import type { PacingBoard as BoardMode, PacingGroup, PacingRank } from "@/validators/budget";
import {
  Amounts,
  BEHIND_STRONG,
  CARD_TITLE,
  PaceBar,
  ReserveAmounts,
  ReserveVerdict,
  Verdict,
  anchorWords,
  platformLabel,
  toneText,
} from "@/components/budget/budget-shared";
import { keepSwitchFocus } from "@/lib/switch-focus";
import { panelClass } from "@/components/ui/panel";
import type { RangeReserve } from "@/lib/budget-range";
import type { CostSeries } from "@/lib/budget-costs";

/**
 * The Pacing BOARD (2026-10-19, user decision — the Tracker merged into
 * Pacing): one row per platform in scope for the RANGE, biggest plan first,
 * each with its stage rows beneath, in one grid grammar — label ·
 * bar · sparkline · figures, every bar starting at one x and every figure
 * right-aligned in one fixed column at both levels. Two readings
 * beside the pace: the range's daily actual against its
 * daily plan (the sparkline), and what each remaining day needs to land on
 * the plan. Every number is `buildRangeBoard`'s — the same per-day maps the
 * chart and the period table are summed from; nothing here re-derives pacing.
 *
 * Two readings of the same rows (`board`): the bars, or a table for sorting
 * and export (platform → buckets, or objective → platforms, the allocation
 * check). "Show, don't label": the header is the title and the triage chips;
 * the row words live in aria-labels and titles.
 */
export function PacingBoard({
  from,
  to,
  title,
  rows,
  totalRows,
  counts,
  board,
  rank,
  group,
  offPace,
  onBoard,
  onRank,
  onGroup,
  onBehind,
  reserve,
  fmt,
  fmtCents,
  toDisplay,
  currency,
  planMonth,
  canManage,
  costs,
  unplanned,
}: {
  from: string;
  to: string;
  /** "Sep 1 – Sep 30" — the range card's title, for the empty state's words. */
  title: string;
  /** Filtered and ordered — the rows to draw. */
  rows: readonly RangePlatform[];
  /** How many platforms the range has before the tier-2 filters. */
  totalRows: number;
  /** Dates not planned yet: not days left to spend in. */
  unplanned: ReadonlySet<string>;
  counts: TrackerCounts;
  board: BoardMode;
  rank: PacingRank;
  group: PacingGroup;
  offPace: boolean;
  onBoard: (v: BoardMode) => void;
  onRank: (v: PacingRank) => void;
  onGroup: (v: PacingGroup) => void;
  onBehind: () => void;
  /**
   * The reserve row: a month's figure (`month`) when the range sits inside
   * one planned month, otherwise `none` — a dash with the reason on hover.
   */
  reserve: RangeReserve;
  /** The range's extra costs — beside a platform's pace, never in it. */
  costs: CostSeries;
  /** Whole dollars — a reading, never a fact (the shared `whole` formatter). */
  fmt: (v: number) => string;
  /** To the cent, in the display currency — a cost per purchase is a fact. */
  fmtCents: (v: number) => string;
  /**
   * A USD amount in the DISPLAY currency, as a number — what the table's CSV
   * writes, so a file named `…-sar.csv` holds SAR (audit B-17).
   */
  toDisplay: (usd: number) => number;
  currency: string;
  /** The single month the range sits in, for the empty state's Plan link. */
  planMonth: string | null;
  canManage: boolean;
}) {
  const explainOn = useExplainMode().on;
  const hidden = totalRows - rows.length;
  // What the reserve has given up: to platforms past their plan, and to costs.
  const drawn = reserve.kind === "month" ? round2(reserve.used + reserve.taken) : 0;
  const pickBoard = (v: BoardMode) => {
    keepSwitchFocus("Board view");
    onBoard(v);
  };

  const heading = (
    <>
      <span className="inline-flex items-center gap-1.5">
        <h2 id="pace-board" className={CARD_TITLE}>
          Pace by platform
        </h2>
        <InfoTip label="About the results figures">
          ROAS, cost per purchase and purchases are what each platform reports
          for its own ads, over the same days and the same raw records as the
          spend (exclusions don&apos;t apply here, as with all Budget spend). The
          store&apos;s ROAS is on the card above. A dash means the platform
          doesn&apos;t report that figure.
        </InfoTip>
      </span>
      {totalRows > 0 && <SummaryStrip counts={counts} offPace={offPace} onBehind={onBehind} />}
      {hidden > 0 && (
        <span
          className="text-xs tabular-nums text-ink-2"
          title="A filter is hiding rows — the cards above are the whole month"
        >
          {rows.length} of {totalRows} platforms
        </span>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {board === "bars" ? (
          <SegmentedControl<PacingRank>
            ariaLabel="Row order"
            value={rank}
            onChange={onRank}
            options={[
              { value: "plan", label: "By plan size" },
              { value: "offpace", label: "Most off-pace" },
            ]}
          />
        ) : (
          <SegmentedControl<PacingGroup>
            ariaLabel="Group rows by"
            value={group}
            onChange={onGroup}
            options={[
              { value: "platform", label: "By platform" },
              { value: "objective", label: "By stage" },
            ]}
          />
        )}
        <SegmentedControl<BoardMode>
          ariaLabel="Board view"
          value={board}
          onChange={pickBoard}
          options={[
            { value: "bars", label: "Board" },
            { value: "table", label: "Table" },
          ]}
        />
      </div>
    </>
  );

  // The table is its own card, with the board's heading inside it.
  if (board === "table" && rows.length > 0) {
    return (
      <BoardTable
        heading={heading}
        rows={rows}
        group={group}
        from={from}
        to={to}
        unplanned={unplanned}
        fmt={fmt}
        fmtCents={fmtCents}
        toDisplay={toDisplay}
        currency={currency}
      />
    );
  }

  return (
    <section className={panelClass({ padding: "none" })} aria-labelledby="pace-board">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 pt-4">{heading}</header>

      {totalRows === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm text-ink-2">Nothing planned or spent for {title}.</p>
          {planMonth && canManage && (
            <Button asChild size="sm" variant="outline" className="mt-3">
              <Link href={`/budget/plan?month=${planMonth}`}>Plan {monthLabel(planMonth)}</Link>
            </Button>
          )}
        </div>
      ) : rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-ink-2">
          Nothing matches these filters — clear one to see the board again.
        </p>
      ) : (
        <>
          {/* Each cell says its own words to a reader; the heads are for the eye. */}
          {/* In explanation mode five heads are doors, so a reader must reach
              them; with the mode off every head is hidden as before. */}
          <div className={cn(GRID, "hidden px-4 pb-2 text-xs text-ink-2 @5xl/main:grid")}>
            <span aria-hidden>Platform</span>
            <span aria-hidden>Pace</span>
            <span aria-hidden>Daily</span>
            <span aria-hidden={!explainOn} className="text-right">
              <Explain k="budget.platformGap">Gap · spent of plan</Explain>
            </span>
            <span aria-hidden={!explainOn} className="text-right">
              <Explain k="budget.neededPerDay">Needed/day</Explain>
            </span>
            <span aria-hidden={!explainOn} className="text-right">
              <Explain k="budget.platformResults">ROAS</Explain>
            </span>
            <span aria-hidden={!explainOn} className="text-right">
              <Explain k="budget.platformResults">CPA</Explain>
            </span>
            <span aria-hidden={!explainOn} className="text-right">
              <Explain k="budget.platformResults">Purchases</Explain>
            </span>
          </div>
          <ul className="divide-y divide-line border-t border-line px-4 pb-2">
            {rows.map((p) => (
              <li key={p.key} className="py-3">
                <BoardRow
                  row={p}
                  name={platformLabel(p.key)}
                  label={
                    <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                      <PlatformLogo platform={p.key} />
                      <span className="truncate">{platformLabel(p.key)}</span>
                    </span>
                  }
                  from={from}
                  to={to}
                  unplanned={unplanned}
                  fmt={fmt}
                  fmtCents={fmtCents}
                />
                {p.buckets.length > 0 && (
                  <ul className="mt-2 space-y-2">
                    {p.buckets.map((b) => (
                      <li key={b.key}>
                        {/* Only the LABEL indents, so the bucket's track lines up
                            under its platform's and the eye compares the two. */}
                        <BoardRow
                          small
                          row={b}
                          name={`${platformLabel(p.key)} ${b.label}`}
                          label={<span className="truncate pl-5 text-xs text-ink-2">{b.label}</span>}
                          from={from}
                          to={to}
                          unplanned={unplanned}
                          fmt={fmt}
                          fmtCents={fmtCents}
                        />
                      </li>
                    ))}
                  </ul>
                )}
                {(costs.byPlatform.get(p.key)?.plan ?? 0) > 0 && (
                  <p className="mt-2 pl-5 text-xs text-ink-2">
                    Extra costs{" "}
                    <span className="tabular-nums text-ink">
                      {fmt(costs.byPlatform.get(p.key)!.actual)}
                    </span>
                    {" of "}
                    <span className="tabular-nums">{fmt(costs.byPlatform.get(p.key)!.plan)}</span>
                  </p>
                )}
                {p.unplanned > 0 && p.plan > 0 && (
                  <p
                    className="mt-2 pl-5 text-xs text-ink-2"
                    title={`No allocation for ${p.unplannedBuckets.map((u) => u.label).join(", ")} — spend in a stage the plan has no line for`}
                  >
                    Unplanned <span className="tabular-nums text-ink">{fmt(p.unplanned)}</span>
                    {` · ${p.unplannedBuckets.map((u) => u.label).join(", ")}`}
                  </p>
                )}
              </li>
            ))}
          </ul>
          <div className="px-2 pb-2">
            <ReserveRow reserve={reserve} drawn={drawn} fmt={fmt} />
          </div>
        </>
      )}
    </section>
  );
}

/**
 * The rows' one grid. In a wide card every figure has its own column under one
 * head; narrower, the figures stack at the right of the bar; on a phone they
 * sit under it.
 */
const GRID =
  "grid gap-x-4 gap-y-1 sm:grid-cols-[minmax(7rem,9rem)_minmax(0,1fr)_6.5rem_11rem] sm:items-center @5xl/main:grid-cols-[9rem_minmax(0,1fr)_6rem_10rem_5rem_3.5rem_4.5rem_4.5rem]";

/** One line of the board: a platform, or one of its stages (`small`). */
function BoardRow({
  row,
  name,
  label,
  small = false,
  from,
  to,
  unplanned,
  fmt,
  fmtCents,
}: {
  row: RangeBar & { results: ResultFigures };
  /** What a reader hears the row called. */
  name: string;
  label: ReactNode;
  small?: boolean;
  from: string;
  to: string;
  unplanned: ReadonlySet<string>;
  fmt: (v: number) => string;
  fmtCents: (v: number) => string;
}) {
  const needed = { row, from, to, unplanned, fmt };
  const results = { results: row.results, spend: row.actual, fmtCents, name };
  const planned = row.plan > 0;
  return (
    <div className={GRID}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        {label}
        <span className="sm:hidden" title={unplannedWords(row, fmt)}>
          <Verdict bar={row} fmt={fmt} small={small} />
        </span>
      </div>
      <div className="min-w-0">
        {planned ? (
          <>
            <PaceBar
              bar={row}
              fmt={fmt}
              name={name}
              small={small}
              anchor={anchorWords(row.through, row.lastData)}
              projection={row.projection}
            />
            <Amounts bar={row} fmt={fmt} className="sm:hidden" />
            <Needed {...needed} className="sm:hidden" />
          </>
        ) : (
          // No plan → no track to draw against; the amount carries it.
          <p
            className="text-xs text-ink-2"
            title="No plan for this platform in the range — its spend draws on the reserve"
          >
            <span className="tabular-nums text-ink">{fmt(row.actual)}</span> spent · no plan
          </p>
        )}
      </div>
      <div className="hidden sm:block">{planned && <DailySpark row={row} small={small} />}</div>
      <div className="hidden text-right sm:block" title={unplannedWords(row, fmt)}>
        <Verdict bar={row} fmt={fmt} small={small} />
        {planned && (
          <>
            <Amounts bar={row} fmt={fmt} className="mt-0.5" />
            <Needed {...needed} className="@5xl/main:hidden" />
          </>
        )}
        <Results {...results} className="mt-0.5 @5xl/main:hidden" />
      </div>
      <div className="hidden text-right @5xl/main:block">
        {planned && <Needed {...needed} bare />}
      </div>
      <ResultCells {...results} />
      <Results {...results} className={cn("sm:hidden", small && "pl-5")} />
    </div>
  );
}

/** What the month's reserve has given up, under the platforms that draw on it. */
function ReserveRow({
  reserve,
  drawn,
  fmt,
}: {
  reserve: RangeReserve;
  drawn: number;
  fmt: (v: number) => string;
}) {
  // What the "used" figure is made of, for explanation mode.
  const reserveSteps =
    reserve.kind === "month"
      ? [
          { label: "Platforms past their plan", value: fmt(reserve.used) },
          { label: "Taken by extra costs", value: fmt(reserve.taken) },
          { label: "Reserve", value: fmt(reserve.reserve) },
        ]
      : undefined;
  return (
    <div className={cn(GRID, "rounded-md bg-module-soft px-2 py-3")}>
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-sm font-semibold text-ink"
          title={
            reserve.kind === "month"
              ? reserve.taken > 0
                ? `Spend beyond a platform’s whole plan draws on the reserve: ${fmt(reserve.used)}. Extra costs took ${fmt(reserve.taken)}.`
                : "Spend beyond a platform’s whole plan draws on the reserve"
              : "The reserve is a month’s figure — pick a range inside one planned month to read it"
          }
        >
          Reserve
        </span>
        <span className="sm:hidden">
          {reserve.kind === "month" ? (
            <ReserveVerdict used={drawn} reserve={reserve.reserve} fmt={fmt} />
          ) : (
            <span className="tabular-nums text-xs text-ink-3">—</span>
          )}
        </span>
      </div>
      <div>
        {reserve.kind === "month" && reserve.reserve > 0 && (
          <PaceBar
            bar={{
              key: "reserve",
              label: "Reserve",
              plan: reserve.reserve,
              actual: drawn,
              planToDate: 0,
              delta: 0,
              deviation: null,
            }}
            fmt={fmt}
            name="Reserve"
            tone={drawn > reserve.reserve ? BEHIND_STRONG : MUTED_TONE}
            words={`Reserve: ${fmt(drawn)} used of ${fmt(reserve.reserve)}${
              drawn > reserve.reserve ? " — past the reserve" : ""
            }`}
          />
        )}
        {reserve.kind === "month" && (
          <ReserveAmounts used={drawn} reserve={reserve.reserve} fmt={fmt} className="sm:hidden" steps={reserveSteps} />
        )}
      </div>
      <div className="hidden sm:block" />
      <div className="hidden text-right sm:block">
        {reserve.kind === "month" ? (
          <>
            <ReserveVerdict used={drawn} reserve={reserve.reserve} fmt={fmt} />
            <ReserveAmounts used={drawn} reserve={reserve.reserve} fmt={fmt} className="mt-0.5" steps={reserveSteps} />
          </>
        ) : (
          <span className="tabular-nums text-xs text-ink-3">—</span>
        )}
      </div>
    </div>
  );
}

/**
 * Why a row shows amounts and no verdict: it spent in months the plan does
 * not cover — the range card's own rule, on hover.
 */
function unplannedWords(row: RangeBar, fmt: (v: number) => string): string | undefined {
  const { months, amount } = row.unplannedMonths;
  if (months === 0) return undefined;
  return `${fmt(amount)} of it fell in ${months === 1 ? "a month" : `${months} months`} with no plan — nothing to pace the whole range against`;
}

/**
 * The range's daily actual (solid, through coverage) over its daily plan
 * (dashed, the whole range) on one scale — a day over plan reads above the
 * dashed line. Hidden below `sm`: beside a phone-width bar it has no room,
 * and the bar already carries the verdict.
 */
function DailySpark({ row, small = false }: { row: RangeBar; small?: boolean }) {
  return (
    <span
      className="block"
      title="Daily actual (solid) over the daily plan (dashed), through the last day of data"
    >
      <Sparkline
        values={row.daily.actual}
        compare={row.daily.plan}
        width={100}
        height={small ? 16 : 22}
        filled={false}
        color="var(--brand)"
        responsive
      />
    </span>
  );
}

/**
 * "needs $700/day" — what each day left after coverage must spend to land on
 * the plan; "—" once the range is covered or nothing is left. The title says
 * the whole sentence; the figure says the number.
 */
function Needed({
  row,
  from,
  to,
  unplanned,
  fmt,
  bare = false,
  className,
}: {
  row: RangeBar;
  from: string;
  to: string;
  unplanned: ReadonlySet<string>;
  fmt: (v: number) => string;
  /** Under a "Needed/day" column head: the amount alone. */
  bare?: boolean;
  className?: string;
}) {
  const days = daysLeftAfter(row.through, from, to, unplanned);
  const value = row.neededPerDay;
  const title =
    value === null
      ? days <= 0
        ? "The range is covered — nothing left to pace"
        : row.plan <= 0
          ? "No plan to land on"
          : "Already at or past the plan"
      : `Needs ${fmt(value)} a day for the ${days} day${days === 1 ? "" : "s"} left to land on ${fmt(row.plan)}`;
  return (
    <p
      className={cn("text-xs tabular-nums text-ink-2", bare && value !== null && "text-ink", className)}
      title={title}
    >
      {value === null ? "—" : bare ? fmt(value) : `needs ${fmt(value)}/day`}
    </p>
  );
}

/**
 * Platform-reported results: "3.08× · $29.65" over "380 purchases". Neutral
 * ink — there is no target, so there is no verdict. A field the platform
 * doesn't report is a dash (NULL ≠ 0); the words live in the aria-label.
 */
function Results({ results, spend, fmtCents, name, className }: ResultsProps & { className?: string }) {
  const { purchases, roas, cpa } = results;
  // A row that spent nothing has no results.
  if (spend <= 0) return null;
  const none = purchases === null && roas === null && cpa === null;
  const words = resultWords(name, results, fmtCents);
  return (
    <div className={cn("text-xs tabular-nums", className)} title={words}>
      <span className="sr-only">{words}</span>
      <p aria-hidden className={none ? "text-ink-2" : "text-ink"}>
        {none ? "—" : `${fmtRoas(roas)} · ${cpa === null ? "—" : fmtCents(cpa)}`}
      </p>
      {!none && (
        <p aria-hidden className="text-ink-2">
          {purchases === null ? "—" : `${int(purchases)} purchase${purchases === 1 ? "" : "s"}`}
        </p>
      )}
    </div>
  );
}

interface ResultsProps {
  results: ResultFigures;
  /** The row's spend over the same days — no spend, nothing to show results for. */
  spend: number;
  fmtCents: (v: number) => string;
  name: string;
}

const resultWords = (name: string, { purchases, roas, cpa }: ResultFigures, fmtCents: (v: number) => string) =>
  purchases === null && roas === null && cpa === null
    ? `${name}: the platform reports no purchases`
    : `${name}, platform-reported: ROAS ${fmtRoas(roas)}, ${
        cpa === null ? "no cost per purchase" : `${fmtCents(cpa)} per purchase`
      }, ${purchases === null ? "purchases not reported" : `${int(purchases)} purchases`}`;

/** The same three figures, each in its own column of the wide board. */
function ResultCells({ results, spend, fmtCents, name }: ResultsProps) {
  const { purchases, roas, cpa } = results;
  const cell = "hidden text-right text-xs tabular-nums text-ink @5xl/main:block";
  if (spend <= 0) {
    return (
      <>
        <span className={cell} />
        <span className={cell} />
        <span className={cell} />
      </>
    );
  }
  return (
    <>
      <span className={cell}>
        <span className="sr-only">{resultWords(name, results, fmtCents)}</span>
        <span aria-hidden>{fmtRoas(roas)}</span>
      </span>
      <span aria-hidden className={cell}>
        {cpa === null ? "—" : fmtCents(cpa)}
      </span>
      <span aria-hidden className={cell}>
        {int(purchases)}
      </span>
    </>
  );
}

/**
 * The triage strip: how many bucket rows are ahead, on track and behind. Three
 * counts, not a chart — the question is "is there anything to look at", and a
 * number answers it faster than a shape. The behind chip is the one shortcut:
 * it applies the off-pace filter (the same filter the bar's chip shows and
 * clears) rather than inventing a second mechanism for "show me the problems".
 */
function SummaryStrip({
  counts,
  offPace,
  onBehind,
}: {
  counts: TrackerCounts;
  offPace: boolean;
  onBehind: () => void;
}) {
  const behind = counts.behind > 0;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {/* The unit, said once: the subtotals below are platforms, and "0 ahead"
          over two platforms that read ahead looked like a wrong count. */}
      <span className="text-xs text-ink-2" title="Each platform's stages, counted one by one">
        Stages
      </span>
      {/* Each chip reads in its direction colour once it counts anything —
          the same tokens the verdicts use, so the strip and the rows agree. */}
      <Chip tone={counts.ahead > 0 ? "info" : "neutral"} className="tabular-nums">
        {counts.ahead} ahead
      </Chip>
      <Chip className="tabular-nums">{counts.onTrack} on track</Chip>
      <button
        type="button"
        onClick={onBehind}
        aria-pressed={offPace}
        title={
          offPace
            ? "Showing off-pace rows only — click to show everything"
            : "Show only rows that are off pace (either direction)"
        }
        className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
      >
        <Chip
          tone={behind ? "solid" : "neutral"}
          className={cn(
            "tabular-nums transition-colors",
            behind && "bg-behind/15 text-behind hover:bg-behind/25",
            offPace && "ring-2 ring-ink",
          )}
        >
          {counts.behind} behind
        </Chip>
      </button>
    </div>
  );
}

/** One table row: a subtotal (a platform, or an objective), or a line under it. */
interface BoardTableRow {
  key: string;
  kind: "subtotal" | "row";
  /** The platform behind the dot — null on an objective subtotal. */
  platform: string | null;
  label: string;
  /** Keeps a subtotal and its lines together when the identity column sorts. */
  sortKey: string;
  bar: TrackerBar;
  /** The row's anchor — its platform's coverage; a group's latest. */
  through: string | null;
  /** The last day really uploaded: what "Data through" says, never the math. */
  lastData: string | null;
  /** An objective-grouped line with no plan row for this combo. */
  unplanned: boolean;
  /** Platform-reported results for exactly this row's spend. */
  results: ResultFigures;
}

/** platform → its bucket bars. */
function rowsByPlatform(platforms: readonly RangePlatform[]): BoardTableRow[] {
  const out: BoardTableRow[] = [];
  for (const p of platforms) {
    out.push({
      key: p.key,
      kind: "subtotal",
      platform: p.key,
      label: platformLabel(p.key),
      sortKey: p.key,
      bar: p,
      through: p.through,
      lastData: p.lastData,
      // A platform with spend and no plan at all reads "—", never a $0 plan.
      unplanned: p.plan <= 0 && p.actual > 0,
      results: p.results,
    });
    for (const b of p.buckets) {
      out.push({
        key: `${p.key}|${b.key}`,
        kind: "row",
        platform: p.key,
        label: b.label,
        sortKey: `${p.key}|${b.label}`,
        bar: b,
        through: b.through,
        lastData: b.lastData,
        unplanned: false,
        results: b.results,
      });
    }
  }
  return out;
}

/**
 * objective → its platforms, unplanned combos badged: the allocation check.
 * The sort keys carry the FUNNEL position (groups come out of
 * `groupTrackerByObjective` in `BUDGET_OBJECTIVES` order), so sorting the
 * identity column keeps every objective's rows under it in funnel order —
 * subtotal first, then its platforms, planned before unplanned. A group's
 * anchor is the LATEST of its platforms' (the fewest days left — the
 * conservative reading of what it still needs).
 */
function rowsByObjective(platforms: readonly RangePlatform[]): BoardTableRow[] {
  const out: BoardTableRow[] = [];
  // Each platform's OWN anchor, as the board computed it — the past-month
  // rule included (`coveredThrough`), so the table and the bars agree.
  const throughBy = new Map(platforms.map((p) => [p.key, p.through]));
  const throughOf = (platform: string) => throughBy.get(platform) ?? null;
  const byPlatform = new Map(platforms.map((p) => [p.key, p]));
  const lastDataOf = (platform: string) => byPlatform.get(platform)?.lastData ?? null;
  const comboOf = (platform: string, objective: string) =>
    byPlatform.get(platform)?.resultsByObjective[objective as keyof RangePlatform["resultsByObjective"]];
  groupTrackerByObjective(platforms).forEach((g, i) => {
    const order = String(i).padStart(2, "0");
    const latestOf = (dayOf: (platform: string) => string | null) =>
      g.rows.reduce<string | null>((acc, r) => {
        const t = dayOf(r.platform);
        return t !== null && (acc === null || t > acc) ? t : acc;
      }, null);
    out.push({
      key: g.key,
      kind: "subtotal",
      platform: null,
      label: g.label,
      sortKey: order,
      bar: g,
      through: latestOf(throughOf),
      lastData: latestOf(lastDataOf),
      // An objective nobody planned for reads "—" like its rows, not a $0 plan.
      unplanned: g.rows.every((r) => r.unplanned),
      // Its platforms' combos summed, then divided — never a mean of ROAS.
      results: combineResults(
        g.rows.flatMap((r) => {
          const c = comboOf(r.platform, g.key);
          return c ? [c] : [];
        }),
      ),
    });
    for (const r of g.rows) {
      out.push({
        key: r.key,
        kind: "row",
        platform: r.platform,
        label: platformLabel(r.platform),
        sortKey: `${order}|${r.platform}|${r.unplanned ? 1 : 0}`,
        bar: r,
        through: throughOf(r.platform),
        lastData: lastDataOf(r.platform),
        unplanned: r.unplanned,
        results:
          comboOf(r.platform, g.key)?.results ??
          { purchases: null, purchaseValue: null, roas: null, cpa: null },
      });
    }
  });
  return out;
}

/**
 * The TABLE view: the same rows the bars draw, in the shape you can sort and
 * export — Plan · Actual · Expected · Δ · Δ% · Projection · Needed/day. Two
 * groupings of ONE set of rows (`group`): by platform (subtotal → its
 * buckets) or by objective (subtotal → its platforms, an "unplanned" badge on
 * a combo that spent without a plan row). Subtotals are styled as "this row
 * is the sum of the ones under it", and the totals row sums the subtotals,
 * so both groupings foot to the same range.
 *
 * Default sort differs by grouping ON PURPOSE: by platform the table exists
 * to be ranked, so it opens Δ% desc; by objective the GROUPING is the reading,
 * so it opens on the identity column, funnel order. Whatever the sort, a
 * subtotal's lines stay under it (`sortGrouped`).
 */
/** The board table's optional columns — offered, collapsed on a first visit. */
const BOARD_DEFAULT_HIDDEN = ["value", "remaining", "used", "through"] as const;

function BoardTable({
  heading,
  rows: platforms,
  group,
  from,
  to,
  unplanned,
  fmt,
  fmtCents,
  toDisplay,
  currency,
}: {
  heading: ReactNode;
  rows: readonly RangePlatform[];
  group: PacingGroup;
  from: string;
  to: string;
  unplanned: ReadonlySet<string>;
  fmt: (v: number) => string;
  fmtCents: (v: number) => string;
  toDisplay: (usd: number) => number;
  currency: string;
}) {
  const rows = useMemo(
    () => (group === "objective" ? rowsByObjective(platforms) : rowsByPlatform(platforms)),
    [platforms, group],
  );

  const columns: DataColumn<BoardTableRow>[] = useMemo(() => {
    const num = (v: number) => <span className="tabular-nums">{fmt(v)}</span>;
    // The footer sums the SUBTOTALS — platforms or objectives — and the two
    // groupings foot to the same range (a regroup moves money, never loses it).
    const totals = rows.filter((r) => r.kind === "subtotal");
    const sum = (pick: (b: TrackerBar) => number) =>
      totals.reduce((s, r) => s + pick(r.bar), 0);
    const unplannedBadge = (
      <Chip size="sm">unplanned</Chip>
    );
    const projectionOf = (r: BoardTableRow) =>
      r.unplanned ? null : rangeProjection(r.bar, r.through, to);
    const neededOf = (r: BoardTableRow) =>
      r.unplanned ? null : neededPerDay(r.bar, r.through, from, to, unplanned);
    const remainingOf = (r: BoardTableRow) => (r.unplanned ? null : remainingPlan(r.bar));
    const usedOf = (r: BoardTableRow) => (r.unplanned ? null : planUsedShare(r.bar));
    /** A money cell for the CSV: the display currency, to the cent. */
    const money = (usd: number | null) => (usd === null ? null : round2(toDisplay(usd)));
    // The footer's results: the subtotals' components summed, then divided.
    const totalResults = combineResults(totals.map((r) => ({ spend: r.bar.actual, results: r.results })));
    return [
      {
        key: "item",
        label: group === "objective" ? "Stage / platform" : "Platform / stage",
        pinned: true,
        sortable: true,
        sortValue: (r) => r.sortKey,
        defaultSortDir: "asc",
        csv: (r) =>
          r.kind === "subtotal" ? r.label : `  ${r.label}${r.unplanned ? " (unplanned)" : ""}`,
        render: (r) =>
          r.kind === "subtotal" ? (
            <span className="inline-flex items-center gap-2 font-medium">
              {r.platform !== null && <PlatformLogo platform={r.platform} />}
              {r.label}
              {r.unplanned && unplannedBadge}
            </span>
          ) : group === "objective" ? (
            <span className="inline-flex items-center gap-2 pl-6 text-ink-2">
              {r.platform !== null && <PlatformLogo platform={r.platform} />}
              {r.label}
              {r.unplanned && unplannedBadge}
            </span>
          ) : (
            <span className="pl-6 text-ink-2">{r.label}</span>
          ),
        total: () => <TotalLabel />,
      },
      {
        key: "plan",
        label: "Plan",
        align: "right",
        sortable: true,
        sortValue: (r) => r.bar.plan,
        // An unplanned combo has no plan at all — a dash, never a fabricated $0.
        render: (r) => (r.unplanned ? <span className="tabular-nums text-ink-3">—</span> : num(r.bar.plan)),
        csv: (r) => (r.unplanned ? null : money(r.bar.plan)),
        total: () => num(sum((b) => b.plan)),
      },
      {
        key: "actual",
        label: "Actual",
        align: "right",
        sortable: true,
        sortValue: (r) => r.bar.actual,
        csv: (r) => money(r.bar.actual),
        render: (r) => num(r.bar.actual),
        total: () => num(sum((b) => b.actual)),
      },
      {
        key: "expected",
        label: "Expected",
        align: "right",
        sortable: true,
        sortValue: (r) => r.bar.planToDate,
        csv: (r) => money(r.bar.planToDate),
        render: (r) => num(r.bar.planToDate),
        total: () => num(sum((b) => b.planToDate)),
      },
      {
        key: "delta",
        explain: "budget.platformGap",
        label: "Δ",
        align: "right",
        sortable: true,
        sortValue: (r) => r.bar.delta,
        csv: (r) => money(r.bar.delta),
        render: (r) => (
          // The same sign grammar as the Verdict: a true minus, never a hyphen.
          <span
            className={cn("tabular-nums", toneText(pacingTone(r.bar.deviation), "text-ink-2"))}
          >
            {r.bar.delta > 0 ? "+" : r.bar.delta < 0 ? "\u2212" : ""}
            {fmt(Math.abs(r.bar.delta))}
          </span>
        ),
        total: () => {
          const d = sum((b) => b.delta);
          return (
            <span className="tabular-nums">
              {d > 0 ? "+" : d < 0 ? "\u2212" : ""}
              {fmt(Math.abs(d))}
            </span>
          );
        },
      },
      {
        key: "deviation",
        label: "Δ%",
        align: "right",
        sortable: true,
        sortValue: (r) => r.bar.deviation,
        csv: (r) => r.bar.deviation,
        render: (r) => (
          <span className={cn("tabular-nums", toneText(pacingTone(r.bar.deviation)))}>
            {r.bar.deviation === null ? "—" : signedPct(r.bar.deviation, 0)}
          </span>
        ),
      },
      {
        key: "projection",
        label: "Projection",
        align: "right",
        sortable: true,
        sortValue: projectionOf,
        csv: (r) => money(projectionOf(r)),
        render: (r) => {
          const p = projectionOf(r);
          return <span className="tabular-nums text-ink-2">{p === null ? "—" : fmt(p)}</span>;
        },
      },
      {
        key: "needed",
        explain: "budget.neededPerDay",
        label: "Needed/day",
        align: "right",
        sortable: true,
        sortValue: neededOf,
        csv: (r) => money(neededOf(r)),
        render: (r) => {
          const n = neededOf(r);
          return <span className="tabular-nums text-ink-2">{n === null ? "—" : fmt(n)}</span>;
        },
      },
      // Platform-reported results (2026-11-14): figures, no verdict.
      {
        key: "roas",
        explain: "budget.platformResults",
        label: "ROAS (platform)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.results.roas,
        csv: (r) => (r.results.roas === null ? null : Math.round(r.results.roas * 100) / 100),
        render: (r) => <span className="tabular-nums">{fmtRoas(r.results.roas)}</span>,
        total: () => <span className="tabular-nums">{fmtRoas(totalResults.roas)}</span>,
      },
      {
        key: "cpa",
        explain: "budget.platformResults",
        label: "CPA (platform)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.results.cpa,
        csv: (r) => money(r.results.cpa),
        render: (r) => (
          <span className="tabular-nums">{r.results.cpa === null ? "—" : fmtCents(r.results.cpa)}</span>
        ),
        total: () => (
          <span className="tabular-nums">
            {totalResults.cpa === null ? "—" : fmtCents(totalResults.cpa)}
          </span>
        ),
      },
      {
        key: "purchases",
        explain: "budget.platformResults",
        label: "Purchases (platform)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.results.purchases,
        csv: (r) => r.results.purchases,
        render: (r) => <span className="tabular-nums">{int(r.results.purchases)}</span>,
        total: () => <span className="tabular-nums">{int(totalResults.purchases)}</span>,
      },
      // ── Optional (defaultHidden): figures the rows already carry. ──
      {
        key: "value",
        label: "Purchase value (platform)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.results.purchaseValue,
        csv: (r) => money(r.results.purchaseValue),
        render: (r) => (
          <span className="tabular-nums">
            {r.results.purchaseValue === null ? "—" : fmt(r.results.purchaseValue)}
          </span>
        ),
        total: () => (
          <span className="tabular-nums">
            {totalResults.purchaseValue === null ? "—" : fmt(totalResults.purchaseValue)}
          </span>
        ),
      },
      {
        key: "remaining",
        label: "Remaining",
        align: "right",
        sortable: true,
        info: "Plan − actual; negative is spend past the plan.",
        sortValue: remainingOf,
        csv: (r) => money(remainingOf(r)),
        render: (r) => {
          const v = remainingOf(r);
          return (
            <span className="tabular-nums text-ink-2">
              {v === null ? "—" : `${v < 0 ? "\u2212" : ""}${fmt(Math.abs(v))}`}
            </span>
          );
        },
      },
      {
        key: "used",
        label: "Plan used",
        align: "right",
        sortable: true,
        info: "Actual as a share of the full plan.",
        sortValue: usedOf,
        csv: (r) => {
          const v = usedOf(r);
          return v === null ? null : Math.round(v * 1000) / 10;
        },
        render: (r) => {
          const v = usedOf(r);
          return <span className="tabular-nums text-ink-2">{v === null ? "—" : pct1(v)}</span>;
        },
      },
      {
        key: "through",
        label: "Data through",
        align: "right",
        sortable: true,
        sortValue: (r) => r.lastData,
        csv: (r) => r.lastData,
        render: (r) => (
          <span className="tabular-nums text-ink-2">{r.lastData ?? "—"}</span>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, group, currency, from, to, toDisplay]);
  // By platform: worst pace first — the ranking somebody opens it for.
  // By objective: the groups themselves, in funnel order.
  const byObjective = group === "objective";
  const sorting = useTableSort(
    byObjective ? "item" : "deviation",
    byObjective ? "asc" : "desc",
    group,
  );
  // The WRAPPER sorts, so the lines stay under their subtotal on every column
  // (a "Conversion" line names its platform only by where it sits); the
  // columns go down without a `sortValue`, or DataTable would re-sort flat.
  const sortedRows = useMemo(() => {
    const value = columns.find((c) => c.key === sorting.sort)?.sortValue;
    if (!value) return rows;
    return sortGrouped(
      rows,
      (r) => r.kind === "subtotal",
      (a, b) => compareSortValues(value(a), value(b), sorting.dir),
    );
  }, [rows, columns, sorting.sort, sorting.dir]);
  const tableColumns = useMemo(
    () => columns.map((c) => ({ ...c, sortValue: undefined })),
    [columns],
  );
  // The table's own columns control, remembered per user per brand. The key
  // is the Tracker's — stored, so renaming it would orphan every saved choice.
  const columnKeys = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.BUDGET_TRACKER,
    hideable: columnKeys,
    defaults: columnKeys,
    defaultHidden: BOARD_DEFAULT_HIDDEN,
  });

  return (
    <DataTable<BoardTableRow>
      heading={heading}
      columns={tableColumns}
      {...cols.tableProps}
      rows={sortedRows}
      rowKey={(r) => r.key}
      {...sorting}
      showTotals={rows.length > 0}
      minWidthClass="min-w-[1180px]"
      rowClassName={(r) =>
        cn(
          r.kind === "subtotal" && "bg-surface-2/40",
          r.kind === "row" && r.unplanned && "opacity-70",
        )
      }
      csvFileName={`budget-pacing-board-${from}-to-${to}-${group}-${currency.toLowerCase()}`}
      empty={
        <p className="text-sm text-ink-2">
          Nothing matches these filters — clear one to see the board again.
        </p>
      }
    />
  );
}
