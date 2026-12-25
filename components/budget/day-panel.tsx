"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { panelClass } from "@/components/ui/panel";
import { int, longDate, monthDay, roas as fmtRoas, signedPct } from "@/lib/format";
import { addDays } from "@/lib/period";
import { cn } from "@/lib/utils";
import { pacingTone, type TrackerBar } from "@/lib/budget";
import type { DayCost } from "@/lib/budget-costs";
import type { DayDetail } from "@/lib/budget-daily";
import { CARD_TITLE, FactTile, PaceBar, platformLabel, toneText } from "@/components/budget/budget-shared";

/**
 * "+$110 (+55%)" in the direction colour, the word kept for a screen reader.
 * Daily's own reading of a day's miss: unlike the pace board's `Verdict` it
 * always prints the figure (a day has no "on track" to round to).
 */
export function Delta({
  delta,
  deviation,
  fmt,
  className,
  stack,
}: {
  delta: number | null;
  deviation: number | null;
  fmt: (usd: number) => string;
  className?: string;
  /**
   * Inside the day panel (`@container/day`): while the panel is narrow the
   * percentage sits UNDER the amount, so the name column keeps its width.
   */
  stack?: boolean;
}) {
  if (delta === null) return <span className={cn("text-ink-3", className)}>—</span>;
  const tone = pacingTone(deviation);
  if (stack) {
    const paren = "hidden @sm/day:inline";
    return (
      <span
        className={cn(
          "inline-flex flex-col items-end tabular-nums @sm/day:flex-row @sm/day:items-baseline @sm/day:gap-1",
          toneText(tone, "text-ink-2"),
          className,
        )}
      >
        {tone.direction !== "muted" && <span className="sr-only">{tone.direction} </span>}
        <span>
          {delta > 0 ? "+" : delta < 0 ? "−" : ""}
          {fmt(Math.abs(delta))}
        </span>
        {deviation !== null && Number.isFinite(deviation) && (
          <span>
            <span className={paren}>(</span>
            {signedPct(deviation, 0)}
            <span className={paren}>)</span>
          </span>
        )}
      </span>
    );
  }
  return (
    <span className={cn("tabular-nums", toneText(tone, "text-ink-2"), className)}>
      {tone.direction !== "muted" && <span className="sr-only">{tone.direction} </span>}
      {delta > 0 ? "+" : delta < 0 ? "−" : ""}
      {fmt(Math.abs(delta))}
      {deviation !== null && Number.isFinite(deviation) && ` (${signedPct(deviation, 0)})`}
    </span>
  );
}

/**
 * A day's plan against its spend as the house `PaceBar`: the track is the
 * plan, the fill what was spent, the tick the plan's end — so a fill past the
 * tick is overspend. `actual` null = nothing to draw yet (the day is still
 * ahead, or the platform hasn't uploaded it): the track alone.
 */
function dayBar(
  label: string,
  plan: number,
  actual: number | null,
  deviation: number | null,
  fmt: (usd: number) => string,
): { bar: TrackerBar; words: string } {
  const spent = actual ?? 0;
  return {
    bar: {
      key: label,
      label,
      plan,
      actual: spent,
      planToDate: plan,
      delta: spent - plan,
      deviation: actual === null ? null : deviation,
    },
    words:
      actual === null
        ? `${label}: ${fmt(plan)} planned`
        : plan > 0
          ? `${label}: ${fmt(spent)} spent of ${fmt(plan)} planned`
          : `${label}: ${fmt(spent)} spent, nothing planned`,
  };
}

const DASH = <span className="text-ink-3">—</span>;
/**
 * The rule that hangs a platform's stages (and its results) off its dot. On
 * the CELL, so it runs the row's full height when a neighbour wraps to two
 * lines; 19px = the cell's 16px inset + the dot's centre.
 */
const STAGE_RULE =
  "relative pl-4 before:absolute before:inset-y-0 before:left-[19px] before:border-l before:border-line-2";

