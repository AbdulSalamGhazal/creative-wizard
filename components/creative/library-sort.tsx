"use client";

import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pillClass } from "@/components/filters/filter-pill";
import { writeLibrarySort } from "@/components/creative/use-library-sort";
import type { CreativeSort } from "@/lib/creative-sort";

const SORT_LABEL: Record<CreativeSort, string> = {
  "launched-desc": "Recently launched",
  "launched-asc": "Earliest launched",
  "name-asc": "Name A→Z",
  "name-desc": "Name Z→A",
  "product-asc": "Product A→Z",
  "product-desc": "Product Z→A",
  "type-asc": "Type A→Z",
  "type-desc": "Type Z→A",
  "status-asc": "Status A→Z",
  "status-desc": "Status Z→A",
  "angle-asc": "First angle A→Z",
  "angle-desc": "First angle Z→A",
  "spend7-desc": "Spend, last 7 days (high→low)",
  "spend7-asc": "Spend, last 7 days (low→high)",
  "spend-desc": "Lifetime spend (high→low)",
  "spend-asc": "Lifetime spend (low→high)",
  "priority-desc": "Priority (high→low)",
  "priority-asc": "Priority (low→high)",
  "stage-asc": "Stage (TOF→BOF)",
  "stage-desc": "Stage (BOF→TOF)",
  "created-desc": "Recently added",
};

/** Curated subset shown in the Sort dropdown; column headers cover the rest. */
const DROPDOWN_SORTS: CreativeSort[] = [
  "launched-desc",
  "launched-asc",
  "name-asc",
  "name-desc",
  "spend7-desc",
  "spend-desc",
  "created-desc",
];

/** The Library's Sort menu, in the list's own title row (table and cards). */
export function LibrarySort({ sort }: { sort: CreativeSort }) {
  // Shallow (D12): the list re-orders from the URL, no server render.
  const setSort = (s: CreativeSort) => writeLibrarySort(s);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={pillClass(false, "h-8")}
        >
          <span className="inline-flex min-w-0 items-center gap-2">
            <span className="shrink-0">Sort</span>
            <span className="truncate font-semibold text-ink">{SORT_LABEL[sort]}</span>
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 text-ink-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {DROPDOWN_SORTS.map((s) => (
          <DropdownMenuItem key={s} onSelect={() => setSort(s)}>
            <span className="flex-1">{SORT_LABEL[s]}</span>
            {sort === s && <Check className="h-3.5 w-3.5 text-brand" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
