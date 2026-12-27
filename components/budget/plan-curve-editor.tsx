"use client";

import { useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { FormError } from "@/components/ui/form-error";
import { UnitInput } from "@/components/ui/unit-input";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { WEIGHT_MAX, monthDayIncrements, monthStartIso } from "@/lib/budget";
import {
  CURVE_SELECTS,
  RAMP_MIN_DAYS,
  cleanDays,
  curveRuns,
  dayRange,
  isContiguous,
  isWeekend,
  selectionShape,
  setAmount,
  setAmountRamp,
  setLevel,
  setRamp,
  setShare,
  weekdayOf,
  type CurveEdit,
  type CurveEditError,
  type CurveRun,
  type DayWeights,
} from "@/lib/budget-curve";

const NO_DAYS: readonly number[] = [];

type View = "strip" | "calendar";
type Mode = "even" | "ramp";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
/** Past this the list only repeats the calendar (a month planned from a sheet). */
const MAX_LISTED_RUNS = 12;
/** Day labels the strip keeps when there is no room for all of them. */
const SPARSE_LABELS = new Set([1, 5, 10, 15, 20, 25, 30]);

/** Up to `digits` decimals, no trailing zeros, thousands grouped. */
const plain = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });
/** A money figure for a box: whole when it is whole, else to the cent. */
const boxMoney = (n: number) => {
  const cents = Math.round(n * 100) / 100;
  return cents.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(cents) ? 0 : 2,
    maximumFractionDigits: 2,
  });
};
/** A level as text: "off", "×3", "×0.68". */
const times = (w: number) => (w === 0 ? "off" : w < 0.005 ? "×<0.01" : `×${plain(w)}`);

/** The card's title (Studio as drawn, 2026-12-27). The code still calls it the curve. */
export const CURVE_TITLE = "How the money spreads over the month";

