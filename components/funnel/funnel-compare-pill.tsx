"use client";

import { DateRangePicker } from "@/components/filters/date-range-picker";
import { useFunnelDates } from "@/components/funnel/use-funnel-dates";
import { dayRange } from "@/lib/format";
import { presetLabel } from "@/lib/date-presets";
import {
  FUNNEL_COMPARES,
  FUNNEL_COMPARE_DEFAULT,
  compareDates,
  parseCompare,
  type FunnelCompare,
  type FunnelCompareKind,
} from "@/lib/funnel-days";

/**
 * What the Funnel page's dates are read against (`?against=`), in the app's
 * own date picker: the previous period unless another choice or dates on the
 * calendar are picked. A second window, not a filter, so Clear never touches
 * it and it is not remembered.
 */
export function FunnelComparePill({
  from,
  to,
  value,
}: {
  from: string;
  to: string;
  /** The choice the page RAN. */
  value: FunnelCompare;
}) {
  const { setAgainst } = useFunnelDates();
  const range = { from, to };
  const single = from === to;
  const custom = typeof value === "object" ? value : null;
  const dates = compareDates(range, value);
  const label: Record<FunnelCompareKind, string> = {
    before: "Previous period",
    weekday: single ? "Same day last week" : "Same weekdays before",
    none: "Nothing",
  };

  return (
    <DateRangePicker
      name="Against"
      pageRange={false}
      from={custom?.from ?? null}
      to={custom?.to ?? null}
      fallback={dates ?? compareDates(range, FUNNEL_COMPARE_DEFAULT) ?? undefined}
      onChange={(a, b) => setAgainst(a && b ? { from: a, to: b } : FUNNEL_COMPARE_DEFAULT)}
      quick={{
        options: FUNNEL_COMPARES.map((key) => {
          const d = compareDates(range, key);
          return { key, label: label[key], detail: d ? dayRange(d.from, d.to) : undefined };
        }),
        value: typeof value === "string" ? value : null,
        onPick: (key) => setAgainst(parseCompare(key) ?? FUNNEL_COMPARE_DEFAULT),
        shown: custom
          ? presetLabel(custom.from, custom.to)
          : value === "none"
            ? "nothing"
            : label[value as FunnelCompareKind].toLowerCase(),
      }}
    />
  );
}
