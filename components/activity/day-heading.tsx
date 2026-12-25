import { Chip } from "@/components/ui/chip";

/**
 * A day in a feed (audit log, notifications, all comments): its name, how many
 * lines it holds when that is known, and a hairline to the edge.
 */
export function DayHeading({ label, count }: { label: string; count?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <h2 className="text-sm font-bold text-ink">{label}</h2>
      {count && <Chip className="tabular-nums">{count}</Chip>}
      <span aria-hidden className="h-px flex-1 bg-line-2" />
    </div>
  );
}
