"use client";

import { Package, Shapes, Tag } from "lucide-react";
import { useMemo } from "react";
import { useFilterParams } from "@/components/filters/use-filter-params";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { STRIP_FILTER_KEYS, type StripFilterKey } from "@/lib/filter-keys";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { ExcludedToggle } from "@/components/filters/filter-pill";
import { FilterShell } from "@/components/filters/filter-shell";
import type { FilterDef } from "@/components/filters/filter-model";
import { ALL_PLATFORMS, PLATFORMS_WITH_CREATIVES, TYPE_OPTIONS } from "@/lib/palette";
import { rememberIncludeExcluded } from "@/lib/pref-sync";

const TYPES = TYPE_OPTIONS;

interface FilterStripProps {
  /** Product options for the Products filter. Empty → dropdown shows a hint. */
  products?: Array<{ id: string; name: string }>;
  /** Angle options for the Angles filter. */
  angles?: string[];
  /** Hide the Type filter — e.g. on the video-only diagnostics page. */
  hideType?: boolean;
  /** Hide the Angles filter — the Angles and Types pages compare angles and
   *  types themselves, so neither filters them (2026-12). */
  hideAngles?: boolean;
  /**
   * Which platforms the Platform filter offers. `"creative"` narrows it to
   * `PLATFORMS_WITH_CREATIVES` — for the creative-granularity pages (by-angle,
   * by-type, Video, Launches) and for /funnel, which excludes google wholesale.
   * Default `"all"`: the brand-level pages (Dashboard, Trends over-time).
   */
  platformScope?: "all" | "creative";
  /** The effective default range (user's saved choice) for the picker label. */
  defaultFrom?: string;
  defaultTo?: string;
  /** Persist the picked range as the user's global default. Off for pages where
   *  the date means something page-specific (e.g. Launches = launch cohort). */
  rememberDate?: boolean;
  /** The date control's own word (default "Date") — Fatigue's is
   *  "Launched between" (list 13.18). */
  dateName?: string;
  /** The user's saved Excluded-toggle default (URL param overrides it). */
  includeExcludedDefault?: boolean;
  /**
   * The filters THIS page's queries apply (D20). Only these are remembered
   * and resolved; default: all four (minus Type when `hideType`).
   */
  applies?: readonly StripFilterKey[];
  /**
   * Remembered filters as the server resolved them for this render
   * (`resolveStripFilters`: URL → saved preference → nothing). The strip reads
   * its params through them, so a remembered filter shows on a bare URL and
   * removing it deletes the preference.
   */
  resolvedFilters?: Record<string, string | undefined>;
  /** A page's own tier-1 control, right after the dates (Funnel: what the
   *  dates are compared with). */
  afterDate?: React.ReactNode;
}

function csv(v: string | null): string[] {
  return v ? v.split(",").filter(Boolean) : [];
}

export function FilterStrip({
  products = [],
  angles = [],
  includeExcludedDefault,
  hideType = false,
  hideAngles = false,
  platformScope = "all",
  defaultFrom,
  defaultTo,
  rememberDate = true,
  dateName,
  applies,
  resolvedFilters,
  afterDate,
}: FilterStripProps = {}) {
  // The house URL writer (D20): writes compose within a tick, the progress bar
  // shows, and every change to a remembered key is written through — the
  // same mechanism every FilterShell page uses, sharing keys with them.
  const { searchParams, update, get } = useFilterParams(resolvedFilters);
  // Which of the strip's filters THIS page's queries apply (D20): only these
  // are remembered — the shell writes through exactly the defs marked so.
  const remembered: readonly StripFilterKey[] =
    applies ??
    STRIP_FILTER_KEYS.filter(
      (k) => !(hideType && k === "types") && !(hideAngles && k === "angles"),
    );

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const platformsParam = get("platforms");
  // Effective Excluded state: explicit URL param wins, else the saved
  // per-user preference the server resolved into `includeExcludedDefault`.
  const rawIncludeExcluded = searchParams.get("includeExcluded");
  const includeExcluded =
    rawIncludeExcluded !== null
      ? rawIncludeExcluded === "1"
      : (includeExcludedDefault ?? false);
  const productIds = csv(get("productIds"));
  const types = hideType ? [] : csv(get("types"));
  const selectedAngles = hideAngles ? [] : csv(get("angles"));

  const selectedPlatforms = useMemo(
    () => (platformsParam ? platformsParam.split(",").filter(Boolean) : []),
    [platformsParam],
  );

  const applyRange = (nextFrom: string | null, nextTo: string | null) => {
    update((next) => {
      if (nextFrom) next.set("from", nextFrom);
      else next.delete("from");
      if (nextTo) next.set("to", nextTo);
      else next.delete("to");
    });
  };

  const togglePlatform = (value: string) => {
    const set = new Set(selectedPlatforms);
    if (set.has(value)) set.delete(value);
    else set.add(value);
    update((next) => {
      if (set.size === 0) next.delete("platforms");
      else next.set("platforms", [...set].join(","));
    });
  };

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

  // The offered set: narrowed on creative-granularity pages (and /funnel).
  const platformOptions =
    platformScope === "creative" ? PLATFORMS_WITH_CREATIVES : ALL_PLATFORMS;

  // Tier 2 (Ads list 18.14, 2026-12): Products, Type and Angles live behind
  // the house Filters button, the date and the platforms stay in view. Clear
  // is the shell's — it clears these defs and nothing else (D19).
  const filters: FilterDef[] = [
    {
      key: "productIds",
      label: "Products",
      icon: Package,
      type: "multi",
      options: products.map((p) => ({ value: p.id, label: p.name })),
      values: productIds,
      onChange: (next) => writeMulti("productIds", next),
      emptyHint: "No products yet",
      persist: remembered.includes("productIds"),
    },
    ...(hideType
      ? []
      : [
          {
            key: "types",
            label: "Type",
            icon: Shapes,
            type: "multi" as const,
            options: TYPES.map((t) => ({ value: t.value, label: t.label })),
            values: types,
            onChange: (next: string[]) => writeMulti("types", next),
            persist: remembered.includes("types"),
          },
        ]),
    ...(hideAngles
      ? []
      : [
          {
            key: "angles",
            label: "Angles",
            icon: Tag,
            type: "multi" as const,
            options: angles.map((a) => ({ value: a, label: a })),
            values: selectedAngles,
            onChange: (next: string[]) => writeMulti("angles", next),
            emptyHint: "No angles yet",
            persist: remembered.includes("angles"),
          },
        ]),
  ];

  return (
    <FilterShell
      filters={filters}
      tier1={({ fullWidth }) => (
        <>
          <DateRangePicker
            from={from}
            to={to}
            onChange={applyRange}
            remember={rememberDate}
            name={dateName}
            fullWidth={fullWidth}
            fallback={defaultFrom && defaultTo ? { from: defaultFrom, to: defaultTo } : undefined}
          />
          {afterDate}
          <PlatformsPill
            options={platformOptions}
            selected={selectedPlatforms}
            onToggle={togglePlatform}
            fullWidth={fullWidth}
          />
        </>
      )}
      toolbar={({ fullWidth }) => (
        <ExcludedToggle on={includeExcluded} onToggle={toggleExcluded} fullWidth={fullWidth} />
      )}
    />
  );
}
