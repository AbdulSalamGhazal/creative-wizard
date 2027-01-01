"use client";

import { useMemo } from "react";
import { useDebouncedSearchParam } from "@/components/filters/use-debounced-search-param";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { ExcludedToggle, FilterSearch } from "@/components/filters/filter-pill";
import { FilterShell } from "@/components/filters/filter-shell";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { useFilterParams } from "@/components/filters/use-filter-params";
import type { FilterDef } from "@/components/filters/filter-model";
import { ViewsControl } from "@/components/summary/views-control";
import type { SummaryViewRow } from "@/db/queries/summary-views";
import { ALL_PLATFORMS } from "@/lib/palette";
import { CAMPAIGN_OBJECTIVES } from "@/lib/campaign";
import {
  BUDGET_FILTERS,
  BUDGET_LEVELS,
  BUDGET_LEVEL_SHORT,
  BUDGET_SETUP_NEEDED,
} from "@/lib/campaign-budget";
import { CAMPAIGN_STATUSES, CAMPAIGN_STATUS_LABEL } from "@/lib/campaign-status";
import { rememberIncludeExcluded } from "@/lib/pref-sync";
import { AD_SETS_VIEW_PAGE, PARENT_CAMPAIGNS_VIEW_PAGE } from "@/lib/saved-view-href";

function csv(v: string | null): string[] {
  return v ? v.split(",").filter(Boolean) : [];
}

export function PortfolioFilterBar({
  level = "adset",
  defaultFrom,
  defaultTo,
  views,
  currentUserId,
  isAdmin,
  includeExcludedDefault,
  resolvedFilters,
}: {
  /**
   * Which list this bar sits on (2026-11): the AD SETS list or the CAMPAIGNS
   * list — the same filters, and each with its OWN saved views (a campaign
   * view never appears on Ad sets: the two lists have different columns).
   */
  level?: "adset" | "campaign";
  /** Effective default range (user's saved choice) for the picker label. */
  defaultFrom?: string;
  defaultTo?: string;
  /** This list's saved views (the caller reads them by this level's page key). */
  views?: SummaryViewRow[];
  currentUserId?: string;
  isAdmin?: boolean;
  /** The user's saved Excluded-toggle default (URL param overrides it). */
  includeExcludedDefault?: boolean;
  /**
   * Remembered filters, as the server resolved them for this render (URL →
   * this user's saved value for this brand → nothing). The bar reads its own
   * params through them, so the chips say what actually ran.
   */
  resolvedFilters?: Record<string, string | undefined>;

}) {
  // The shell's batching writer — the only URL writer on a migrated bar.
  // `resolvedFilters` is the server's URL→preference→default answer: a
  // remembered filter shows its chip on a bare URL, and removing that chip
  // deletes the preference instead of resurrecting it.
  const { searchParams, update, get } = useFilterParams(resolvedFilters);

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  // Effective Excluded state: explicit URL param wins, else the saved
  // per-user preference the server resolved into `includeExcludedDefault`.
  const rawIncludeExcluded = searchParams.get("includeExcluded");
  const includeExcluded =
    rawIncludeExcluded !== null
      ? rawIncludeExcluded === "1"
      : (includeExcludedDefault ?? false);
  const platforms = useMemo(
    () => csv(get("platforms")),
    [get],
  );
  const objectives = useMemo(
    () => csv(get("objectives")),
    [get],
  );
  const statuses = useMemo(
    () => csv(get("statuses")),
    [get],
  );
  const qParam = searchParams.get("q") ?? "";
  const budget = searchParams.get("budget");

  // Debounced campaign search — the shared hook (echo-guarded writes).
  const [qLocal, setQLocal] = useDebouncedSearchParam(
    qParam,
    (trimmed) =>
      update((next) => {
        if (trimmed) next.set("q", trimmed);
        else next.delete("q");
      }),
    300,
  );

  const setRange = (f: string | null, t: string | null) => {
    update((next) => {
      if (f) next.set("from", f);
      else next.delete("from");
      if (t) next.set("to", t);
      else next.delete("to");
    });
  };

  /** The shell hands back the WHOLE next value of a multi filter. */
  const writeMulti = (key: string, values: readonly string[]) =>
    update((next) => {
      if (values.length === 0) next.delete(key);
      else next.set(key, values.join(","));
    });

  const toggleExcluded = () => {
    const nextOn = !includeExcluded;
    rememberIncludeExcluded(nextOn); // remember as this user's default
    update((next) => {
      next.set("includeExcluded", nextOn ? "1" : "0");
    });
  };

  // ── TIER 2: one entry each; the shell derives panel, chips, badge, sheet ──
  const filters: FilterDef[] = [
    {
      key: "objectives",
      label: "Objectives",
      type: "multi",
      options: CAMPAIGN_OBJECTIVES.map((o) => ({ value: o, label: o })),
      values: objectives,
      onChange: (next) => writeMulti("objectives", next),
    },
    {
      key: "statuses",
      label: "Status",
      type: "multi",
      options: CAMPAIGN_STATUSES.map((s) => ({
        value: s,
        label: CAMPAIGN_STATUS_LABEL[s] ?? s,
      })),
      values: statuses,
      onChange: (next) => writeMulti("statuses", next),
    },
    // CBO / ABO, or the campaigns an upload would refuse.
    // Not remembered — a sticky "needed" would hide the rest of the list.
    {
      key: "budget",
      label: "Budget",
      type: "single",
      persist: false,
      options: [
        ...BUDGET_LEVELS.map((l) => ({ value: l, label: BUDGET_LEVEL_SHORT[l] })),
        { value: "needed", label: BUDGET_SETUP_NEEDED },
        // Only an older link or saved view still asks for it.
        ...(budget === "set" ? [{ value: "set", label: "Set up" }] : []),
      ],
      value: BUDGET_FILTERS.find((v) => v === budget) ?? null,
      onChange: (next) =>
        update((p) => {
          if (next) p.set("budget", next);
          else p.delete("budget");
        }),
    },
  ];


  return (
    <FilterShell
      filters={filters}
      tier1={({ fullWidth }) => (
        <>
          {views && currentUserId ? (
            <ViewsControl
              views={views}
              currentUserId={currentUserId}
              isAdmin={isAdmin ?? false}
              page={level === "campaign" ? PARENT_CAMPAIGNS_VIEW_PAGE : AD_SETS_VIEW_PAGE}
              clearLabel={
                level === "campaign"
                  ? "Show all campaigns (ignore default)"
                  : "Show all ad sets (ignore default)"
              }
            />
          ) : null}
          <FilterSearch
              value={qLocal}
              onChange={setQLocal}
              placeholder={level === "campaign" ? "Search campaigns…" : "Search ad sets…"}
          />
          <DateRangePicker
            from={from}
            to={to}
            onChange={setRange}
            remember
            fullWidth={fullWidth}
            fallback={
              defaultFrom && defaultTo ? { from: defaultFrom, to: defaultTo } : undefined
            }
          />
          <PlatformsPill
            options={ALL_PLATFORMS}
            selected={platforms}
            onToggle={(p) =>
              writeMulti(
                "platforms",
                platforms.includes(p) ? platforms.filter((v) => v !== p) : [...platforms, p],
              )
            }
            fullWidth={fullWidth}
          />
        </>
      )}
      toolbar={({ fullWidth }) => (
        <>
          {/* The Columns dropdown that lived here is GONE (2026-10): columns
              belong to the TABLE, which now carries its own corner control. */}
          <ExcludedToggle on={includeExcluded} onToggle={toggleExcluded} fullWidth={fullWidth} />
        </>
      )}
    />
  );
}
