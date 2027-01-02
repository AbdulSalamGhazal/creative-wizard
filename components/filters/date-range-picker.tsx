"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import type { DateRange } from "react-day-picker";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LazyCalendar, calendarIntent } from "@/components/ui/lazy-calendar";
import { cn } from "@/lib/utils";
import {
  activePresetKey,
  DATE_PRESETS,
  encodePreferredRange,
  explicitRange,
  isoToLocalDate,
  localDateToIso,
  presetLabel,
  resolveDefaultRange,
  stepRange,
  todayIso,
  type DatePreset,
  type DateRangeValue,
} from "@/lib/date-presets";
import { rememberRange, useRangeCatchUp } from "@/lib/pref-sync";
import { useRegisterResolvedView } from "@/lib/filter-scope";
import { useDatesTarget } from "@/lib/shortcut-targets";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import {
  DATE_PRESET_KEYS,
  datePresetFor,
  NEXT_DATES_KEY,
  PREV_DATES_KEY,
  shortcutKey,
} from "@/components/layout/nav-shortcuts";
import { Kbd } from "@/components/ui/kbd";

/**
 * Reusable date-range control: the full preset list on the left, a live
 * two-month calendar on the right. Picking a preset or completing a range on
 * the calendar applies immediately — no extra "apply" step.
 *
 * Presentational — the parent owns where the range goes (URL params, state, …)
 * via `onChange`. Passing `null, null` means Lifetime / all-time. Conversions
 * go through lib/date-presets so the picked day never shifts across the UTC
 * boundary.
 */
