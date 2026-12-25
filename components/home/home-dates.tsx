"use client";

import { useSearchParams } from "next/navigation";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { useRouter } from "@/lib/brand-nav";
import type { DateRangeValue } from "@/lib/date-presets";
import { useNavTransition } from "@/lib/nav-progress";

/**
 * Home's one control. Its dates are never remembered: the page opens on this
 * month so far every time (list 6.7).
 */
export function HomeDates({ from, to, resolved }: { from: string | null; to: string | null; resolved: DateRangeValue }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [, startNav] = useNavTransition();
  return (
    <FilterShell
      filters={[]}
      tier1={({ fullWidth }) => (
        <DateRangePicker
          from={from}
          to={to}
          fallback={resolved}
          fullWidth={fullWidth}
          hidePresets={["lifetime"]}
          onChange={(f, t) => {
            const p = new URLSearchParams(sp.toString());
            for (const [k, v] of [["from", f], ["to", t]] as const) {
              if (v) p.set(k, v);
              else p.delete(k);
            }
            startNav(() => router.push(`?${p.toString()}`, { scroll: false }));
          }}
        />
      )}
    />
  );
}
