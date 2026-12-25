"use client";

import { useFilterParams } from "@/components/filters/use-filter-params";
import { pillClass } from "@/components/filters/filter-pill";
import { panelClass } from "@/components/ui/panel";
import { int } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface AuditCategoryCount {
  value: string;
  label: string;
  count: number;
}

/** The row scrolls: a pill keeps its width, and its focus ring is drawn inside. */
const PILL = "shrink-0 whitespace-nowrap focus-visible:-outline-offset-2";

/**
 * How the log splits by category, each one click from being the filter (the
 * bar's own `category` param). Pills over the feed on a narrow page (`pills`),
 * a card of bars beside it on a wide one (`bars`): the same counts, drawn once
 * per width.
 */
export function AuditCategories({
  view,
  categories,
  active,
}: {
  view: "pills" | "bars";
  /** Only categories with a line in the log, biggest first. */
  categories: readonly AuditCategoryCount[];
  active: string | null;
}) {
  const { update } = useFilterParams();
  const pick = (value: string | null) =>
    update((params) => {
      params.delete("before");
      if (value) params.set("category", value);
      else params.delete("category");
    });
  const max = Math.max(1, ...categories.map((c) => c.count));

  if (view === "pills") {
    return (
      <div role="group" aria-label="Category" // One row that scrolls sideways, to the screen's edge on a phone:
        // wrapped, eleven categories stood four rows deep over the log.
        className="-mx-[var(--gutter)] flex gap-1.5 overflow-x-auto overscroll-x-contain px-[var(--gutter)] py-0.5 [scrollbar-width:none] @5xl/main:hidden [&::-webkit-scrollbar]:hidden">
        <button
          type="button"
          aria-pressed={active === null}
          onClick={() => pick(null)}
          className={pillClass(active === null, PILL)}
        >
          All
        </button>
        {categories.map((c) => (
          <button
            key={c.value}
            type="button"
            aria-pressed={active === c.value}
            onClick={() => pick(active === c.value ? null : c.value)}
            className={pillClass(active === c.value, PILL)}
          >
            {c.label}
            <span className="text-xs tabular-nums">{int(c.count)}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <section className={cn(panelClass(), "hidden self-start @5xl/main:block")}>
      <h2 className="mb-2 text-base font-bold tracking-tight text-ink">By category</h2>
      <ul className="-mx-2">
        {categories.map((c) => (
          <li key={c.value}>
            <button
              type="button"
              aria-pressed={active === c.value}
              onClick={() => pick(active === c.value ? null : c.value)}
              className={cn(
                "w-full rounded-md px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-surface-2",
                active === c.value && "bg-module-soft-2",
              )}
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-ink">{c.label}</span>
                <span className="font-semibold tabular-nums text-ink">{int(c.count)}</span>
              </span>
              <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-surface-3">
                <span
                  className="block h-full rounded-full bg-module"
                  style={{ width: `${Math.max(2, (c.count / max) * 100)}%` }}
                />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
