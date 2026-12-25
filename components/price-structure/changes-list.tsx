import { ArrowRight } from "lucide-react";
import type { Change } from "@/price-structure/changes";

/** What differs between two setups, grouped by product: the thing, what it is now, what it becomes. */
export function ChangesList({ changes, fromLabel, toLabel }: { changes: readonly Change[]; fromLabel: string; toLabel: string }) {
  const groups: Array<{ where: string; items: Change[] }> = [];
  for (const c of changes) {
    const g = groups.find((x) => x.where === c.where);
    if (g) g.items.push(c);
    else groups.push({ where: c.where, items: [c] });
  }
  if (groups.length === 0) return <p className="text-xs text-ink-2">Nothing you can see changes.</p>;
  return (
    <div className="relative -mx-2 max-h-[50vh] space-y-3 overflow-y-auto rounded-md px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50" tabIndex={0} role="region" aria-label="Changes">
      {groups.map((g) => (
        <section key={g.where}>
          <h3 className="text-xs font-medium text-ink">
            <bdi>{g.where}</bdi>
          </h3>
          <ul className="mt-1 divide-y divide-line border-t border-line">
            {g.items.map((c) => (
              <li key={c.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-xs">
                <span className="min-w-0 flex-1 basis-32 text-ink-2">
                  <bdi>{c.what}</bdi>
                </span>
                <span className="inline-flex min-w-0 flex-wrap items-baseline justify-end gap-x-1.5 tabular-nums">
                  <span className="sr-only">{fromLabel}</span>
                  <span className="break-words text-ink-2" dir="auto">{c.from}</span>
                  <ArrowRight className="size-3 shrink-0 self-center text-ink-3" aria-hidden />
                  <span className="sr-only">{toLabel}</span>
                  <span className="break-words text-ink" dir="auto">{c.to}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