const WIDE_QUERY = "(min-width: 640px)";
function subscribeWide(cb: () => void): () => void {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const readWide = (): boolean => window.matchMedia(WIDE_QUERY).matches;

/** A caller's own quick choices, in place of the ranges that end today. */
export interface QuickDates {
  options: ReadonlyArray<{ key: string; label: string; detail?: string }>;
  /** The choice in force; NULL when the dates are custom. */
  value: string | null;
  onPick: (key: string) => void;
  /** What the button reads in place of the dates' own label. */
  shown: string;
}

export function DateRangePicker({
  from,
  to,
  onChange,
  remember = false,
  fallback,
  fallbackLabel,
  fullWidth = false,
  hidePresets,
  pageRange = true,
  keys = pageRange,
  named = false,
  name = "Date",
  quick,
}: {
  from: string | null;
  to: string | null;
  onChange: (from: string | null, to: string | null) => void;
  /** When true, a pick is saved as this user's default (DB, server-side). */
  remember?: boolean;
  /**
   * Range to show as the label / calendar seed when no explicit range is set —
   * the user's saved default, resolved server-side and passed in. Highlight
   * stays driven by `from`/`to` — when they form a valid range.
   */
  fallback?: DateRangeValue;
  /** What the fallback is called when no preset has its dates (the Audit log's 7 days include today). */
  fallbackLabel?: string;
  /** Full-width stacked trigger for the mobile filter Sheet. */
  fullWidth?: boolean;
  /**
   * Preset keys to leave out. Budget's Pacing hides "Lifetime" because an
   * unbounded range has no plan to compare against — offering a control that
   * silently does nothing is worse than not offering it.
   */
  hidePresets?: readonly string[];
  /**
   * This picker holds the PAGE's range (default) — registered as part of the
   * view a comment captures. False for a tool's own range (the cleanup tools,
   * Compare's per-side windows), which is not what the page shows.
   */
  pageRange?: boolean;
  /** D, [ and ] reach this picker (shortcut mode). Follows `pageRange`; the
   *  Audit log's range is the page's but is no part of a comment's view. */
  keys?: boolean;
  /** A label beside the picker already names it (Compare's "Window"), so the
   *  trigger drops its own "Date" and the dates get the room. */
  named?: boolean;
  /** The word in front of the dates (default "Date"). Fatigue says
   *  "Launched between": there the range picks creatives by launch date. */
  name?: string;
  /** Funnel's "Against" (2027-01): the same picker over a second window. */
  quick?: QuickDates;
}) {
  const [open, setOpen] = useState(false);
  const { on: shortcutsOn } = useShortcutMode();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const presetsRef = useRef<HTMLDivElement>(null);
  // Opened by D: focus starts on the presets, not on the ‹ button.
  const byKey = useRef(false);
  // Two months side by side from `sm` up; one on a phone (W3, 375px).
  const wide = useSyncExternalStore(subscribeWide, readWide, () => true);

  // Persist the pick as the user's default — WRITE-THROUGH (W2-1, 2026-10):
  // the parent's URL write is the one render; the saved default is for the
  // next bare visit, which renders fresh. (This used to await the action, which
  // revalidated, and then `router.refresh()` — three renders per pick.)
  const persist = (value: string | null) => {
    if (!remember || !value) return;
    rememberRange(value);
  };
  // The URL's range counts only if the SERVER would take it — the same
  // `explicitRange` rule (both ends real dates, in order). `?from=2026-02-30`
  // renders the fallback range, so the pill must say the fallback too, not
  // echo the text the page refused (filters.md: hand the RESOLVED values back).
  const explicit = useMemo(() => explicitRange(from, to), [from, to]);

  // A bare URL shows the saved default. If Back/Forward restored this page
  // from the router cache after this tab picked a newer one, re-read it once.
  useRangeCatchUp(remember && !explicit ? fallback : undefined);

  // The effective range: the explicit one, else the passed-in fallback (the
  // saved default), else last 7 days. Drives the label, highlighted preset,
  // and calendar seed.
  const eff = useMemo(
    () => explicit ?? fallback ?? resolveDefaultRange(null, null),
    [explicit, fallback],
  );
  // Registered only when the page TOLD us its range — never the client-side
  // last-7-days guess, which may not be what the server ran.
  useRegisterResolvedView(
    "range",
    pageRange && (explicit || fallback) ? { from: eff.from, to: eff.to } : undefined,
  );
  const initial: DateRange | undefined = useMemo(
    () => ({ from: isoToLocalDate(eff.from), to: isoToLocalDate(eff.to) }),
    [eff],
  );
  const [pending, setPending] = useState<DateRange | undefined>(initial);
  // First click of an in-progress selection. While set, the next click
  // completes the range. We drive selection from the clicked day ourselves so
  // a fresh click always starts a new range instead of extending the seeded one.
  const [anchor, setAnchor] = useState<Date | null>(null);

  const label =
    quick?.shown ?? (!explicit && fallbackLabel ? fallbackLabel : presetLabel(eff.from, eff.to));
  const presetActive = activePresetKey(eff.from, eff.to);

  // `triggerDate` is the day actually clicked — we ignore react-day-picker's
  // computed range and build a deterministic two-click flow from it.
  const onCalendarSelect = (
    _range: DateRange | undefined,
    triggerDate: Date,
  ) => {
    if (anchor === null) {
      // First click: start a fresh range at the clicked day.
      setAnchor(triggerDate);
      setPending({ from: triggerDate, to: undefined });
      return;
    }
    // Second click: complete the range (order the two endpoints) and apply.
    const fromD = anchor <= triggerDate ? anchor : triggerDate;
    const toD = anchor <= triggerDate ? triggerDate : anchor;
    setPending({ from: fromD, to: toD });
    setAnchor(null);
    const fromIso = localDateToIso(fromD);
    const toIso = localDateToIso(toD);
    persist(encodePreferredRange(null, fromIso, toIso));
    onChange(fromIso, toIso);
    setOpen(false);
  };

  const today = todayIso();
  const stepBack = stepRange(eff, -1, today);
  const stepForward = stepRange(eff, 1, today);
  // Where the last step went, until the page arrives there: a second quick
  // step continues from it instead of repeating the first.
  const stepped = useRef<DateRangeValue | null>(null);
  useEffect(() => {
    stepped.current = null;
  }, [eff.from, eff.to]);
  const step = (dir: -1 | 1) => {
    const next = stepRange(stepped.current ?? eff, dir, todayIso());
    if (!next) return;
    stepped.current = next;
    persist(encodePreferredRange(null, next.from, next.to));
    setPending({ from: isoToLocalDate(next.from), to: isoToLocalDate(next.to) });
    setAnchor(null);
    onChange(next.from, next.to);
  };

  const presets = quick ? [] : DATE_PRESETS.filter((p) => !hidePresets?.includes(p.key));
  const pickPreset = (p: DatePreset) => {
    persist(p.key);
    const res = p.range(todayIso());
    if (res) onChange(res.from, res.to);
    else onChange(null, null);
    setOpen(false);
  };

  /** The quick list as drawn: the house ranges, or the caller's choices. */
  const quickRows = quick
    ? quick.options.map((o) => ({
        ...o,
        on: quick.value === o.key,
        shortcut: undefined as string | undefined,
        pick: () => {
          quick.onPick(o.key);
          setOpen(false);
        },
      }))
    : presets.map((p) => ({
        key: p.key,
        label: p.label,
        detail: undefined as string | undefined,
        on: presetActive === p.key,
        shortcut: DATE_PRESET_KEYS[p.key],
        pick: () => pickPreset(p),
      }));

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (o) {
      // Re-seed from the current range and reset the in-progress anchor.
      setPending(initial);
      setAnchor(null);
    }
  };

  useDatesTarget(
    {
      trigger: triggerRef,
      step,
      open: () => {
        byKey.current = true;
        // A bar that scrolled away: the panel hangs off the button.
        const box = triggerRef.current?.getBoundingClientRect();
        if (box && (box.top < 0 || box.bottom > window.innerHeight)) {
          triggerRef.current?.scrollIntoView({ block: "center" });
        }
        onOpenChange(true);
      },
    },
    keys,
  );

  // Shortcut mode, inside the panel: a preset or a step is one key away.
  const onPanelKey = (e: ReactKeyboardEvent) => {
    if (!shortcutsOn || e.defaultPrevented) return;
    const preset = presets.find((p) => p.key === datePresetFor(e.nativeEvent));
    const key = shortcutKey(e.nativeEvent);
    if (preset) pickPreset(preset);
    else if (key === PREV_DATES_KEY) step(-1);
    else if (key === NEXT_DATES_KEY) step(1);
    else return;
    e.preventDefault();
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          ref={triggerRef}
          {...calendarIntent}
          // The exact dates behind a preset ("Last 30 days"), in ONE place —
          // the page headers no longer restate the range (R-049).
          title={quick?.value === "none" ? undefined : `${eff.from} → ${eff.to}`}
          className={cn(
            "inline-flex max-w-full items-center gap-2 h-9 px-3.5 rounded-full border text-[13px] font-semibold transition-colors",
            explicit
              ? "border-transparent bg-module-soft-2 text-module-ink"
              : "border-line text-ink bg-surface hover:bg-surface-2",
            fullWidth && "w-full justify-between",
          )}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <CalendarDays className="w-3.5 h-3.5 shrink-0" />
            {!named && <span className="shrink-0 font-medium">{name}</span>}
            <span className="text-ink truncate">{label}</span>
          </span>
          <ChevronDown className="w-3 h-3 shrink-0 opacity-60" />
        </button>
      </PopoverTrigger>
      {/* On a phone the presets + two months were ~434px in a 375px frame and
          Saturday was cut off (W3): below `sm` the presets stack over ONE
          month, and the popover never outgrows the viewport. */}
      <PopoverContent
        align="start"
        collisionPadding={8}
        className="p-0 w-auto max-w-[calc(100vw-1rem)]"
        onKeyDown={onPanelKey}
        onOpenAutoFocus={(e) => {
          if (!byKey.current) return;
          byKey.current = false;
          e.preventDefault();
          const list = presetsRef.current;
          (
            list?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
            list?.querySelector<HTMLElement>("button")
          )?.focus();
        }}
      >
        {/* ‹ › step the SAME-length window back/forward (R-087) — "Last 7
            days" → the 7 days before them in one click. The popover stays
            open so a user can keep stepping; the header shows the result. */}
        <div className="flex items-center gap-1 border-b border-line px-1 py-1">
          <StepButton dir={-1} target={stepBack} onStep={step} />
          <span className="min-w-0 flex-1 truncate text-center text-xs tabular-nums text-ink">
            {label}
          </span>
          <StepButton dir={1} target={stepForward} onStep={step} />
        </div>
        <div className="flex flex-col sm:flex-row">
          {/* Quick ranges */}
          <div className={cn("w-full p-1 border-b sm:border-b-0 sm:border-r border-line shrink-0", quick ? "sm:w-52" : "sm:w-40")}>
            <div className="px-2 py-1.5 text-label text-ink-3">
              Quick ranges
            </div>
            <div ref={presetsRef} className="grid grid-cols-2 gap-0.5 sm:block sm:space-y-0.5">
              {quickRows.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={p.on}
                  onClick={p.pick}
                  className={cn(
                    "w-full flex items-center gap-2 px-2.5 py-2 rounded-sm text-sm hover:bg-surface-2 hover:text-ink",
                    p.on ? "bg-module-soft-2 font-semibold text-module-ink" : "text-ink-2",
                  )}
                >
                  <span className="flex-1 text-left">
                    {p.label}
                    {p.detail && (
                      <span className="block text-xs font-medium tabular-nums text-ink-2">{p.detail}</span>
                    )}
                  </span>
                  {p.on && <Check className="w-3.5 h-3.5 text-brand" />}
                  {shortcutsOn && p.shortcut && (
                    <Kbd className="hidden md:inline-flex">{p.shortcut.toUpperCase()}</Kbd>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Calendar — selecting a full range applies it directly */}
          <div className="p-3">
            <LazyCalendar
              mode="range"
              numberOfMonths={wide ? 2 : 1}
              defaultMonth={pending?.from ?? initial?.from ?? new Date()}
              selected={pending}
              onSelect={onCalendarSelect}
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** ‹ or › in the picker header; disabled (with its reason) when no step exists. */
function StepButton({
  dir,
  target,
  onStep,
}: {
  dir: -1 | 1;
  target: DateRangeValue | null;
  onStep: (dir: -1 | 1) => void;
}) {
  const Icon = dir === -1 ? ChevronLeft : ChevronRight;
  const label = target
    ? `${dir === -1 ? "Previous" : "Next"} period: ${target.from} → ${target.to}`
    : dir === -1
      ? "No earlier period"
      : "No later period — it would end after today";
  return (
    <button
      type="button"
      disabled={!target}
      onClick={() => onStep(dir)}
      aria-label={label}
      title={label}
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}
