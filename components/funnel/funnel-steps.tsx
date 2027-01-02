"use client";

import { useMemo, useState } from "react";
import { DeltaBadge } from "@/components/kpi/delta-badge";
import { ExplainSign } from "@/components/explain/explain";
import { InfoTip } from "@/components/ui/info-tip";
import { PlatformName } from "@/components/platform/platform-logo";
import { panelClass } from "@/components/ui/panel";
import { FunnelStepChart, type StepPoint } from "@/components/funnel/funnel-step-chart";
import { ChangeText } from "@/components/funnel/change-text";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { dayRange, int, plural, ratePct, roas, usd, usd0 } from "@/lib/format";
import { computeDelta } from "@/lib/period";
import {
  FUNNEL_RATE_LABEL,
  FUNNEL_STAGE_LABEL,
  drawnStages,
  stepRate,
  stepRateKey,
  type FunnelFall,
  type FunnelStageKey,
} from "@/lib/funnel-drop";
import {
  daysOf,
  inRange,
  notReporting,
  stageCost,
  stepCounts,
  stepKey,
  stepsOf,
  sumDays,
  type FunnelDayRow,
  type FunnelRange,
  type FunnelStep,
  type FunnelSum,
  type StepBlame,
} from "@/lib/funnel-days";
import { cn } from "@/lib/utils";

const split = (key: string) => key.split(">") as [FunnelStageKey, FunnelStageKey];
const nameOf = (from: FunnelStageKey, to: FunnelStageKey) =>
  `${FUNNEL_STAGE_LABEL[from]} → ${FUNNEL_STAGE_LABEL[to]}`;
const rateName = (from: FunnelStageKey, to: FunnelStageKey) => {
  const k = stepRateKey(from, to);
  return k ? FUNNEL_RATE_LABEL[k] : "Rate";
};
/** LP view to purchase: the whole lower funnel as one rate, offered in the
 *  chart beside the steps it spans. */
const LP_TO_SALE = stepKey("landingPageViews", "conversions");

/**
 * The Funnel page above its tables (approach A, "Step by step"): how big each
 * stage is, then every step drawn against the step BEFORE it — the whole bar is
 * the people who arrived, the solid part is who went on — and the chosen
 * step's rate day by day. Against the top of the funnel the lower steps were
 * slivers nobody could compare; against the step before, each one is readable.
 */
export function FunnelSteps({
  rows,
  now,
  range,
  listed: shown,
  compare,
  current,
  previous,
  fall,
  blame,
  missed,
}: {
  /** Every day read: the range, its comparison and the chart's own days. */
  rows: readonly FunnelDayRow[];
  /** The range's own rows: who reports each step. */
  now: readonly FunnelDayRow[];
  range: FunnelRange;
  /** The days the chart draws. */
  listed: FunnelRange & { same: boolean };
  compare: FunnelRange | null;
  current: FunnelSum;
  /** NULL when nothing is compared, or those dates hold no results. */
  previous: FunnelSum | null;
  fall: FunnelFall | null;
  blame: StepBlame | null;
  /** About how many conversions the fall cost. */
  missed: number | null;
}) {
  const stages = drawnStages(current);
  const steps = stepsOf(current, stages);
  const fallKey = fall && stepKey(fall.from, fall.to);
  const [picked, setPicked] = useState<string | null>(null);
  const choices = steps.map((s) => s.key);
  if (!choices.includes(LP_TO_SALE) && current.cvr !== null) choices.push(LP_TO_SALE);
  // Opens on the step that fell; a step the new dates no longer draw lets go.
  const step =
    picked && choices.includes(picked) ? picked : (fallKey ?? choices[2] ?? choices[0]!);
  const [from, to] = split(step);
  const against = compare && previous ? dayRange(compare.from, compare.to) : null;

  const points = useMemo<StepPoint[]>(() => {
    const at = (date: string) => sumDays(inRange(rows, { from: date, to: date }));
    const before = compare && shown.same ? daysOf(compare) : [];
    return daysOf(shown).map((date, i) => {
      const t = at(date);
      const beforeDate = before[i] ?? null;
      const b = beforeDate ? at(beforeDate) : null;
      return {
        date,
        rate: t && stepRate(t, from, to),
        arrived: t && stepCounts(t, from, to).arrived,
        beforeDate,
        beforeRate: b && stepRate(b, from, to),
        beforeArrived: b && stepCounts(b, from, to).arrived,
      };
    });
  }, [rows, shown, compare, from, to]);

  return (
    <>
      <Scale stages={stages} current={current} previous={previous} against={against} />
      <div className="grid grid-cols-1 gap-4 @min-[90rem]/main:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]">
        <section className={cn(panelClass(), "@container min-w-0")}>
          <Headline current={current} fall={fall} blame={blame} missed={missed} against={against} />
          <div
            className="mt-4 hidden grid-cols-[12.5rem_minmax(0,1fr)_4.5rem_5.5rem_5.5rem] gap-4 px-3 pb-1 text-label text-ink-2 @2xl:grid"
            aria-hidden
          >
            <span>Step</span>
            <span>Who went on, out of who arrived</span>
            <span className="text-right">Went on</span>
            <span className="text-right">{previous ? "Change" : ""}</span>
            <span className="text-right">Left here</span>
          </div>
          <div className="mt-3 grid gap-1 @2xl:mt-0">
            {steps.map((s) => (
              <StepRow
                key={s.key}
                step={s}
                partial={partialNote(s, now, current)}
                before={previous && stepRate(previous, s.from, s.to)}
                fell={s.key === fallKey}
                on={s.key === step}
                onPick={() => setPicked(s.key)}
              />
            ))}
          </div>
          {against && (
            <p className="mt-3 flex items-center gap-1.5 px-3 text-xs font-medium text-ink-2">
              <span className="h-3.5 border-l-2 border-dashed border-ink" aria-hidden />
              {against}
            </p>
          )}
        </section>
        <div className="min-w-0">
          <FunnelStepChart
            points={points}
            step={step}
            options={choices.map((key) => ({ value: key, label: rateName(...split(key)) }))}
            onStep={setPicked}
            rateLabel={rateName(from, to)}
            arrivedLabel={FUNNEL_STAGE_LABEL[from]}
            nowLabel={dayRange(shown.from, shown.to)}
            beforeLabel={shown.same ? against : null}
            shade={shown.same ? null : range}
            against={!shown.same && previous ? compare : null}
          />
        </div>
      </div>
    </>
  );
}

