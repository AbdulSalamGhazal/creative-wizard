"use client";

import { CircleDollarSign } from "lucide-react";
import { PaceBar, Verdict, anchorWords, toneText } from "@/components/budget/budget-shared";
import { DoorLink } from "@/components/overview/metric-card";
import { panelClass } from "@/components/ui/panel";
import { pacingDeviation, pacingTone, variancePct, type PacingTone, type TrackerBar } from "@/lib/budget";
import type { RangeCardData } from "@/lib/budget-range";
import { plural, roas as fmtRoas, sar0, sarCompact, signedPct, usd0 } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * On plan or not (list 6.4): spend, revenue and ROAS against Budget's plan.
 * Every figure is `RangeCardData`, the one Budget · Daily states; nothing is
 * worked out here but how it is laid out.
 */
export function HomePlan({ title, card, href }: { title: string; card: RangeCardData; href: string }) {
  const planned = card.spend.bar.plan > 0 || card.revenue.bar.plan > 0 || card.roas.target !== null;
  return (
    <section className={cn(panelClass(), "flex min-w-0 flex-col")} aria-labelledby="home-plan">
      <header className="mb-4 flex items-center gap-2.5">
        <span
          aria-hidden
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-module-soft-2 text-module-ink"
        >
          <CircleDollarSign className="h-[18px] w-[18px]" />
        </span>
        <h2 id="home-plan" className="text-base font-bold tracking-tight text-ink">
          On plan?
        </h2>
        <span className="min-w-0 truncate text-[13px] text-ink-2">{title}</span>
        <DoorLink href={href} label="Budget" className="ml-auto shrink-0" />
      </header>
      {planned ? (
        <div className="divide-y divide-line [&>*:not(:first-child)]:pt-3 [&>*:not(:last-child)]:pb-3">
          <MoneyRow label="Spend" side={card.spend} fmt={usd0} title={title} />
          <MoneyRow label="Revenue" side={card.revenue} fmt={sar0} short={sarCompact} title={title} />
          <RoasRow roas={card.roas} title={title} />
        </div>
      ) : (
        <p className="text-sm text-ink-2">No plan for these dates.</p>
      )}
    </section>
  );
}

function Row({
  label,
  verdict,
  value,
  of,
  children,
  notes,
}: {
  label: string;
  verdict?: React.ReactNode;
  value: string;
  of?: React.ReactNode;
  children?: React.ReactNode;
  notes?: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-label text-ink-2">{label}</span>
        {verdict}
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-display text-xl leading-tight tabular-nums text-ink">{value}</span>
        {of && <span className="text-[13px] tabular-nums text-ink-2">{of}</span>}
      </div>
      {children && <div className="mt-2">{children}</div>}
      {notes && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-2">{notes}</div>}
    </div>
  );
}

const Fact = ({ word, children }: { word: string; children: React.ReactNode }) => (
  <span>
    {word} <span className="font-semibold tabular-nums text-ink">{children}</span>
  </span>
);

/** Any deviation in its direction's own colour: Home's accent is a grey, so a mild one read as none. */
function barTone(deviation: number | null): PacingTone {
  const tone = pacingTone(deviation);
  return tone.direction === "muted" ? tone : { ...tone, strength: "strong" };
}

/** Where this pace lands, and how far that is from the whole plan. */
function Projected({ value, plan, fmt }: { value: number; plan: number; fmt: (v: number) => string }) {
  const off = variancePct(value, plan);
  return (
    <Fact word="Projected">
      {fmt(value)}{" "}
      {off !== null && <span className={toneText(pacingTone(off), "text-ink-2")}>({signedPct(off, 0)})</span>}
    </Fact>
  );
}

function MoneyRow({
  label,
  side,
  fmt,
  short = fmt,
  title,
}: {
  label: string;
  side: RangeCardData["spend"];
  fmt: (v: number) => string;
  /** The figures under the bar; the bar's own label keeps them exact. */
  short?: (v: number) => string;
  title: string;
}) {
  const { bar, state, unplanned, outside } = side;
  const left =
    outside.days > 0 ? (
      <span>
        {outside.amount > 0 && <>{fmt(outside.amount)} more on </>}
        {plural(outside.days, "day")} not planned yet
      </span>
    ) : null;
  if (bar.plan <= 0) return <Row label={label} value={fmt(bar.actual)} of="no plan" notes={left} />;
  if (state === "future") {
    return (
      <Row label={label} value={fmt(bar.plan)} of="planned" notes={left}>
        <PaceBar bar={bar} fmt={fmt} name={label} anchor="when it starts" />
      </Row>
    );
  }
  // Part of the range has actuals and no plan: nothing to pace the whole against.
  const judged = unplanned.months === 0;
  return (
    <Row
      label={label}
      verdict={judged && <Verdict bar={bar} fmt={fmt} />}
      value={fmt(bar.actual)}
      of={`of ${fmt(bar.plan)}`}
      notes={
        <>
          {!judged ? (
            <span>
              {fmt(unplanned.amount)} of it fell in {plural(unplanned.months, "month")} with no plan
            </span>
          ) : state === "live" ? (
            <>
              <Fact word="Expected by now">{short(bar.planToDate)}</Fact>
              {side.projected !== null && <Projected value={side.projected} plan={bar.plan} fmt={short} />}
            </>
          ) : (
            <span>Final for {title}</span>
          )}
          {left}
        </>
      }
    >
      <PaceBar
        bar={bar}
        fmt={fmt}
        name={label}
        tone={barTone(bar.deviation)}
        projection={state === "live" ? side.projected : null}
        anchor={anchorWords(side.through, side.lastData)}
      />
    </Row>
  );
}

/** A ratio against a target: the tick is the plan's ROAS to date, `whole` the range's own. */
function RoasRow({ roas: r, title }: { roas: RangeCardData["roas"]; title: string }) {
  if (r.target === null) return null;
  const whole = r.rangeTarget ?? r.target;
  const bar: TrackerBar = {
    key: "roas",
    label: "ROAS",
    plan: whole,
    actual: r.actual ?? 0,
    planToDate: r.target,
    delta: (r.actual ?? 0) - r.target,
    deviation: r.actual === null ? null : pacingDeviation(r.actual, r.target),
  };
  const scale = Math.max(bar.actual, r.target, whole, r.projected ?? 0) * 1.15;
  if (r.state === "future") {
    return (
      <Row label="ROAS" value={fmtRoas(whole)} of="on plan">
        <PaceBar bar={bar} fmt={fmtRoas} name="ROAS" scale={scale} anchor="when it starts" />
      </Row>
    );
  }
  const live = r.state === "live";
  return (
    <Row
      label="ROAS"
      verdict={<Verdict bar={bar} fmt={fmtRoas} variant="target" />}
      value={fmtRoas(r.actual)}
      of={`plan ${fmtRoas(whole)}`}
      notes={
        live ? (
          <>
            {/* Named only when it reads differently from the whole range's. */}
            {fmtRoas(r.target) !== fmtRoas(whole) && <Fact word="On plan so far">{fmtRoas(r.target)}</Fact>}
            {r.projected !== null && <Projected value={r.projected} plan={whole} fmt={fmtRoas} />}
          </>
        ) : (
          <span>Final for {title}</span>
        )
      }
    >
      <PaceBar
        bar={bar}
        fmt={fmtRoas}
        name="ROAS"
        scale={scale}
        tone={barTone(bar.deviation)}
        projection={live ? r.projected : null}
        anchor={anchorWords(r.through, r.lastData)}
      />
    </Row>
  );
}
