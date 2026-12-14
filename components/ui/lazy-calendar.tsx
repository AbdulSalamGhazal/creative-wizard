"use client";

import { useEffect, useState, type ComponentProps } from "react";
import type { Calendar as CalendarType } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * The calendar, loaded when someone reaches for a date (2026-12-14). It only
 * ever shows inside a popover, but `react-day-picker` was 19 KB gz on all 26
 * pages with a date button. `calendarIntent` goes on the button that opens it,
 * so the code is usually there before the popover is.
 *
 * Hand-written rather than `next/dynamic` for two things it doesn't do: an
 * already-loaded calendar paints in the popover's FIRST frame (no flash, and
 * Radix can focus it), and a failed load says so in place — with `dynamic` a
 * dropped connection would take the whole page to its error screen.
 */
type CalendarProps = ComponentProps<typeof CalendarType>;

let loaded: typeof CalendarType | null = null;
const loadCalendar = async (): Promise<typeof CalendarType> =>
  (loaded ??= (await import("@/components/ui/calendar")).Calendar);

// A failure here is silent on purpose: opening the popover tries again and
// shows the result.
const preload = () => void loadCalendar().catch(() => {});

/** Spread on the trigger: pointing at it, touching it or tabbing to it loads. */
export const calendarIntent = { onPointerEnter: preload, onFocus: preload };

export function LazyCalendar(props: CalendarProps) {
  const [Calendar, setCalendar] = useState(() => loaded);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (Calendar || failed) return;
    let live = true;
    loadCalendar().then(
      (c) => live && setCalendar(() => c),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [Calendar, failed]);

  if (Calendar) return <Calendar {...props} />;

  // The calendar's own box (7 × 32 px cells, its 12 px padding), so the
  // popover opens at its final size and place.
  return (
    <div className="flex flex-col gap-4 p-3 md:flex-row" aria-busy={!failed}>
      {failed ? (
        <div className="flex h-[267px] w-[224px] flex-col items-center justify-center gap-3 text-center">
          <p role="alert" className="text-xs text-ink-2">
            The calendar didn&apos;t load.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setFailed(false)}>
            Try again
          </Button>
        </div>
      ) : (
        <>
          <span className="sr-only">Loading the calendar</span>
          {Array.from({ length: props.numberOfMonths ?? 1 }, (_, i) => (
            <Skeleton key={i} className="h-[267px] w-[224px]" />
          ))}
        </>
      )}
    </div>
  );
}
