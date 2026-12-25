"use client";

import { useCallback, useMemo, useState } from "react";
import { ArrowRight } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { EmptyState } from "@/components/ui/empty-state";
import { InfoTip } from "@/components/ui/info-tip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { panelClass } from "@/components/ui/panel";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { ALL_PLATFORMS, coversAllPlatforms } from "@/lib/palette";
import { int, intCompact, longDate, monthDay, plural, usdCompact, sarCompact } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  filterTrackerPlatforms,
  isStrongTone,
  isoDaysBetween,
  monthEndIso,
  monthLabel,
  monthStartIso,
  pacingTone,
  pacingVerdict,
  round2,
  sortTrackerPlatforms,
  spendInDisplayCurrency,
  trackerCounts,
  type PlatformCoverage,
} from "@/lib/budget";
import { buildAttention } from "@/lib/budget-attention";
import { costsOnDay } from "@/lib/budget-costs";
import { buildRangeModel, type RangeModel } from "@/lib/budget-range";
import { buildDayDetail, buildDayGrid, type DayCell } from "@/lib/budget-daily";
import type { BudgetPacingSeries, MonthPlanRow } from "@/db/queries/budget";
import type { ExtraCostRow } from "@/db/queries/budget-costs";
import type { DailyView, PacingBoard as BoardMode, PacingGroup, PacingRank } from "@/validators/budget";
import {
  BudgetMonthBar,
  CurrencyToggle,
  formatSpend,
  platformLabel,
  useBudgetCurrency,
} from "@/components/budget/budget-shared";
import { AttentionList } from "@/components/budget/attention-list";
import { DayPanel } from "@/components/budget/day-panel";
import { Calendar, DayTable, DeviationBars } from "@/components/budget/day-views";
import { MoveMoneySheet } from "@/components/budget/move-money-sheet";
import { PacingBoard } from "@/components/budget/pacing-board";
import { RangeCard } from "@/components/budget/range-card";
import { useRememberedViews } from "@/components/budget/use-remembered-view";

const VIEW_DEFAULTS = { dayview: "calendar", board: "bars", rank: "plan", group: "platform" };

/**
 * Budget → Daily (2026-12-24: Today and the old Daily, one page): the page the
 * person spending the money opens every morning. Where the month stands (three
 * cards), its days with today picked, what wants a decision beside them, and
 * every platform's pace.
 *
 * Nothing here is a second math path: every number is `buildRangeModel` over
 * the month. A day is judged only on the platforms that have reported it; one
 * nobody uploaded yet is "not reported", never zero. Actuals are RAW.
 *
 * THE PLATFORM FILTER cuts SPEND only: revenue and ROAS have no platform, so
 * those cards stay whole-brand and say so, and so do the attention list and
 * the reserve. It isn't remembered — the page opens on the whole month.
 */
