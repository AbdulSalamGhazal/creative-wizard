"use client";

import { FilterShell } from "@/components/filters/filter-shell";
import { FilterSearch, pillClass } from "@/components/filters/filter-pill";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { auditWholeRange, isWholeLog } from "@/lib/audit-range";
import type { DateRangeValue } from "@/lib/date-presets";
import { useDebouncedSearchParam } from "@/components/filters/use-debounced-search-param";
import { useFilterParams } from "@/components/filters/use-filter-params";
import type { FilterDef, FilterOption } from "@/components/filters/filter-model";

/**
 * The Audit log's filter bar — on `FilterShell` (D27, 2026-10). It used to be
 * a row of plain `<Link>` chips: no progress bar, no chips row, a second way
 * to filter a page. Now ONE `single` def keyed `category` (the URL param is
 * unchanged, so links into the log keep working), each option carrying its
 * event count. Since 2026-12-25 also by person, days and the name of the
 * thing. Nothing is remembered: the log opens on the last 7 days, and "Whole
 * log" is one click.
 */
export function AuditFilterBar({
  options,
  category,
  people,
  actor,
  today,
  range,
}: {
  /** Everyone with a line in the log. */
  people: readonly FilterOption[];
  actor: string | null;
  /** Today in KSA, from the server. */
  today: string;
  /** The days the page shows, resolved by the server. */
  range: DateRangeValue;
  /** Every category, labelled, with its count as the hint. */
  options: readonly FilterOption[];
  /** The category the page is filtered to, or null for all activity. */
  category: string | null;
}) {
  const { searchParams, update } = useFilterParams();
  // Any narrowing starts again from the newest line.
  const set = (entries: Record<string, string | null>) =>
    update((params) => {
      params.delete("before");
      for (const [key, value] of Object.entries(entries)) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
    });
  const [q, setQ] = useDebouncedSearchParam(searchParams.get("q") ?? "", (value) => set({ q: value }));
  const whole = isWholeLog(range, today);
  const filters: FilterDef[] = [
    {
      key: "actor",
      label: "Person",
      type: "single",
      options: people,
      value: actor,
      persist: false,
      onChange: (next) => set({ actor: next }),
    },
    {
      key: "category",
      label: "Category",
      type: "single",
      options,
      value: category,
      persist: false,
      onChange: (next) => set({ category: next }),
    },
  ];
  return (
    <FilterShell
      filters={filters}
      tier1={({ fullWidth }) => (
        <>
          <FilterSearch value={q} onChange={setQ} placeholder="Search a name…" />
          <DateRangePicker
            from={searchParams.get("from")}
            to={searchParams.get("to")}
            onChange={(from, to) => set({ from, to })}
            fallback={range}
            // Today is in it, which the preset of the same name leaves out.
            fallbackLabel="Last 7 days"
            pageRange={false}
            keys
            fullWidth={fullWidth}
          />
          <button
            type="button"
            aria-pressed={whole}
            className={pillClass(whole, fullWidth ? "w-full" : undefined)}
            onClick={() => set(whole ? { from: null, to: null } : { ...auditWholeRange(today) })}
          >
            Whole log
          </button>
        </>
      )}
    />
  );
}