/**
 * The plan curve (2026-12, second pass — user: "I should be able to customize
 * it as much as I want, and read it as easy as I want").
 *
 * ONE way to edit: SELECT days, then say what they get.
 * - Select: click a day, drag across days, shift-click a range, ⌘/ctrl-click
 *   scattered days, or a named set (Weekends, Fridays, Paydays, Last 7 days).
 *   On touch a tap adds or removes a day and a sideways drag on the strip
 *   takes a range. A row of the list selects its own days.
 * - Set: an amount per day, × a normal day, or a share of the month — three
 *   boxes over ONE stored thing (the day weights), any value, 0 = a day off.
 *   A run of three days or more can RAMP from one value to another.
 *
 * TWO ways to read: the STRIP (one bar per day — the shape of the month,
 * weekends shaded, a dashed line at a normal day) and the CALENDAR (each
 * day's money, by weekday). SPECIAL DAYS lists what differs, as runs and
 * ramps (`curveRuns`).
 *
 * The plan always totals the pot: raising one day shrinks the rest, and a day
 * keeps its SHARE when the total changes (user decision).
 *
 * NOT PLANNED (2026-12-25) is a day left for later, not a day off: it carries
 * nothing either way, but what is spent there gets no verdict. Any value typed
 * on it, 0 included, makes it a planned day again.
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
  openFrom = 1,
  kept: keptAmounts = [],
  amounts,
  unplanned = NO_DAYS,
  onUnplanned,
}: {
  month: string;
  totalDays: number;
  /** The weights to show — the draft while editing, the stored ones otherwise. */
  weights: DayWeights;
  /** The allocatable the curve divides, USD. 0 → days show % of plan. */
  plannedTotal: number;
  fmtSpend: (usd: number) => string;
  /** Short form for narrow calendar cells ("1.2K"). */
  fmtCompact: (usd: number) => string;
  /** The display currency's unit, for the amount inputs ("USD" / "SAR"). */
  currencyUnit: string;
  /** A typed display-currency amount → USD. */
  toUsd: (display: number) => number;
  /** A USD amount → display currency (to fill an input). */
  fromUsd: (usd: number) => number;
  editing: boolean;
  onChange: (update: (prev: DayWeights) => DayWeights) => void;
  /**
   * The first day this edit may change. The days before it are KEPT: they show
   * what they carry (`kept`), can't be picked, and `plannedTotal` is the money
   * of the days from here on. Their weights are 0 (`weightsOfPlan`).
   */
  openFrom?: number;
  /** What each kept day carries, USD (index 0 = day 1). */
  kept?: readonly number[];
  /** Each day's stored money, when reading: shown as it is, to the cent. */
  amounts?: readonly number[];
  /** Days left for later; a day that carries money is never one, whatever this holds. */
  unplanned?: readonly number[];
  onUnplanned?: (update: (prev: readonly number[]) => number[]) => void;
}) {
  const startIso = monthStartIso(month);
  const firstWeekday = weekdayOf(month, 1);
  const monthShort = new Date(`${startIso}T00:00:00Z`).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

  const hasMoney = plannedTotal > 0;
  // The SAME numbers the pacing math uses — with no total yet, plot the shares
  // (a 100-unit pot) so the shape still reads.
  const pot = hasMoney ? plannedTotal : 100;
  const perDay = hasMoney && amounts ? amounts : monthDayIncrements(startIso, weights, pot);
  const kept = hasMoney ? keptAmounts : [];
  const weightOf = (day: number) => weights[day] ?? 1;
  const isKept = (day: number) => day < openFrom;
  const isLater = (day: number) => unplanned.includes(day) && weightOf(day) === 0;
  const amountOf = (day: number) => (isKept(day) ? (kept[day - 1] ?? 0) : (perDay[day - 1] ?? 0));
  let weightSum = 0;
  for (let d = 1; d <= totalDays; d++) weightSum += weightOf(d);
  const normalDay = weightSum > 0 ? pot / weightSum : 0;
  const peak = Math.max(...perDay, ...kept, normalDay, 0) || 1;
  const wholeWords = openFrom > 1 ? "of the days left" : "of the month";
  const money = (v: number) => (hasMoney ? fmtSpend(v) : `${v.toFixed(1)}% of plan`);
  const short = (v: number) => (hasMoney ? fmtCompact(v) : `${v.toFixed(1)}%`);
  // A phone-width calendar cell holds four characters: the unit is in the header.
  const cellShort = (v: number) => (hasMoney ? fmtCompact(v) : v.toFixed(1));
  const shareOf = (v: number) => `${((v / pot) * 100).toFixed(1)}%`;
  // The kept days are not special days — only what the open ones differ by.
  const runs = curveRuns(weights, totalDays).flatMap((r): CurveRun[] => {
    // Off and not planned both carry nothing: one run of zeros can hold both.
    if (r.kind === "flat" && r.weight === 0) {
      const out: CurveRun[] = [];
      for (let day = Math.max(r.from, openFrom); day <= r.to; day++) {
        const last = out[out.length - 1];
        if (last && isLater(last.from) === isLater(day)) last.to = day;
        else out.push({ ...r, from: day, to: day });
      }
      return out;
    }
    if (r.from >= openFrom) return [r];
    if (r.to < openFrom) return [];
    return [
      r.kind === "ramp"
        ? { ...r, from: openFrom, startWeight: weightOf(openFrom) }
        : { ...r, from: openFrom },
    ];
  });
  const allDays = Array.from({ length: totalDays }, (_, i) => i + 1);

  const dayName = (day: number) => `${WEEKDAYS[weekdayOf(month, day)]} ${monthShort} ${day}`;
  const dayText = (day: number) => {
    const w = weightOf(day);
    if (isLater(day)) return `${dayName(day)} · not planned`;
    if (isKept(day)) return `${dayName(day)} · ${money(amountOf(day))} · kept`;
    if (w === 0) return `${dayName(day)} · off`;
    return `${dayName(day)} · ${money(amountOf(day))}${w !== 1 ? ` · ${times(w)}` : ""}${hasMoney ? ` · ${shareOf(amountOf(day))} ${wholeWords}` : ""}`;
  };
  const spanLabel = (from: number, to: number) =>
    from === to ? `${monthShort} ${from}` : `${monthShort} ${from}–${to}`;

  // ── Selection ───────────────────────────────────────────────────────────
  const [view, setView] = useState<View>("strip");
  const [picked, setPicked] = useState<number[]>([]);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  /** The user's explicit Even / Ramp choice; null follows what the days hold. */
  const [modeChoice, setModeChoice] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selection = editing ? picked : [];
  const selected = new Set(selection);

  const anchor = useRef<number | null>(null);
  /** A press in progress: a mouse drag, or a touch that may become a sideways drag. */
  const drag = useRef<{ startDay: number; startX: number; touch: boolean; last: number } | null>(
    null,
  );
  const lastPointer = useRef("mouse");
  const root = useRef<HTMLDivElement>(null);
  /** Set by `apply` — lets a press see that the box it just closed was refused. */
  const refused = useRef(false);
  /**
   * A mouse press on a day lands BEFORE the box being typed in blurs, and the
   * new selection would unmount that box with its text. Blur it first so what
   * was typed goes to the days it was typed for; if the plan refuses it, the
   * press is dropped so the reason stays on screen.
   */
  const commitTyped = (): boolean => {
    refused.current = false;
    const el = document.activeElement;
    if (el instanceof HTMLInputElement && root.current?.contains(el)) el.blur();
    return !refused.current;
  };
  /** A touch drag already made the selection — its trailing click must not toggle. */
  const swallowClick = useRef(false);
  useEffect(() => {
    const stop = () => {
      drag.current = null;
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);

  const select = (days: Iterable<number>) => {
    setPicked(cleanDays(days, totalDays).filter((d) => !isKept(d)));
    setModeChoice(null);
    setError(null);
  };
  const toggle = (day: number) => {
    if (isKept(day)) return;
    select(selected.has(day) ? selection.filter((d) => d !== day) : [...selection, day]);
    anchor.current = day;
  };
  /** A mouse press on a day. Returns whether a drag starts from it. */
  const press = (day: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    if (isKept(day)) return false;
    if (e.shiftKey && anchor.current !== null) {
      select(dayRange(anchor.current, day, totalDays));
      return false;
    }
    if (e.metaKey || e.ctrlKey) {
      toggle(day);
      return false;
    }
    anchor.current = day;
    // Pressing the one selected day lets go of it; a drag from it re-selects.
    select(selection.length === 1 && selection[0] === day ? [] : [day]);
    return true;
  };
  /** Keyboard (Enter / Space) and touch taps: add or remove the day. */
  const activate = (day: number, e: React.MouseEvent) => {
    if (!editing) return;
    if (lastPointer.current === "mouse" && e.detail !== 0) return; // pressed already
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (e.shiftKey && anchor.current !== null) select(dayRange(anchor.current, day, totalDays));
    else toggle(day);
  };

  // ── Applying a value to the selection ───────────────────────────────────
  const errorText = (code: CurveEditError, typed: "level" | "amount" | "share"): string => {
    if (code === "all_off") return "At least one day has to stay on.";
    if (code === "needs_other_days") {
      return "No other day is on, so these days already share the whole plan. Turn another day on first.";
    }
    if (code === "over_plan") {
      return typed === "share"
        ? "Keep it under 100% — the other days need a share."
        : `That is more than the whole plan (${money(pot)}) for ${selection.length === 1 ? "one day" : `${selection.length} days`}.`;
    }
    return typed === "level"
      ? `A day can be at most ×${plain(WEIGHT_MAX)}. To give days the whole month, turn the others off.`
      : "That leaves almost nothing for the other days. Turn them off instead.";
  };
  const apply = (
    edit: CurveEdit,
    typed: "level" | "amount" | "share",
    days: readonly number[] = selection,
    later = false,
  ): boolean => {
    if (!edit.ok) {
      refused.current = true;
      setError(errorText(edit.error, typed));
      return false;
    }
    setError(null);
    onChange(() => edit.weights);
    onUnplanned?.((prev) => [...prev.filter((d) => !days.includes(d)), ...(later ? days : [])]);
    return true;
  };

  const shape = selectionShape(weights, selection);
  /** Nothing to show in the boxes: these days have no level yet. */
  const allLater = selection.length > 0 && selection.every(isLater);
  const canRamp = selection.length >= RAMP_MIN_DAYS && isContiguous(selection);
  const mode: Mode = canRamp ? (modeChoice ?? (shape.kind === "ramp" ? "ramp" : "even")) : "even";
  const firstDay = selection[0] ?? 1;
  const lastDay = selection[selection.length - 1] ?? 1;
  const selectionTotal = selection.reduce((s, d) => s + amountOf(d), 0);
  const selectionLabel =
    selection.length === 1
      ? dayName(firstDay)
      : isContiguous(selection)
        ? `${spanLabel(firstDay, lastDay)} · ${selection.length} days`
        : `${selection.length} days`;
  const noMoneyReason = hasMoney ? null : "Set a total budget first — then each day has an amount.";
  const selectionKey = `${selection.join(",")}|${mode}|${currencyUnit}`;

  // ── The strip ───────────────────────────────────────────────────────────
  const dayAt = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0) return 1;
    const at = Math.floor(((clientX - r.left) / r.width) * totalDays) + 1;
    return Math.min(totalDays, Math.max(1, at));
  };
  const BarTag = editing ? "button" : "div";
  const strip = (
    <div className="space-y-1">
      <div
        role="group"
        aria-label="Planned money per day"
        className={cn(
          "relative flex h-32 touch-pan-y select-none items-stretch gap-px",
          editing && "cursor-pointer",
        )}
        onPointerDown={(e) => {
          const day = dayAt(e.clientX, e.currentTarget);
          lastPointer.current = e.pointerType;
          swallowClick.current = false;
          if (!editing) {
            setHoverDay(day); // a tap reads the day where there is no hover
            return;
          }
          if (e.pointerType !== "mouse") {
            drag.current = { startDay: day, startX: e.clientX, touch: true, last: day };
            return;
          }
          if (e.button !== 0 || !commitTyped()) return;
          if (press(day, e)) {
            drag.current = { startDay: day, startX: e.clientX, touch: false, last: day };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          const day = dayAt(e.clientX, e.currentTarget);
          if (e.pointerType === "mouse") setHoverDay(day);
          const d = drag.current;
          if (!d || !editing) return;
          if (d.touch && !swallowClick.current) {
            // Sideways is ours (the strip is `touch-pan-y`, so up/down scrolls).
            if (Math.abs(e.clientX - d.startX) < 8) return;
            swallowClick.current = true;
            d.last = -1;
          }
          if (day === d.last) return;
          d.last = day;
          anchor.current = d.startDay;
          select(dayRange(d.startDay, day, totalDays));
        }}
        onPointerLeave={() => setHoverDay(null)}
      >
        {allDays.map((day) => {
          const w = weightOf(day);
          const isOn = selected.has(day);
          if (editing && isKept(day)) {
            return (
              <div
                key={day}
                role="img"
                aria-label={dayText(day)}
                className="flex min-w-0 flex-1 cursor-default flex-col justify-end rounded-sm"
              >
                <span
                  aria-hidden
                  className="block rounded-t-sm border border-dashed border-line-2"
                  style={{ height: `${Math.max(3, (amountOf(day) / peak) * 100)}%` }}
                />
              </div>
            );
          }
          return (
            <BarTag
              key={day}
              {...(editing
                ? { type: "button" as const, "aria-pressed": isOn }
                : { role: "img" as const })}
              aria-label={dayText(day)}
              onClick={(e: React.MouseEvent) => activate(day, e)}
              className={cn(
                "flex min-w-0 flex-1 flex-col justify-end rounded-sm",
                isOn ? "bg-brand-soft" : isWeekend(month, day) && "bg-surface-2",
                editing && "cursor-pointer hover:bg-brand-soft",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "block rounded-t-sm",
                  isLater(day)
                    ? "border-b-2 border-dotted border-line-2"
                    : w === 0
                      ? "bg-line-2"
                      : isOn ? "bg-brand" : w > 1 ? "bg-brand/70" : "bg-ink-3/50",
                )}
                style={{ height: w === 0 ? "2px" : `${Math.max(3, (amountOf(day) / peak) * 100)}%` }}
              />
            </BarTag>
          );
        })}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line-2"
          style={{ bottom: `${(normalDay / peak) * 100}%` }}
        />
      </div>
      <div className="flex gap-px" aria-hidden>
        {allDays.map((day) => (
          <span
            key={day}
            className={cn(
              "min-w-0 flex-1 text-center text-[10px] leading-none tabular-nums",
              selected.has(day) ? "text-ink" : "text-ink-2",
            )}
          >
            <span className={cn(!SPARSE_LABELS.has(day) && "hidden @2xl/curve:inline")}>{day}</span>
          </span>
        ))}
      </div>
    </div>
  );

  // ── The calendar ────────────────────────────────────────────────────────
  const CellTag = editing ? "button" : "div";
  const calendar = (
    <div className="grid max-w-3xl select-none grid-cols-7 gap-1">
      {WEEKDAYS.map((d) => (
        <div key={d} className="text-center text-[10px] text-ink-2" aria-hidden>
          <span className="@2xl/curve:hidden">{d[0]}</span>
          <span className="hidden @2xl/curve:inline">{d}</span>
        </div>
      ))}
      {Array.from({ length: firstWeekday }, (_, i) => (
        <div key={`pad${i}`} />
      ))}
      {allDays.map((day) => {
        const w = weightOf(day);
        const isOn = selected.has(day);
        if (editing && isKept(day)) {
          return (
            <div
              key={day}
              role="img"
              aria-label={dayText(day)}
              onPointerEnter={() => setHoverDay(day)}
              onPointerLeave={() => setHoverDay(null)}
              className="flex h-12 min-w-0 flex-col justify-between rounded-md bg-surface-2 px-1 py-1 text-ink-2 @2xl/curve:h-14 @2xl/curve:px-1.5"
            >
              <span className="text-[10px] leading-none">{day}</span>
              <span className="truncate text-right text-[11px] leading-none tabular-nums @2xl/curve:text-sm">
                <span className="@2xl/curve:hidden">{cellShort(amountOf(day))}</span>
                <span className="hidden @2xl/curve:inline">{money(amountOf(day))}</span>
              </span>
            </div>
          );
        }
        return (
          <CellTag
            key={day}
            {...(editing
              ? { type: "button" as const, "aria-pressed": isOn }
              : { role: "img" as const })}
            aria-label={dayText(day)}
            onPointerDown={(e: React.PointerEvent) => {
              lastPointer.current = e.pointerType;
              swallowClick.current = false;
              if (!editing) {
                setHoverDay(day);
                return;
              }
              if (e.pointerType !== "mouse" || e.button !== 0 || !commitTyped()) return;
              if (press(day, e)) {
                drag.current = { startDay: day, startX: e.clientX, touch: false, last: day };
              }
            }}
            onPointerEnter={(e: React.PointerEvent) => {
              if (e.pointerType === "mouse") setHoverDay(day);
              const d = drag.current;
              if (!editing || !d || d.touch || d.last === day) return;
              d.last = day;
              select(dayRange(d.startDay, day, totalDays));
            }}
            onPointerLeave={(e: React.PointerEvent) => {
              if (e.pointerType === "mouse") setHoverDay(null);
            }}
            onClick={(e: React.MouseEvent) => activate(day, e)}
            className={cn(
              "flex h-12 min-w-0 flex-col justify-between rounded-md border px-1 py-1 text-left transition-colors @2xl/curve:h-14 @2xl/curve:px-1.5",
              isLater(day)
                ? "border-dotted border-line text-ink-2"
                : w === 0
                ? "border-dashed border-line-2 text-ink-2"
                : w > 1
                  ? "border-brand/50 bg-brand-soft text-ink"
                  : w < 1
                    ? "border-line bg-surface-3 text-ink-2"
                    : "border-line text-ink",
              isOn && "border-brand ring-1 ring-brand",
              editing ? "cursor-pointer hover:border-brand/70" : "cursor-default",
            )}
          >
            <span className="text-[10px] leading-none text-ink-2">{day}</span>
            <span className="truncate text-right text-[11px] leading-none tabular-nums @2xl/curve:text-sm">
              {w === 0 ? (
                isLater(day) ? "—" : "off"
              ) : (
                <>
                  <span className="@2xl/curve:hidden">{cellShort(amountOf(day))}</span>
                  <span className="hidden @2xl/curve:inline">{money(amountOf(day))}</span>
                </>
              )}
            </span>
          </CellTag>
        );
      })}
    </div>
  );

  // ── Special days ────────────────────────────────────────────────────────
  const runAmount = (r: CurveRun) => {
    if (r.kind === "ramp") return `${money(amountOf(r.from))} → ${money(amountOf(r.to))}`;
    if (r.weight === 0) return isLater(r.from) ? "not planned" : "off";
    return r.from === r.to ? money(amountOf(r.from)) : `${money(amountOf(r.from))} each`;
  };
  const runLevel = (r: CurveRun) =>
    r.kind === "ramp"
      ? `${times(r.startWeight)} → ${times(r.endWeight)}`
      : r.weight === 0
        ? ""
        : times(r.weight);

  return (
    <div ref={root} className={`${panelClass()} @container/curve space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="inline-flex items-center gap-1.5 text-base font-bold tracking-tight text-ink">
          {CURVE_TITLE}
          <InfoTip label="How the curve works">
            The month always totals your plan — raising a day gives it a bigger slice and every
            other day gets a little less. A day keeps its share when the total changes.
          </InfoTip>
        </h2>
        <span className="mr-auto text-[13px] text-ink-2">one curve for every platform and for the revenue target</span>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-xs text-ink-2">
            Normal day ≈ <span className="tabular-nums text-ink">{money(normalDay)}</span>
          </p>
          <SegmentedControl<View>
            ariaLabel="How to show the month"
            value={view}
            onChange={setView}
            options={[
              { value: "strip", label: "Strip" },
              { value: "calendar", label: "Calendar" },
            ]}
          />
        </div>
      </div>

      <div className="space-y-1">
        {/* The day under the pointer (or the last one tapped while reading). */}
        <p className="h-4 truncate text-[11px] leading-4 tabular-nums text-ink-2" aria-hidden>
          {hoverDay !== null ? dayText(hoverDay) : ""}
        </p>
        {view === "strip" ? strip : calendar}
      </div>

      {editing && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-ink-2">Select</span>
          {CURVE_SELECTS.map((s) => {
            const days = s.days(month, totalDays).filter((d) => !isKept(d));
            if (days.length === 0) return null;
            const on = days.length === selection.length && days.every((d) => selected.has(d));
            return (
              <Button
                key={s.key}
                type="button"
                size="xs"
                variant={on ? "secondary" : "outline"}
                aria-pressed={on}
                title={s.title}
                onClick={() => {
                  select(on ? [] : days);
                  anchor.current = null;
                }}
              >
                {s.label}
              </Button>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="space-y-3 rounded-md bg-surface-2 p-3">
          {selection.length === 0 ? (
            <p className="text-[11px] text-ink-2">
              Pick a day, drag across days, or choose a set above — then type what those days get.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="text-sm font-medium tabular-nums text-ink">{selectionLabel}</p>
                <SegmentedControl<Mode>
                  ariaLabel="Same every day, or a ramp"
                  value={mode}
                  onChange={(m) => {
                    setModeChoice(m);
                    setError(null);
                  }}
                  options={[
                    { value: "even", label: "Even" },
                    {
                      value: "ramp",
                      label: "Ramp",
                      disabled: !canRamp,
                      title: canRamp
                        ? "Climb or fall in equal steps from the first day to the last"
                        : `A ramp needs ${RAMP_MIN_DAYS} or more days in a row`,
                    },
                  ]}
                />
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => apply(setLevel(weights, selection, 0, totalDays), "level")}
                  >
                    Day off
                  </Button>
                  {onUnplanned && (
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      title="Leave these days for later. What is spent there is shown, not judged."
                      onClick={() => apply(setLevel(weights, selection, 0, totalDays), "level", selection, true)}
                    >
                      Not planned
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => apply(setLevel(weights, selection, 1, totalDays), "level")}
                  >
                    Back to normal
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Clear the selection"
                    title="Clear the selection"
                    onClick={() => select([])}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
              </div>

              {mode === "even" ? (
                <div key={selectionKey} className="flex flex-wrap items-end gap-3">
                  <CommitField
                    label="Per day"
                    name={`Amount per day for ${selectionLabel}`}
                    unit={currencyUnit}
                    width="w-32"
                    value={
                      shape.kind === "flat" && hasMoney && !allLater ? boxMoney(fromUsd(amountOf(firstDay))) : ""
                    }
                    placeholder={hasMoney && shape.kind !== "flat" ? "mixed" : allLater ? "—" : undefined}
                    disabledReason={noMoneyReason}
                    onCommit={(v) =>
                      apply(
                        setAmount(weights, selection, totalDays, plannedTotal, toUsd(v)),
                        "amount",
                      )
                    }
                  />
                  <CommitField
                    label="× normal"
                    name={`Times a normal day for ${selectionLabel}`}
                    unit="×"
                    width="w-24"
                    value={shape.kind === "flat" && !allLater ? plain(shape.weight, 3) : ""}
                    placeholder={shape.kind !== "flat" ? "mixed" : allLater ? "—" : undefined}
                    onCommit={(v) => apply(setLevel(weights, selection, v, totalDays), "level")}
                  />
                  <CommitField
                    label={openFrom > 1 ? "Of the days left" : "Of the month"}
                    name={`Share ${wholeWords} for ${selectionLabel}`}
                    unit="%"
                    width="w-24"
                    value={allLater ? "" : plain((selectionTotal / pot) * 100)}
                    placeholder={allLater ? "—" : undefined}
                    onCommit={(v) => apply(setShare(weights, selection, totalDays, v), "share")}
                  />
                </div>
              ) : (
                <div key={selectionKey} className="flex flex-wrap items-end gap-x-5 gap-y-3">
                  <RampPair
                    label="Per day"
                    name={`amount per day for ${selectionLabel}`}
                    unit={currencyUnit}
                    width="w-28"
                    format={boxMoney}
                    from={hasMoney ? fromUsd(amountOf(firstDay)) : null}
                    to={hasMoney ? fromUsd(amountOf(lastDay)) : null}
                    disabledReason={noMoneyReason}
                    onCommit={(from, to) =>
                      apply(
                        setAmountRamp(
                          weights,
                          selection,
                          totalDays,
                          plannedTotal,
                          toUsd(from),
                          toUsd(to),
                        ),
                        "amount",
                      )
                    }
                  />
                  <RampPair
                    label="× normal"
                    name={`times a normal day for ${selectionLabel}`}
                    unit="×"
                    width="w-20"
                    format={(n) => plain(n, 3)}
                    from={weightOf(firstDay)}
                    to={weightOf(lastDay)}
                    disabledReason={null}
                    onCommit={(from, to) =>
                      apply(setRamp(weights, selection, from, to, totalDays), "level")
                    }
                  />
                </div>
              )}
              <FormError>{error}</FormError>
            </>
          )}
        </div>
      )}

      <div className="max-w-2xl space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-label text-ink-2">Special days</h4>
          {editing && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={runs.length === 0}
              onClick={() => {
                onChange(() =>
                  Object.fromEntries(dayRange(1, openFrom - 1, totalDays).slice(0, openFrom - 1).map((d) => [d, 0])),
                );
                onUnplanned?.((prev) => prev.filter(isKept));
                select([]);
              }}
            >
              <RotateCcw aria-hidden />
              {openFrom > 1 ? "Reset the days left" : "Reset month"}
            </Button>
          )}
        </div>
        {runs.length === 0 ? (
          <p className="text-[11px] text-ink-2">Every day is equal.</p>
        ) : runs.length > MAX_LISTED_RUNS ? (
          <p className="text-[11px] text-ink-2">Most days have their own amount.</p>
        ) : (
          <ul className="divide-y divide-line">
            {runs.map((r) => {
              const days = dayRange(r.from, r.to, totalDays);
              const total = days.reduce((s, d) => s + amountOf(d), 0);
              const label = spanLabel(r.from, r.to);
              const isOn = days.length === selection.length && days.every((d) => selected.has(d));
              return (
                <li key={`${r.from}-${r.to}`} className="flex items-center gap-3 py-1.5 text-sm">
                  {editing ? (
                    <button
                      type="button"
                      aria-pressed={isOn}
                      title={`Select ${label}`}
                      onClick={() => {
                        select(isOn ? [] : days);
                        anchor.current = r.from;
                      }}
                      className={cn(
                        "flex-1 whitespace-nowrap rounded-sm text-left tabular-nums hover:text-brand",
                        isOn ? "text-brand" : "text-ink",
                      )}
                    >
                      {label}
                    </button>
                  ) : (
                    <span className="flex-1 whitespace-nowrap tabular-nums text-ink">{label}</span>
                  )}
                  <span className="min-w-0 truncate text-right tabular-nums text-ink">
                    {r.kind === "ramp" ? (
                      <>
                        <span className="@md/curve:hidden">
                          {short(amountOf(r.from))} → {short(amountOf(r.to))}
                        </span>
                        <span className="hidden @md/curve:inline">{runAmount(r)}</span>
                      </>
                    ) : (
                      runAmount(r)
                    )}
                  </span>
                  <span className="hidden w-28 shrink-0 text-right text-[11px] tabular-nums text-ink-2 @md/curve:block">
                    {runLevel(r)}
                  </span>
                  <span
                    className="w-12 shrink-0 text-right text-[11px] tabular-nums text-ink-2"
                    title={total > 0 && (hasMoney || r.from !== r.to) ? `Share ${wholeWords}` : undefined}
                  >
                    {total > 0 && (hasMoney || r.from !== r.to) && (
                      <>
                        <span className="sr-only">Share {wholeWords}: </span>
                        {shareOf(total)}
                      </>
                    )}
                  </span>
                  {editing && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Set ${label} back to normal`}
                      title="Back to normal"
                      onClick={() => apply(setLevel(weights, days, 1, totalDays), "level", days)}
                    >
                      <X aria-hidden />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

/** "1,234.5" → 1234.5; null when it isn't a number ≥ 0. */
function parseTyped(text: string): number | null {
  const cleaned = text.replace(/,/g, "").trim();
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const typedOnly = (text: string) => text.replace(/[^0-9.,]/g, "");

/**
 * A number committed on blur or Enter. The box follows `value` whenever the
 * plan moves (another day changed, the currency switched), and a refused or
 * unreadable entry goes back to the plan's figure — the box never shows a
 * number the plan doesn't carry. Escape abandons the edit.
 */
function CommitField({
  label,
  name,
  unit,
  width,
  value,
  placeholder,
  disabledReason = null,
  onCommit,
}: {
  /** The visible label above the box; omitted inside a ramp pair. */
  label?: string;
  /** The full accessible name ("Amount per day for Dec 12–18"). */
  name: string;
  unit: string;
  width: string;
  /** What the plan carries, as text; "" when the days differ. */
  value: string;
  placeholder?: string;
  disabledReason?: string | null;
  /** Returns whether the plan took it. */
  onCommit: (n: number) => boolean;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setText(value);
  }
  const commit = () => {
    if (text === value) return;
    const n = parseTyped(text);
    if (n === null || !onCommit(n)) setText(value);
  };
  const disabled = disabledReason !== null;
  return (
    <label className="block space-y-1 text-[11px] text-ink-2">
      {label && <span className="block">{label}</span>}
      <DisabledReason disabled={disabled} reason={disabledReason ?? ""}>
        <UnitInput
          unit={unit}
          wrapperClassName={width}
          className="h-8 bg-surface"
          value={disabled ? "" : text}
          placeholder={disabled ? undefined : placeholder}
          onChange={(e) => setText(typedOnly(e.target.value))}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
              // Whatever the box shows next, the next keystroke replaces it.
              const el = e.currentTarget;
              requestAnimationFrame(() => el.select());
            } else if (e.key === "Escape") {
              setText(value);
            }
          }}
          inputMode="decimal"
          aria-label={name}
          disabled={disabled}
        />
      </DisabledReason>
    </label>
  );
}

/**
 * A ramp's two ends — first day → last day — in one unit. Either box commits
 * the pair, so changing one end keeps the other where it is.
 */
function RampPair({
  label,
  name,
  unit,
  width,
  format,
  from,
  to,
  disabledReason,
  onCommit,
}: {
  label: string;
  /** Completes "First day …" / "Last day …" for the accessible names. */
  name: string;
  unit: string;
  width: string;
  format: (n: number) => string;
  /** What the first and last day carry now; null when there is no figure. */
  from: number | null;
  to: number | null;
  disabledReason: string | null;
  onCommit: (from: number, to: number) => boolean;
}) {
  const disabled = disabledReason !== null || from === null || to === null;
  const fromValue = from ?? 0;
  const toValue = to ?? 0;
  return (
    <div className="space-y-1 text-[11px] text-ink-2">
      <span className="block">{label}</span>
      <div className="flex items-center gap-1.5">
        <CommitField
          name={`First day, ${name}`}
          unit={unit}
          width={width}
          value={disabled ? "" : format(fromValue)}
          disabledReason={disabledReason}
          onCommit={(v) => onCommit(v, toValue)}
        />
        <span aria-hidden>→</span>
        <CommitField
          name={`Last day, ${name}`}
          unit={unit}
          width={width}
          value={disabled ? "" : format(toValue)}
          disabledReason={disabledReason}
          onCommit={(v) => onCommit(fromValue, v)}
        />
      </div>
    </div>
  );
}