export function BudgetDaily({
  month,
  today,
  series,
  plans,
  costs,
  rate,
  coverage,
  storeHorizon,
  seedMonth,
  canManage,
  initialDay,
  initialPlatforms,
  view,
  brand,
}: {
  month: string; // YYYY-MM
  today: string;
  /** The Pacing scan over the month. */
  series: BudgetPacingSeries;
  /** The month's plan row (an empty row when nothing is planned). */
  plans: MonthPlanRow[];
  /** The month's extra costs. */
  costs: ExtraCostRow[];
  rate: number;
  /** Latest uploaded day per platform — every comparison anchors to it. */
  coverage: PlatformCoverage;
  storeHorizon: string | null;
  /** The most recent planned month before this one — the rollover nudge. */
  seedMonth: string | null;
  canManage: boolean;
  /** `?day=` when it names a day of this month. */
  initialDay: string | null;
  /** `?platforms=` (empty = every platform). */
  initialPlatforms: string[];
  /** The remembered view controls (URL-less: saved per user per brand). */
  view: { dayview: DailyView; board: BoardMode; rank: PacingRank; group: PacingGroup };
  /** The brand this page rendered under — a save from here is pinned to it. */
  brand: string;
}) {
  const [currency, pickCurrency] = useBudgetCurrency();
  const fmt = (usd: number) => formatSpend(usd, currency, rate, { whole: true });
  const fmtCents = (usd: number) => formatSpend(usd, currency, rate);
  const toDisplay = (usd: number) => spendInDisplayCurrency(usd, currency, rate);
  const compact = (usd: number) =>
    currency === "SAR" ? sarCompact(toDisplay(usd)) : usdCompact(usd);
  // A calendar cell is ~40px on a phone: whole units, and SAR bare (the
  // currency switch above it says which one).
  const cell = (usd: number) => {
    const shown = toDisplay(usd);
    const text = shown < 1000 ? int(shown) : intCompact(shown);
    return currency === "SAR" ? text : `$${text}`;
  };
  // The day panel is a table: SAR is printed once in its header, so a cell
  // carries the bare number ("a unit is printed once"); "$" stays on each.
  const num = (usd: number) => (currency === "SAR" ? int(toDisplay(usd)) : fmt(usd));
  const from = monthStartIso(month);
  const to = monthEndIso(month);
  const title = monthLabel(month);
  const planHref = `/budget/plan?month=${month}`;

  const [views, setView] = useRememberedViews(view, VIEW_DEFAULTS);
  const [platforms, setPlatforms] = useState(initialPlatforms);
  const [offPace, setOffPace] = useState(false);
  const togglePlatform = (platform: string) => {
    const next = platforms.includes(platform)
      ? platforms.filter((p) => p !== platform)
      : [...platforms, platform];
    setPlatforms(coversAllPlatforms(next) ? [] : next);
  };
  const filtered = platforms.length > 0;

  const whole = useMemo(
    () =>
      buildRangeModel({ from, to, series, plans, costs, rate, platforms: [], coverage, storeHorizon, today }),
    [from, to, series, plans, costs, rate, coverage, storeHorizon, today],
  );
  const model = useMemo(
    () =>
      filtered
        ? buildRangeModel({ from, to, series, plans, costs, rate, platforms, coverage, storeHorizon, today })
        : whole,
    [filtered, whole, from, to, series, plans, costs, rate, platforms, coverage, storeHorizon, today],
  );
  const attention = useMemo(() => buildAttention(whole, coverage, today), [whole, coverage, today]);
  const grid = useMemo(() => buildDayGrid(model, today), [model, today]);
  const costOn = useCallback(
    (date: string) => round2(model.costs.actual.get(date) ?? model.costs.plan.get(date) ?? 0),
    [model],
  );

  // Opens on today; in a month that isn't running, on its last reported day.
  const [picked, setPicked] = useState<string | null>(initialDay);
  const lastReported = [...grid].reverse().find((c) => c.actual !== null)?.date ?? from;
  const day = picked ?? (today >= from && today <= to ? today : lastReported);
  const detail = useMemo(() => buildDayDetail(model, day, today), [model, day, today]);
  const dayCosts = useMemo(
    () => costsOnDay(costs, day, today, rate, platforms),
    [costs, day, today, rate, platforms],
  );
  const neededPerDay = round2(model.board.platforms.reduce((s, p) => s + (p.neededPerDay ?? 0), 0));

  const rows = useMemo(
    () =>
      sortTrackerPlatforms(
        filterTrackerPlatforms(model.board.platforms, { buckets: [], offPaceOnly: offPace }),
        views.rank as PacingRank,
      ),
    [model.board.platforms, offPace, views.rank],
  );

  const plan = whole.monthPlan;
  const hasPlan = !!plan && (plan.allocations.length > 0 || plan.reserveSpendUsd > 0);
  const hasData = whole.card.spend.bar.actual + whole.card.spend.outside.amount > 0 || whole.card.revenue.bar.actual > 0 || costs.length > 0;

  const dayWords = (c: DayCell): string => {
    const extra = costOn(c.date) > 0 ? `, ${fmt(costOn(c.date))} in extra costs` : "";
    const head = longDate(c.date);
    if (c.unplanned) return `${head}: not planned yet${c.actual ? `, ${fmt(c.actual)} spent` : ""}${extra}`;
    if (c.upcoming) return `${head}: ${fmt(c.plan)} planned${extra}`;
    if (c.state === "not_reported") return `${head}: not reported yet${extra}`;
    if (c.state === "no_plan") return `${head}: ${fmt(c.actual ?? 0)} spent, nothing planned${extra}`;
    return `${head}: ${fmt(c.actual ?? 0)} spent of ${fmt(c.plan)} planned, ${pacingVerdict(c.deviation)}${extra}`;
  };

  if (!hasPlan && !hasData) {
    return (
      <div className="space-y-4">
        <BudgetMonthBar month={month} today={today} />
        <EmptyMonth month={month} seedMonth={seedMonth} canManage={canManage} />
      </div>
    );
  }

  const spendScope = filtered
    ? platforms.length === 1
      ? platformLabel(platforms[0]!)
      : plural(platforms.length, "platform")
    : undefined;
  const brandScope = filtered ? "whole brand" : undefined;

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <BudgetMonthBar month={month} today={today}>
          <PlatformsPill options={ALL_PLATFORMS} selected={platforms} onToggle={togglePlatform} />
          <CurrencyToggle currency={currency} onChange={pickCurrency} />
          {hasPlan && canManage && (
            <>
              <MoveMoneySheet model={whole} month={month} brand={brand} today={today} rate={rate} fmt={fmt} />
              <Link
                href={planHref}
                className="inline-flex items-center gap-1 text-xs text-ink-2 transition-colors hover:text-ink"
              >
                Edit plan
                <ArrowRight className="h-3 w-3" />
              </Link>
            </>
          )}
        </BudgetMonthBar>
        <DayCount model={model} grid={grid} title={title} started={today >= from} />
      </div>

      {!hasPlan && (
        <Callout>
          No plan for {title}, so there is nothing to pace against.
          {canManage && (
            <>
              {" "}
              <Link href={planHref} className="underline hover:text-ink">
                Plan {title}
              </Link>
            </>
          )}
        </Callout>
      )}

      <div className="grid grid-cols-1 gap-3 @2xl/main:grid-cols-3">
        <RangeCard metric="spend" title={title} card={model.card} fmtSpend={fmtCents} scope={spendScope} />
        <RangeCard metric="revenue" title={title} card={whole.card} fmtSpend={fmtCents} scope={brandScope} />
        <RangeCard metric="roas" title={title} card={whole.card} fmtSpend={fmtCents} scope={brandScope} />
      </div>

      <div className="grid gap-4 @4xl/main:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @4xl/main:items-start">
        <div className="min-w-0 space-y-2">
          <SegmentedControl<DailyView>
            ariaLabel="View"
            value={views.dayview as DailyView}
            onChange={(v) => setView("dayview", v)}
            options={[
              { value: "calendar", label: "Calendar" },
              { value: "bars", label: "Bars" },
              { value: "table", label: "Table" },
            ]}
          />
          {views.dayview === "calendar" && (
            <Calendar
              grid={grid}
              day={day}
              onPick={setPicked}
              words={dayWords}
              compact={cell}
              costOn={costOn}
            />
          )}
          {views.dayview === "bars" && (
            <DeviationBars
              grid={grid}
              day={day}
              onPick={setPicked}
              title={title}
              toDisplay={toDisplay}
              fmt={fmt}
              compact={compact}
            />
          )}
          {views.dayview === "table" && (
            <DayTable
              grid={grid}
              day={day}
              onPick={setPicked}
              fmt={fmt}
              fmtCents={fmtCents}
              toDisplay={toDisplay}
              csvName={`budget-daily-${month}-${currency.toLowerCase()}`}
              costOn={costOn}
            />
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <DayPanel
            detail={detail}
            today={today}
            num={num}
            unit={currency === "SAR" ? "SAR" : null}
            fmt={fmt}
            fmtCents={fmtCents}
            monthName={title}
            costs={dayCosts}
            neededPerDay={neededPerDay}
          />
          <AttentionList
            items={attention}
            month={month}
            fmt={fmt}
            canManage={canManage}
            onPlatform={(p) => setPlatforms([p])}
          />
          <LastUploads model={whole} coverage={coverage} storeHorizon={storeHorizon} />
        </div>
      </div>

      <PacingBoard
        from={from}
        to={to}
        title={title}
        rows={rows}
        totalRows={model.board.platforms.length}
        unplanned={model.unplanned}
        counts={trackerCounts(model.board.platforms)}
        board={views.board as BoardMode}
        rank={views.rank as PacingRank}
        group={views.group as PacingGroup}
        offPace={offPace}
        onBoard={(v) => setView("board", v)}
        onRank={(v) => setView("rank", v)}
        onGroup={(v) => setView("group", v)}
        onBehind={() => setOffPace((v) => !v)}
        reserve={whole.reserve}
        costs={model.costs}
        fmt={fmt}
        fmtCents={fmtCents}
        toDisplay={toDisplay}
        currency={currency}
        planMonth={month}
        canManage={canManage}
      />
    </div>
  );
}

/** "Day 13 of 30 · 12 days reported · 2 over · 1 under". */
function DayCount({
  model,
  grid,
  title,
  started,
}: {
  model: RangeModel;
  grid: DayCell[];
  title: string;
  /** The month has begun (today is on or after its first day). */
  started: boolean;
}) {
  const judged = grid.filter((c) => c.state === "judged");
  const strong = (c: DayCell) => isStrongTone(pacingTone(c.deviation));
  const over = judged.filter((c) => strong(c) && (c.deviation ?? 0) > 0).length;
  const under = judged.filter((c) => strong(c) && (c.deviation ?? 0) < 0).length;
  const { state, through } = model.card.spend;
  if (state === "future") {
    return (
      <p className="text-xs text-ink-2">
        {started ? `No data for ${title} yet` : `${title} hasn’t started`}
      </p>
    );
  }
  return (
    <p className="text-xs text-ink-2">
      {state === "final" ? (
        "Final"
      ) : (
        <>
          Day{" "}
          <span className="tabular-nums">
            {through ? isoDaysBetween(model.from, through).length : 0}
          </span>{" "}
          of <span className="tabular-nums">{grid.length}</span>
        </>
      )}
      {judged.length > 0 && (
        <>
          {" · "}
          <span className={cn("tabular-nums", over > 0 && "text-ahead")}>{over}</span> days over
          {" · "}
          <span className={cn("tabular-nums", under > 0 && "text-behind")}>{under}</span> under
        </>
      )}
      <InfoTip label="How a day is judged" className="ml-1.5 align-middle">
        Each day is compared with the ad money the plan gives it, counting only the platforms that
        have uploaded it. Over or under means more than 15% off. Extra costs are shown beside a
        day, never in its pace.
      </InfoTip>
    </p>
  );
}

/** Each platform's last uploaded day, and the store's. */
function LastUploads({
  model,
  coverage,
  storeHorizon,
}: {
  model: RangeModel;
  coverage: PlatformCoverage;
  storeHorizon: string | null;
}) {
  const row = "flex items-center justify-between gap-3 text-xs";
  const date = (iso: string | null | undefined) =>
    iso ? (
      <span className="tabular-nums text-ink">{monthDay(iso)}</span>
    ) : (
      <span className="text-ink-3">nothing yet</span>
    );
  return (
    <section className={panelClass({ padding: "sm" })} aria-labelledby="last-uploads">
      <h2 id="last-uploads" className="text-sm font-medium text-ink">
        Data through
      </h2>
      <ul className="mt-2 space-y-1.5 text-ink-2">
        {model.platformKeys.map((p) => (
          <li key={p} className={row}>
            <span className="inline-flex items-center gap-1.5">
              <PlatformLogo platform={p} />
              {platformLabel(p)}
            </span>
            {date(coverage[p])}
          </li>
        ))}
        <li className={row}>
          <span>Store</span>
          {date(storeHorizon)}
        </li>
      </ul>
    </section>
  );
}

function EmptyMonth({
  month,
  seedMonth,
  canManage,
}: {
  month: string;
  seedMonth: string | null;
  canManage: boolean;
}) {
  const planHref = `/budget/plan?month=${month}`;
  return (
    <EmptyState
      title="No plan for this month yet."
      hint={
        <>
          {canManage ? (
            seedMonth ? (
              <p className="mt-1">
                {monthLabel(seedMonth)} has one — carry it over, or plan this month from scratch.
              </p>
            ) : (
              <p className="mt-1">
                Head to the{" "}
                <Link href={planHref} className="underline hover:text-ink">
                  Plan page
                </Link>{" "}
                to add allocations.
              </p>
            )
          ) : (
            <p className="mt-1">Ask someone with budget access to add a plan.</p>
          )}
        </>
      }
      action={
        canManage && seedMonth ? (
          <>
            <Button asChild size="sm">
              <Link href={planHref}>Plan {monthLabel(month)}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/budget?month=${seedMonth}`}>See {monthLabel(seedMonth)}</Link>
            </Button>
          </>
        ) : undefined
      }
    />
  );
}
