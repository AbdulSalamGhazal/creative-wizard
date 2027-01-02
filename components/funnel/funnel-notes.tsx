import { Info } from "lucide-react";
import { dayRange, monthDay, plural } from "@/lib/format";
import { FUNNEL_STAGE_LABEL, drawnStages } from "@/lib/funnel-drop";
import { daysOf, type FunnelDayRow, type FunnelRange, type FunnelSum } from "@/lib/funnel-days";
import type { SilentSteps } from "@/lib/funnel-totals";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";

const STEPS = ["landingPageViews", "addToCart", "addPayment"] as const;

/** What is missing from the numbers below, said once. Nothing missing: nothing. */
export function FunnelNotes({
  now,
  before,
  silent,
  range,
  compare,
  current,
  previous,
}: {
  now: readonly FunnelDayRow[];
  before: readonly FunnelDayRow[];
  silent: SilentSteps;
  range: FunnelRange;
  compare: FunnelRange | null;
  current: FunnelSum;
  previous: FunnelSum | null;
}) {
  const notes: string[] = [];
  const drawn = drawnStages(current);
  const missing = STEPS.filter((k) => !drawn.includes(k)).map((k) => FUNNEL_STAGE_LABEL[k]);
  if (missing.length > 0)
    notes.push(`${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not in these uploads.`);
  for (const p of new Set([...silent.addToCart, ...silent.addPayment])) {
    const zero = (["addToCart", "addPayment"] as const)
      .filter((k) => silent[k].includes(p))
      .map((k) => FUNNEL_STAGE_LABEL[k])
      .join(" and ");
    notes.push(
      `${PLATFORM_LABEL[p as PlatformKey] ?? p} has conversions but zero ${zero} on all of these days: read as not reported.`,
    );
  }
  if (compare && !previous)
    notes.push(`No results on ${dayRange(compare.from, compare.to)}, so there is nothing to compare with.`);
  for (const [w, rows] of [
    [range, now],
    [previous ? compare : null, before],
  ] as const) {
    if (!w || w.from === w.to) continue;
    const have = new Set(rows.map((r) => r.date));
    const gaps = daysOf(w).filter((d) => !have.has(d));
    if (gaps.length === 0) continue;
    const days = gaps.length <= 3 ? gaps.map(monthDay).join(", ") : plural(gaps.length, "day");
    notes.push(
      `${days} ${gaps.length === 1 ? "has" : "have"} no results: ${dayRange(w.from, w.to)} holds ${plural(have.size, "day")}, not ${have.size + gaps.length}.`,
    );
  }
  if (previous && previous.days !== current.days)
    notes.push(
      `${plural(current.days, "day")} of results against ${previous.days}, so counts are compared per day.`,
    );
  if (notes.length === 0) return null;
  return (
    <ul className="space-y-1 text-xs text-ink-2">
      {notes.map((n) => (
        <li key={n} className="flex items-start gap-1.5">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden />
          {n}
        </li>
      ))}
    </ul>
  );
}
