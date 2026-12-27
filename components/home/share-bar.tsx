import { pct1 } from "@/price-structure/format";
import { cn } from "@/lib/utils";

export interface SharePart {
  key: string;
  label: string;
  color: string;
  /** A share of the whole, 0..1. A loss (below zero) has no room in the bar: its share is told below it. */
  value: number;
}

/** One bar cut into its shares, each named with its figure under it. */
export function ShareBar({ parts, className }: { parts: readonly SharePart[]; className?: string }) {
  const drawn = parts.filter((p) => p.value > 0);
  const total = drawn.reduce((sum, p) => sum + p.value, 0);
  return (
    <div className={cn("mt-3", className)}>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {drawn.map((p) => (
          <span
            key={p.key}
            className="min-w-0.5 rounded-xs"
            title={`${p.label} ${pct1(p.value)}`}
            style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="size-2.5 rounded-xs" style={{ background: p.color }} aria-hidden />
            {p.label}
            <span className={cn("font-semibold tabular-nums", p.value < 0 ? "text-neg" : "text-ink")}>{pct1(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
