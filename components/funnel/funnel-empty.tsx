"use client";

import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { useFunnelDates } from "@/components/funnel/use-funnel-dates";
import { useFilterScope } from "@/lib/filter-scope";
import { addDays, dayCount } from "@/lib/period";
import { dayRange, longDate } from "@/lib/format";

/** No results on these dates: the last ones there are, one press away. */
export function FunnelEmpty({ from, to, lastDay }: { from: string; to: string; lastDay: string | null }) {
  const { pending, setRange } = useFunnelDates();
  const scope = useFilterScope();
  const title = `No ad results on ${dayRange(from, to)}`;
  if (!lastDay) return <EmptyState title={title} kind="filtered" size="lg" />;

  const target = { from: addDays(lastDay, 1 - dayCount(from, to)), to: lastDay };
  return (
    <EmptyState
      title={title}
      size="lg"
      hint={`The last day with results is ${longDate(lastDay)}.`}
      action={
        <>
          <Button
            type="button"
            size="sm"
            disabled={pending}
            onClick={() => setRange(target)}
          >
            Go to {dayRange(target.from, target.to)}
          </Button>
          {scope?.active && (
            <Button type="button" size="sm" variant="outline" onClick={scope.clear}>
              Clear filters
            </Button>
          )}
        </>
      }
    />
  );
}