/** Why a step's two counts are smaller than the stages above; NULL when they aren't. */
function partialNote(
  s: FunnelStep,
  now: readonly FunnelDayRow[],
  current: FunnelSum,
): string | null {
  const out = notReporting(now, s.from, s.to).map((p) => PLATFORM_LABEL[p as PlatformKey] ?? p);
  if (out.length > 0)
    return `${out.join(" and ")} ${out.length > 1 ? "do" : "does"} not report this step, so ${out.length > 1 ? "they are" : "it is"} left out of both sides.`;
  if (s.arrived >= current[s.from] && s.wentOn >= current[s.to]) return null;
  return "Some uploads do not carry this step. Only the results that have both counts are in this rate.";
}

/** How many people each stage held, and what one of them cost. Days with
 *  results differ between the two sides: every count is per day. */
function Scale({
  stages,
  current,
  previous,
  against,
}: {
  stages: readonly FunnelStageKey[];
  current: FunnelSum;
  previous: FunnelSum | null;
  against: string | null;
}) {
  const perDay = previous !== null && previous.days !== current.days;
  const a = perDay ? current.days : 1;
  const b = perDay ? previous.days : 1;
  const cell = (
    label: string,
    value: string,
    change: React.ReactNode,
    sub?: string,
  ) => (
    <div key={label} className="min-w-0 border-line @3xl/main:border-l @3xl/main:px-4 @3xl/main:first:border-l-0 @3xl/main:first:pl-0">
      <div className="text-label text-ink-2">{label}</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className="text-xl font-bold tracking-tight tabular-nums text-ink">
          {value}
          {perDay && <span className="ml-1 text-xs font-medium tracking-normal text-ink-2">a day</span>}
        </span>
        {change}
      </div>
      {sub && <div className="mt-0.5 text-xs tabular-nums text-ink-2">{sub}</div>}
    </div>
  );
  const cost = (k: FunnelStageKey): string => {
    if (k === "impressions") return `${usd(current.cpm)} CPM`;
    const each = usd(stageCost(current, k));
    return k === "clicks" ? `${each} CPC` : k === "conversions" ? `${each} CPA` : `${each} each`;
  };
  return (
    <section
      aria-label="Spend and people at each stage"
      className={cn(
        panelClass(),
        "grid grid-cols-2 gap-x-4 gap-y-4 @xl/main:grid-cols-4 @3xl/main:grid-flow-col @3xl/main:auto-cols-fr @3xl/main:grid-cols-none @3xl/main:gap-x-0",
      )}
    >
      {cell(
        "Spend",
        usd0(current.spend / a),
        // More spend is neither good nor bad, so its change carries no colour.
        previous && <ChangeText now={current.spend / a} before={previous.spend / b} tone="flat" />,
        `${roas(current.roas)} ROAS`,
      )}
      {stages.map((k) =>
        cell(
          FUNNEL_STAGE_LABEL[k],
          int(Math.round(current[k] / a)),
          previous && (
            <DeltaBadge
              delta={computeDelta(current[k] / a, previous[k] / b)}
              vs={`against ${against}: ${int(Math.round(previous[k] / b))}${perDay ? " a day" : ""}`}
            />
          ),
          cost(k),
        ),
      )}
    </section>
  );
}

