"use client";

import { useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LazyCalendar, calendarIntent } from "@/components/ui/lazy-calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isoToLocalDate, localDateToIso, shiftIso, todayIso } from "@/lib/date-presets";
import { dayLabel } from "../results/days";

export interface PlanRange {
  from: string;
  to: string;
}

const lastOfMonth = (iso: string) => shiftIso(`${shiftIso(`${iso.slice(0, 7)}-01`, 32).slice(0, 7)}-01`, -1);
const nextMonth = (iso: string) => shiftIso(lastOfMonth(iso), 1);

/** The plan's real dates ("12 Dec to 12 Jan"): forward-looking, so its own picker and not the pages' range filter. */
export function PlanDates({ value, onChange, disabled }: { value: PlanRange | null; onChange: (next: PlanRange | null) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  // A range half-picked in the calendar: the plan keeps its dates until the second day.
  const [start, setStart] = useState<string | null>(null);
  const today = todayIso();
  const quick: Array<{ label: string; range: PlanRange }> = [
    { label: "Next 30 days", range: { from: shiftIso(today, 1), to: shiftIso(today, 30) } },
    { label: "This month", range: { from: `${today.slice(0, 7)}-01`, to: lastOfMonth(today) } },
    { label: "Next month", range: { from: nextMonth(today), to: lastOfMonth(nextMonth(today)) } },
  ];
  const pick = (range: PlanRange | null) => {
    onChange(range);
    setStart(null);
    setOpen(false);
  };
  const shown = start ? { from: start, to: start } : value;
  return (
    <Popover
      open={open}
      onOpenChange={(on) => {
        setOpen(on);
        setStart(null);
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" aria-label={value ? `Plan dates: ${dayLabel(value.from)} – ${dayLabel(value.to)}` : "Choose the plan's dates"} className="rounded-full font-medium" disabled={disabled} {...calendarIntent}>
          <CalendarDays aria-hidden />
          <span className="tabular-nums">{value ? `${dayLabel(value.from)} – ${dayLabel(value.to)}` : "Choose dates"}</span>
          <ChevronDown className="text-ink-3" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto space-y-2 p-3">
        <div className="flex flex-wrap gap-1.5">
          {quick.map((q) => (
            <Button key={q.label} type="button" size="xs" variant="outline" onClick={() => pick(q.range)}>
              {q.label}
            </Button>
          ))}
          {value && (
            <Button type="button" size="xs" variant="ghost" onClick={() => pick(null)}>
              No dates
            </Button>
          )}
        </div>
        <LazyCalendar
          mode="range"
          defaultMonth={isoToLocalDate(value?.from ?? today)}
          selected={{ from: shown ? isoToLocalDate(shown.from) : undefined, to: shown ? isoToLocalDate(shown.to) : undefined }}
          onDayClick={(d: Date) => {
            const day = localDateToIso(d);
            if (!start) return setStart(day);
            pick(day < start ? { from: day, to: start } : { from: start, to: day });
          }}
        />
        <p className="text-xs text-ink-2">{start ? `From ${dayLabel(start)}. Pick the last day.` : "Pick the first day."}</p>
      </PopoverContent>
    </Popover>
  );
}
