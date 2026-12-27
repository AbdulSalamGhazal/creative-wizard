"use client";

import { useFilterParams } from "@/components/filters/use-filter-params";
import { pillClass } from "@/components/filters/filter-pill";
import { int } from "@/lib/format";

export interface AuditCategoryCount {
  value: string;
  label: string;
  count: number;
}

/** The row scrolls: a pill keeps its width, and its focus ring is drawn inside. */
const PILL = "shrink-0 whitespace-nowrap focus-visible:-outline-offset-2";

/**
 * How the log splits by category, each one click from being the filter (the
 * bar's own `category` param): one row of pills over the feed, at every width.
 */
export function AuditCategories({
  categories,
  total,
  active,
}: {
  /** Only categories with a line in the log, biggest first. */
  categories: readonly AuditCategoryCount[];
  /** Every line but the ordinary sign-ins: what "All" shows. */
  total: number;
  active: string | null;
}) {
  const { update } = useFilterParams();
  const pick = (value: string | null) =>
    update((params) => {
      params.delete("before");
      if (value) params.set("category", value);
      else params.delete("category");
    });

  return (
    <div
      role="group"
      aria-label="Category"
      // One row that scrolls sideways, to the screen's edge on a phone:
      // wrapped, eleven categories stood four rows deep over the log.
      className="-mx-[var(--gutter)] flex gap-1.5 overflow-x-auto overscroll-x-contain px-[var(--gutter)] py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        aria-pressed={active === null}
        onClick={() => pick(null)}
        className={pillClass(active === null, PILL)}
      >
        All
        <span className="text-xs tabular-nums">{int(total)}</span>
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