/**
 * The day beside Daily's calendar (rebuilt 2026-12-06): the day's three figures, then
 * ONE table — Planned · Spent · vs plan — for each platform (by volume) and each of its
 * stages, so the columns are named once and the only percentage is over or
 * under plan. A day still to be spent (today before its upload, or later) is
 * the same table with the Planned column alone; Spent and vs plan arrive with
 * the upload.
 *
 * A hand-rolled `<table>` on purpose (named in `table-columns-coverage.test`):
 * its rows are GROUPED — a platform, its bar, its stages, its results — which
 * the flat `DataTable` has no shape for, and there is nothing to sort or hide.
 */
export function DayPanel({
  detail,
  today,
  num,
  unit,
  fmt,
  fmtCents,
  monthName,
  costs,
  neededPerDay,
  from,
  to,
  onPick,
}: {
  detail: DayDetail;
  today: string;
  /** A table cell's amount — the unit dropped when the header prints it. */
  num: (usd: number) => string;
  /** The unit the header prints once (SAR); null when each amount carries its own ($). */
  unit: string | null;
  /** An amount with its unit, for a bar's spoken label. */
  fmt: (usd: number) => string;
  fmtCents: (usd: number) => string;
  monthName: string;
  /** The day's extra costs. */
  costs: readonly DayCost[];
  /** What each day left must spend to land on the plan (0 = nothing left to pace). */
  neededPerDay: number;
  /** The month's first and last day: where the day steppers stop. */
  from: string;
  to: string;
  onPick: (date: string) => void;
}) {
  const { cell, platforms, toDate } = detail;
  // Something was reported → compare; nothing yet → the plan alone.
  const compare = cell.actual !== null;
  const cols = compare ? 4 : 2;
  // One scale for every platform's bar: the longest is the biggest platform.
  const scale = Math.max(0, ...platforms.map((p) => Math.max(p.plan, p.reported ? p.actual : 0)));
  const dayOfMonth = Number(cell.date.slice(8));
  const monthToDate =
    dayOfMonth === 1
      ? monthDay(cell.date)
      : `${monthDay(`${cell.date.slice(0, 8)}01`)}–${dayOfMonth}`;
  const total = dayBar("Total", cell.plan, cell.actual, cell.deviation, fmt);

  const th = "pl-3 text-right font-normal";
  const td = "pl-3 text-right";
  const last = "pr-4";

  return (
    <section
      className={cn(panelClass({ padding: "none" }), "@container/day")}
      aria-live="polite"
      aria-label={`Day detail, ${longDate(cell.date)}`}
    >
      <header className="px-4 pt-4">
        <div className="flex items-center gap-2">
          <h2 className={cn(CARD_TITLE, "flex flex-wrap items-center gap-x-2 gap-y-1")}>
            {longDate(cell.date)}
            {cell.date === today && <Chip tone="brand">Today</Chip>}
          </h2>
          <span className="ml-auto flex shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              aria-label="Previous day"
              disabled={cell.date <= from}
              onClick={() => onPick(addDays(cell.date, -1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full"
              aria-label="Next day"
              disabled={cell.date >= to}
              onClick={() => onPick(addDays(cell.date, 1))}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </span>
        </div>
        {cell.unplanned && <p className="mt-0.5 text-xs text-ink-2">Not planned yet</p>}
        {!compare && !cell.upcoming && !cell.unplanned && <p className="mt-0.5 text-xs text-ink-2">Not reported yet</p>}
        {cell.reporting > 0 && cell.reporting < cell.platforms && (
          <p className="mt-0.5 text-xs text-ink-2">
            <span className="tabular-nums">{cell.reporting}</span> of{" "}
            <span className="tabular-nums">{cell.platforms}</span> platforms have reported this day
          </p>
        )}
      </header>

      {platforms.length === 0 && costs.length === 0 ? (
        <p className="px-4 py-6 text-sm text-ink-2">Nothing planned or spent on this day.</p>
      ) : (
        <>
        {compare && (
          <div className="mt-3 space-y-3 px-4">
            <div className="grid grid-cols-3 gap-2">
              <FactTile label={costs.length > 0 ? "Ads planned" : "Planned"}>
                {cell.plan > 0 ? fmt(cell.plan) : DASH}
              </FactTile>
              <FactTile label={costs.length > 0 ? "Ads spent" : "Spent"}>{fmt(cell.actual ?? 0)}</FactTile>
              <FactTile label="vs plan">
                {cell.state === "judged" ? (
                  <Delta stack delta={cell.delta} deviation={cell.deviation} fmt={fmt} className="!flex-col !items-start !gap-0" />
                ) : (
                  <span className="text-xs font-normal text-ink-2">no plan</span>
                )}
              </FactTile>
            </div>
            {cell.plan > 0 && (
              <PaceBar
                bar={total.bar}
                words={total.words}
                fmt={fmt}
                name="Total"
                scale={Math.max(cell.plan, cell.actual ?? 0)}
                trackToPlan
              />
            )}
          </div>
        )}
        <table className="mt-2 w-full border-collapse text-sm tabular-nums [&_td]:align-baseline [&_th]:align-baseline">
          <thead>
            <tr className="text-xs text-ink-2">
              <th scope="col" className="w-full pl-4 pt-2 text-left font-normal">
                {unit ?? <span className="sr-only">Platform</span>}
              </th>
              <th scope="col" className={cn(th, "pt-2", !compare && last)}>
                Planned
              </th>
              {compare && (
                <>
                  <th scope="col" className={cn(th, "pt-2")}>
                    Spent
                  </th>
                  <th scope="col" className={cn(th, "whitespace-nowrap pt-2", last)}>
                    vs plan
                  </th>
                </>
              )}
            </tr>
          </thead>

          {!compare && (
            <tbody>
              <tr className="text-base font-bold text-ink">
                <th scope="row" className="pb-3 pl-4 pt-1 text-left font-bold">
                  {costs.length > 0 ? "Ads" : "Total"}
                </th>
                <td className={cn(td, last, "pb-3 pt-1")}>{cell.plan > 0 ? num(cell.plan) : DASH}</td>
              </tr>
            </tbody>
          )}

          {platforms.map((p) => {
            const spent = compare && p.reported;
            const name = platformLabel(p.platform);
            const { bar, words } = dayBar(name, p.plan, spent ? p.actual : null, p.deviation, fmt);
            return (
              <tbody key={p.platform} className="border-t border-line">
                <tr className="text-ink">
                  <th scope="row" className="w-full max-w-0 pl-4 pt-2.5 text-left font-semibold">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <PlatformLogo platform={p.platform} />
                      <span className="min-w-0 truncate">{name}</span>
                    </span>
                  </th>
                  <td className={cn(td, "pt-2.5", !compare && last)}>{p.plan > 0 ? num(p.plan) : DASH}</td>
                  {compare &&
                    (p.reported ? (
                      <>
                        <td className={cn(td, "pt-2.5")}>{num(p.actual)}</td>
                        <td className={cn(td, "whitespace-nowrap pt-2.5", last)}>
                          {p.plan > 0 ? (
                            <Delta stack delta={p.delta} deviation={p.deviation} fmt={num} className="text-xs" />
                          ) : (
                            <span className="text-xs text-ink-2">no plan</span>
                          )}
                        </td>
                      </>
                    ) : (
                      <td colSpan={2} className={cn(td, "whitespace-nowrap pt-2.5 text-xs text-ink-2", last)}>
                        not uploaded yet
                      </td>
                    ))}
                </tr>
                {(p.plan > 0 || spent) && (
                  <tr>
                    <td colSpan={cols} className="px-4 pb-1.5 pt-2">
                      <PaceBar bar={bar} words={words} fmt={fmt} name={name} scale={scale} trackToPlan />
                    </td>
                  </tr>
                )}
                {p.buckets.map((b) => (
                  <tr key={b.objective} className="text-xs text-ink">
                    <th scope="row" className={cn(STAGE_RULE, "w-full max-w-0 text-left font-normal text-ink-2")}>
                      <span className="block truncate py-0.5 pl-4">{b.objective}</span>
                    </th>
                    <td className={cn(td, !compare && last)}>{b.plan > 0 ? num(b.plan) : DASH}</td>
                    {compare &&
                      (p.reported ? (
                        <>
                          <td className={td}>{num(b.actual)}</td>
                          <td className={cn(td, "whitespace-nowrap", last)}>
                            {b.plan > 0 ? (
                              <Delta stack delta={b.delta} deviation={b.deviation} fmt={num} />
                            ) : (
                              <span className="text-ink-2">no plan</span>
                            )}
                          </td>
                        </>
                      ) : (
                        <td colSpan={2} className={last} />
                      ))}
                  </tr>
                ))}
                {spent && p.results.purchases !== null && (
                  <tr className="text-xs text-ink-2">
                    <td colSpan={cols} className={cn(STAGE_RULE, "pr-4")}>
                      <span
                        className="block pb-0.5 pl-4 pt-1"
                        aria-label={`${name}, platform-reported: ${int(p.results.purchases)} purchases, ROAS ${fmtRoas(p.results.roas)}${p.results.cpa === null ? "" : `, ${fmtCents(p.results.cpa)} per purchase`}`}
                      >
                        {int(p.results.purchases)} {p.results.purchases === 1 ? "purchase" : "purchases"} ·{" "}
                        {fmtRoas(p.results.roas)} ROAS
                        {p.results.cpa !== null && <> · {fmtCents(p.results.cpa)} CPA</>}
                      </span>
                    </td>
                  </tr>
                )}
                <tr aria-hidden="true">
                  <td colSpan={cols} className="pt-2" />
                </tr>
              </tbody>
            );
          })}

          {costs.length > 0 && (
            <tbody className="border-t border-line">
              <tr className="text-ink">
                <th scope="row" className="pl-4 pt-2.5 text-left font-medium">
                  Extra costs
                </th>
                <td colSpan={cols - 1} />
              </tr>
              {costs.map((c, i) => (
                <tr key={c.id} className="text-xs text-ink">
                  <th scope="row" className="w-full max-w-0 pl-4 text-left font-normal text-ink-2">
                    <span className="block truncate py-0.5" dir="auto" title={c.name}>
                      {c.name}
                    </span>
                  </th>
                  <td className={cn(td, !compare && last, i === costs.length - 1 && "pb-2.5")}>{num(c.planned)}</td>
                  {compare && (
                    <>
                      <td className={td}>{c.spent === null ? DASH : num(c.spent)}</td>
                      <td className={last} />
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          )}

          {compare && toDate.expected > 0 && (
            <tfoot className="border-t border-line text-xs text-ink-2">
              <tr>
                <th
                  scope="row"
                  className="whitespace-nowrap py-2.5 pl-4 text-left font-normal"
                  aria-label={`${monthName.split(" ")[0]} through ${monthDay(cell.date)}`}
                >
                  {monthToDate}
                </th>
                <td className={cn(td, "py-2.5")}>{num(toDate.expected)}</td>
                <td className={cn(td, "py-2.5 text-ink")}>{num(toDate.actual)}</td>
                <td className={cn(td, "whitespace-nowrap py-2.5", last)}>
                  <Delta stack delta={toDate.delta} deviation={toDate.deviation} fmt={num} />
                </td>
              </tr>
            </tfoot>
          )}
        </table>
        </>
      )}
      {/* Today before its upload: where the month stands, and what is left to do. */}
      {!compare && cell.date === today && toDate.expected > 0 && (
        <div className="space-y-1 border-t border-line px-4 py-2.5 text-xs text-ink-2">
          <p className="flex flex-wrap justify-between gap-x-3">
            <span>Month so far</span>
            <span className="tabular-nums">
              <span className="text-ink">{fmt(toDate.actual)}</span> of {fmt(toDate.expected)}{" "}
              <Delta delta={toDate.delta} deviation={toDate.deviation} fmt={fmt} />
            </span>
          </p>
          {neededPerDay > 0 && (
            <p className="flex flex-wrap justify-between gap-x-3">
              <span>To land on plan</span>
              <span className="tabular-nums text-ink">{fmt(neededPerDay)}/day</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
