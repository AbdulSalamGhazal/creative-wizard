"use client";

import { useEffect, useRef, useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { UnitInput } from "@/components/ui/unit-input";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { monthDayIncrements, monthStartIso } from "@/lib/budget";
import {
  CURVE_BRUSHES,
  CURVE_PATTERNS,
  dayRange,
  patternIsOn,
  setDays,
  specialRuns,
  togglePattern,
  weightForAmount,
  type CurveBrush,
  type DayWeights,
  type SpecialRun,
} from "@/lib/budget-curve";

/** The levels "Push dates" offers — the grid's useful steps above normal. */
const PUSH_LEVELS = ["1.5", "2", "3"] as const;
type PushLevel = (typeof PUSH_LEVELS)[number];

const weightText = (w: number) => (w === 0.5 ? "×½" : `×${w}`);

/**
 * The plan curve (2026-12 rebuild). Three ways in, ONE stored thing — the
 * month's day weights, absent = 1, unchanged since v2:
 *
 * - PATTERNS: Paydays ×3, Weekends ×½ (toggles) and "Push dates" (a range at
 *   ×1.5/×2/×3). User decision: patterns only — no smooth shapes, so a plan
 *   reopens as the same short list it was saved as.
 * - THE CALENDAR: every cell shows its DOLLARS; pick a brush (High ×2 · Normal
 *   · Low ×½) and click, or drag with a mouse, to paint days.
 * - SPECIAL DAYS: the days that differ from normal, as runs; type a per-day
 *   amount and it becomes the nearest weight (`weightForAmount`).
 *
 * Read-only it is the calendar + the list. The plan always totals the pot —
 * raising one day shrinks the rest, which "Normal day ≈" in the header shows.
 */
export function PlanCurveEditor({
  month,
  totalDays,
  weights,
  plannedTotal,
  fmtSpend,
  fmtCompact,
  currencyUnit,
  toUsd,
  fromUsd,
  editing,
  onChange,
}: {
  month: string;
  totalDays: number;
  /** The weights to show — the draft while editing, the stored ones otherwise. */
  weights: DayWeights;
  /** The allocatable the curve divides, USD. 0 → cells show % of plan. */
  plannedTotal: number;
  fmtSpend: (usd: number) => string;
  /** Short form for the calendar cells ("$1.2K"). */
  fmtCompact: (usd: number) => string;
  /** The display currency's unit, for the amount inputs ("USD" / "SAR"). */
  currencyUnit: string;
  /** A typed display-currency amount → USD. */
  toUsd: (display: number) => number;
  /** A USD amount → display currency (to fill an input). */
  fromUsd: (usd: number) => number;
  editing: boolean;
  onChange: (update: (prev: DayWeights) => DayWeights) => void;
}) {
  const startIso = monthStartIso(month);
  const firstWeekday = new Date(`${startIso}T00:00:00Z`).getUTCDay();
  const monthShort = new Date(`${startIso}T00:00:00Z`).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

  const hasMoney = plannedTotal > 0;
  // The SAME numbers the pacing math uses — with no total yet, plot the shares
  // (a 100-unit pot) so the shape still reads.
  const pot = hasMoney ? plannedTotal : 100;
  const perDay = monthDayIncrements(startIso, weights, pot);
  const weightOf = (day: number) => weights[day] ?? 1;
  let weightSum = 0;
  for (let d = 1; d <= totalDays; d++) weightSum += weightOf(d);
  const normalDay = weightSum > 0 ? pot / weightSum : 0;
  const full = (v: number) => (hasMoney ? fmtSpend(v) : `${v.toFixed(1)}% of plan`);
  const short = (v: number) => (hasMoney ? fmtCompact(v) : `${v.toFixed(1)}%`);
  const runs = specialRuns(weights, totalDays);
  const CellTag = editing ? "button" : "div";

  // ── Painting ────────────────────────────────────────────────────────────
  const [brush, setBrush] = useState<CurveBrush>("high");
  const brushWeight = CURVE_BRUSHES.find((b) => b.key === brush)?.weight ?? 1;
  const painting = useRef(false);
  useEffect(() => {
    const stop = () => {
      painting.current = false;
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);
  const paint = (day: number) =>
    onChange((prev) => ((prev[day] ?? 1) === brushWeight ? prev : setDays(prev, [day], brushWeight)));

  // ── Push dates ──────────────────────────────────────────────────────────
  const [pushOpen, setPushOpen] = useState(false);
  const [pushFrom, setPushFrom] = useState("");
  const [pushTo, setPushTo] = useState("");
  const [pushLevel, setPushLevel] = useState<PushLevel>("2");
  const pushDays = (() => {
    const a = Number(pushFrom);
    const b = pushTo.trim() === "" ? a : Number(pushTo);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < 1) return null;
    if (a > totalDays || b > totalDays) return null;
    return dayRange(a, b, totalDays);
  })();

  const runLabel = (r: SpecialRun) =>
    r.from === r.to ? `${monthShort} ${r.from}` : `${monthShort} ${r.from}–${r.to}`;

  return (
    <div className={`${panelClass()} space-y-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-medium text-ink">
          Plan curve
          <InfoTip label="How the curve works">
            The month always totals your plan — raising a day gives it a bigger slice and every
            other day gets a little less. Typed amounts snap to the nearest half step.
          </InfoTip>
        </h3>
        <p className="text-[11px] text-ink-2">
          Normal day ≈ <span className="tabular-nums text-ink">{full(normalDay)}</span>
        </p>
      </div>

      {editing && (
        <div className="flex flex-wrap items-center gap-1.5">
          {CURVE_PATTERNS.map((p) => {
            const on = patternIsOn(p, weights, month, totalDays);
            return (
              <Button
                key={p.key}
                type="button"
                size="xs"
                variant={on ? "default" : "outline"}
                aria-pressed={on}
                title={p.title}
                onClick={() => onChange((prev) => togglePattern(p, prev, month, totalDays))}
              >
                {on && <Check className="h-3 w-3" aria-hidden />}
                {p.label}
              </Button>
            );
          })}
          <Button
            type="button"
            size="xs"
            variant={pushOpen ? "secondary" : "outline"}
            aria-expanded={pushOpen}
            onClick={() => setPushOpen((o) => !o)}
          >
            Push dates…
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            className="ml-auto"
            disabled={runs.length === 0}
            onClick={() => onChange(() => ({}))}
          >
            <RotateCcw className="h-3 w-3" aria-hidden />
            Clear all
          </Button>
        </div>
      )}

      {editing && pushOpen && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-md border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pushDays) return;
            onChange((prev) => setDays(prev, pushDays, Number(pushLevel)));
            setPushFrom("");
            setPushTo("");
            setPushOpen(false);
          }}
        >
          <label className="space-y-1 text-[11px] text-ink-2">
            <span className="block">From day</span>
            <Input
              value={pushFrom}
              onChange={(e) => setPushFrom(e.target.value.replace(/[^0-9]/g, ""))}
              inputMode="numeric"
              placeholder="12"
              className="h-8 w-16 text-right tabular-nums"
              autoFocus
            />
          </label>
          <label className="space-y-1 text-[11px] text-ink-2">
            <span className="block">To day</span>
            <Input
              value={pushTo}
              onChange={(e) => setPushTo(e.target.value.replace(/[^0-9]/g, ""))}
              inputMode="numeric"
              placeholder="20"
              className="h-8 w-16 text-right tabular-nums"
            />
          </label>
          <SegmentedControl<PushLevel>
            ariaLabel="How much more than a normal day"
            value={pushLevel}
            onChange={setPushLevel}
            options={PUSH_LEVELS.map((l) => ({ value: l, label: `×${l}` }))}
          />
          <DisabledReason
            disabled={!pushDays}
            reason={`Enter a day from 1 to ${totalDays} (and an end day for a range).`}
          >
            <Button type="submit" size="sm" disabled={!pushDays}>
              Apply
            </Button>
          </DisabledReason>
        </form>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        {/* The calendar: every cell is its money; paint it while editing. */}
        <div className="space-y-2 sm:w-[22rem] sm:shrink-0">
          {editing && (
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-ink-2">Paint</span>
              <SegmentedControl<CurveBrush>
                ariaLabel="Brush for painting days"
                value={brush}
                onChange={setBrush}
                options={CURVE_BRUSHES.map((b) => ({
                  value: b.key,
                  label: b.weight === 1 ? b.label : `${b.label} ${weightText(b.weight)}`,
                }))}
              />
            </div>
          )}
          <div className="grid select-none grid-cols-7 gap-1">
            {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
              <div key={`${d}${i}`} className="text-center text-[10px] text-ink-2" aria-hidden>
                {d}
              </div>
            ))}
            {Array.from({ length: firstWeekday }, (_, i) => (
              <div key={`pad${i}`} />
            ))}
            {Array.from({ length: totalDays }, (_, i) => {
              const day = i + 1;
              const w = weightOf(day);
              const value = perDay[i] ?? 0;
              const text = `${monthShort} ${day} · ${full(value)}${w !== 1 ? ` · ${weightText(w)}` : ""}`;
              return (
                <CellTag
                  key={day}
                  {...(editing ? { type: "button" as const } : { role: "img" })}
                  title={text}
                  aria-label={editing ? `${text}. Paint ${brush}` : text}
                  onPointerDown={(e) => {
                    if (!editing) return;
                    // Drag-painting is for a mouse; on touch a drag scrolls the
                    // page, so a tap paints one day.
                    painting.current = e.pointerType === "mouse";
                    paint(day);
                  }}
                  onPointerEnter={() => {
                    if (editing && painting.current) paint(day);
                  }}
                  onClick={(e) => {
                    // Keyboard (Enter/Space) — a pointer already painted.
                    if (editing && e.detail === 0) paint(day);
                  }}
                  className={cn(
                    "flex h-11 min-w-0 flex-col justify-between rounded-md border px-1 py-0.5 text-left transition-colors",
                    w > 1
                      ? "border-brand/50 bg-brand-soft text-ink"
                      : w < 1
                        ? "border-line bg-surface-3 text-ink-2"
                        : "border-line text-ink",
                    editing ? "cursor-pointer hover:border-brand/70" : "cursor-default",
                  )}
                >
                  <span className="text-[10px] leading-none text-ink-2">{day}</span>
                  <span className="truncate text-right text-[10px] leading-none tabular-nums">
                    {short(value)}
                  </span>
                </CellTag>
              );
            })}
          </div>
        </div>

        {/* Special days: the days that differ, in money. */}
        <div className="min-w-0 flex-1 space-y-2">
          <h4 className="text-label text-ink-2">Special days</h4>
          {runs.length === 0 ? (
            <p className="text-[11px] text-ink-2">
              {editing
                ? "Every day is equal. Turn on a pattern, push some dates, or paint days on the calendar."
                : "Every day is equal."}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {runs.map((r) => {
                const days = dayRange(r.from, r.to, totalDays);
                const each = perDay[r.from - 1] ?? 0;
                return (
                  <li key={`${r.from}-${r.to}`} className="flex items-center gap-2 py-1.5 text-sm">
                    <span className="min-w-0 flex-1 truncate text-ink">{runLabel(r)}</span>
                    <span className="w-8 text-right text-[11px] tabular-nums text-ink-2">
                      {weightText(r.weight)}
                    </span>
                    {editing ? (
                      <AmountField
                        // Remount whenever the figure moves (another day changed,
                        // a snap, the currency) so the box never shows a stale amount.
                        key={`${r.from}-${r.to}-${Math.round(fromUsd(each))}-${currencyUnit}`}
                        value={Math.round(fromUsd(each))}
                        unit={currencyUnit}
                        disabledReason={
                          hasMoney ? null : "Set a total budget first — then each day has an amount."
                        }
                        label={`Amount per day for ${runLabel(r)}`}
                        onCommit={(display) => {
                          const usdAmount = toUsd(display);
                          onChange((prev) =>
                            setDays(
                              prev,
                              days,
                              weightForAmount(prev, days, totalDays, plannedTotal, usdAmount),
                            ),
                          );
                        }}
                      />
                    ) : (
                      <span className="w-24 text-right tabular-nums text-ink">{full(each)}</span>
                    )}
                    {/* A fixed slot, so single days and runs line up. */}
                    <span className="w-7 text-[11px] text-ink-2">
                      {r.from !== r.to ? "each" : ""}
                    </span>
                    {editing && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Set ${runLabel(r)} back to normal`}
                        title="Back to normal"
                        onClick={() => onChange((prev) => setDays(prev, days, 1))}
                      >
                        <X className="h-3 w-3" aria-hidden />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A per-day amount, typed in the display currency. Committed on blur or
 * Enter; the parent remounts it (its key carries the weight) after the weight
 * snaps, so it then shows the amount the plan actually carries.
 */
function AmountField({
  value,
  unit,
  label,
  disabledReason,
  onCommit,
}: {
  /** Whole display-currency units. */
  value: number;
  unit: string;
  label: string;
  disabledReason: string | null;
  onCommit: (display: number) => void;
}) {
  const shown = value.toLocaleString("en-US");
  const [text, setText] = useState(shown);
  const commit = () => {
    const n = Number(text.replace(/,/g, ""));
    if (text === shown) return;
    if (text.trim() !== "" && Number.isFinite(n) && n > 0) onCommit(n);
    else setText(shown);
  };
  return (
    <DisabledReason disabled={disabledReason !== null} reason={disabledReason ?? ""}>
      <UnitInput
        unit={unit}
        wrapperClassName="w-28"
        className="h-7"
        value={disabledReason !== null ? "" : text}
        onChange={(e) => setText(e.target.value.replace(/[^0-9.,]/g, ""))}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
        inputMode="decimal"
        aria-label={label}
        disabled={disabledReason !== null}
      />
    </DisabledReason>
  );
}
