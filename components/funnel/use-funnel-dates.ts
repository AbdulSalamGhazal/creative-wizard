"use client";

import { useSearchParams } from "next/navigation";
import { usePathname, useRouter } from "@/lib/brand-nav";
import { encodePreferredRange } from "@/lib/date-presets";
import { useNavTransition } from "@/lib/nav-progress";
import { rememberRange } from "@/lib/pref-sync";
import {
  FUNNEL_COMPARE_DEFAULT,
  isShort,
  writeDates,
  type FunnelCompare,
  type FunnelRange,
} from "@/lib/funnel-days";

/**
 * The Funnel page's two windows, written from wherever they are picked (the
 * strip, the day table's A and B, an empty page): A is the page's own range,
 * saved like a pick in the date filter so it follows the reader to the next
 * page; B is `?against=`. `keep` is the day list on screen, held still while a
 * short range is picked out of it.
 */
export function useFunnelDates() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startNav] = useNavTransition();

  const go = (edit: (params: URLSearchParams) => void) => {
    const params = new URLSearchParams(searchParams.toString());
    edit(params);
    const qs = params.toString();
    startNav(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };

  return {
    pending,
    setRange: (r: FunnelRange, keep?: FunnelRange) => {
      const value = encodePreferredRange(null, r.from, r.to);
      if (value) rememberRange(value);
      go((params) => {
        params.set("from", r.from);
        params.set("to", r.to);
        if (keep && isShort(r)) params.set("days", writeDates(keep));
        else params.delete("days");
      });
    },
    setAgainst: (c: FunnelCompare) =>
      go((params) => {
        if (c === FUNNEL_COMPARE_DEFAULT) params.delete("against");
        else params.set("against", typeof c === "object" ? writeDates(c) : c);
      }),
  };
}