/** The one thing to take away, in a sentence. */
function Headline({
  current,
  fall,
  blame,
  missed,
  against,
}: {
  current: FunnelSum;
  fall: FunnelFall | null;
  blame: StepBlame | null;
  missed: number | null;
  against: string | null;
}) {
  const sign = <ExplainSign k="ads.funnelTiles" className="ml-1.5" />;
  if (!against)
    return (
      <>
        <h2 className="text-lg font-bold tracking-tight text-ink">
          {int(current.impressions)} impressions became {int(current.conversions)} conversions
          {sign}
        </h2>
        {current.cvr !== null && (
          <p className="mt-0.5 text-sm text-ink-2">{ratePct(current.cvr)} of LP views bought</p>
        )}
      </>
    );
  if (!fall)
    return (
      <>
        <h2 className="text-lg font-bold tracking-tight text-ink">
          No step fell against {against}
          {sign}
        </h2>
        <p className="mt-0.5 text-sm text-ink-2">Every step is within 3% of it, or better.</p>
      </>
    );
  return (
    <>
      <h2 className="text-lg font-bold tracking-tight tabular-nums text-ink">
        <span className="text-behind">{nameOf(fall.from, fall.to)}</span> fell the most:{" "}
        {ratePct(fall.before)} to {ratePct(fall.now)}
        {sign}
      </h2>
      {(blame || missed) && (
        <p className="mt-0.5 text-sm tabular-nums text-ink-2">
          {blame && (
            <>
              Mostly <PlatformName platform={blame.platform} className="ml-1" />, {ratePct(blame.before)} to{" "}
              {ratePct(blame.now)}.{" "}
            </>
          )}
          {missed && <>At the old rate: about {plural(missed, "more conversion")}.</>}
        </p>
      )}
    </>
  );
}

function StepRow({
  step,
  partial,
  before,
  fell,
  on,
  onPick,
}: {
  step: FunnelStep;
  partial: string | null;
  before: number | null;
  fell: boolean;
  on: boolean;
  onPick: () => void;
}) {
  const width = Math.min(100, (step.rate ?? 0) * 100);
  const inside = width > 60;
  // More went on than arrived: two platforms' gaps, not people. No loss to name.
  const left = step.arrived >= step.wentOn ? step.arrived - step.wentOn : null;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onPick}
        aria-pressed={on}
        className={cn(
          "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-md px-3 py-2.5 text-left transition-colors @2xl:grid-cols-[12.5rem_minmax(0,1fr)_4.5rem_5.5rem_5.5rem] @2xl:gap-4",
          fell ? "bg-behind/10" : on ? "bg-module-soft" : "hover:bg-surface-2",
          on && (fell ? "ring-2 ring-inset ring-behind/60" : "ring-2 ring-inset ring-module/40"),
        )}
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">{nameOf(step.from, step.to)}</span>
          <span className="block text-xs text-ink-2">
            {rateName(step.from, step.to)}
            {partial && <span className="inline-block w-6" aria-hidden />}
          </span>
        </span>
        <span className="relative col-span-2 row-start-2 block h-7 rounded-sm bg-surface-3 @2xl:col-span-1 @2xl:row-start-auto">
          <span
            className={cn("absolute inset-y-0 left-0 rounded-sm", fell ? "bg-behind" : "bg-primary")}
            style={{ width: `${width}%`, minWidth: step.wentOn > 0 ? 4 : 0 }}
          />
          {before !== null && (
            <span
              className="absolute -inset-y-1 border-l-2 border-dashed border-ink"
              style={{ left: `${Math.min(99.6, before * 100)}%` }}
              aria-hidden
            />
          )}
          <span
            className={cn(
              "absolute top-1/2 -translate-y-1/2 text-xs font-semibold tabular-nums",
              inside
                ? cn("left-2.5", fell ? "text-on-fill-strong" : "text-on-module")
                : "right-2 rounded-full bg-surface px-2 py-0.5 text-ink",
            )}
          >
            {int(step.wentOn)} of {int(step.arrived)}
          </span>
        </span>
        <span className="text-right text-xl font-bold tracking-tight tabular-nums text-ink">
          {ratePct(step.rate)}
        </span>
        <span className="col-start-2 row-start-3 text-right @2xl:col-start-auto @2xl:row-start-auto">
          {before !== null && (
            <>
              <ChangeText now={step.rate} before={before} tone={fell ? "fell" : "rate"} className="text-sm" />
              <span className="block text-xs tabular-nums text-ink-2">was {ratePct(before)}</span>
            </>
          )}
        </span>
        <span className="col-start-1 row-start-3 text-sm font-semibold tabular-nums text-ink @2xl:col-start-auto @2xl:row-start-auto @2xl:text-right">
          {left === null ? "—" : `−${int(left)}`}
          <span className="text-xs font-medium text-ink-2 @2xl:sr-only"> left here</span>
        </span>
      </button>
      {/* Beside the row's button, never inside it: a button holds no button. */}
      {partial && (
        <InfoTip label={`Who is in ${rateName(step.from, step.to)}`} className="absolute left-[4.75rem] top-[1.9rem]">
          {partial}
        </InfoTip>
      )}
    </div>
  );
}
