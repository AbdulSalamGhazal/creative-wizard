"use client";

import { LayoutGrid, Star, Table as TableIcon } from "lucide-react";
import { ALL_PLATFORMS, PLATFORM_LABEL, TYPE_OPTIONS } from "@/lib/palette";
import { useDebouncedSearchParam } from "@/components/filters/use-debounced-search-param";
import { FilterSearch } from "@/components/filters/filter-pill";
import { FilterShell, PanelField, PanelPill } from "@/components/filters/filter-shell";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PlatformsPill } from "@/components/filters/platforms-pill";
import { useFilterParams } from "@/components/filters/use-filter-params";
import type { FilterDef } from "@/components/filters/filter-model";
import {
  creativeViewValues,
  type CreativeView,
} from "@/lib/creative-sort";
import { CREATIVE_STATUSES, STATUS_LABEL } from "@/lib/creative-status";
import {
  STAGE_FILTER_VALUES,
  stageFilterLabel,
} from "@/lib/funnel-stages";
import {
  PRIORITY_FILTER_LABEL,
  PRIORITY_FILTER_VALUES,
  type PriorityFilterValue,
} from "@/lib/priority";
import { int } from "@/lib/format";
import { ViewsControl, ViewsPanel } from "@/components/summary/views-control";
import type { SummaryViewRow } from "@/db/queries/summary-views";
import { ExcludedParamToggle } from "@/components/filters/excluded-param-toggle";

interface Props {
  /** Effective Excluded-toggle state (URL param → saved pref → hidden). */
  includeExcluded: boolean;
  /** With how many creatives each has — the side panel says it. */
  products: Array<{ id: string; name: string; creatives: number }>;
  angles: string[];
  views: SummaryViewRow[];
  currentUserId: string;
  isAdmin: boolean;
  /**
   * Remembered filters, as the server resolved them for this render (URL →
   * this user's saved value for this brand → nothing). The bar reads its own
   * params through them, so the chips say what actually ran.
   */
  resolvedFilters?: Record<string, string | undefined>;
  /** The list, which the side panel sits beside. */
  children: React.ReactNode;
}

const TYPES = TYPE_OPTIONS;

// Dynamic creative status (new|active|pause|terminated), labelled via the
// shared STATUS_LABEL map.
const STATUSES = CREATIVE_STATUSES.map((value) => ({
  value,
  label: STATUS_LABEL[value],
}));

export function LibraryFilterBar({
  products,
  angles,
  views,
  currentUserId,
  isAdmin,
  includeExcluded,
  resolvedFilters,
  children,
}: Props) {
  // The shell's batching writer — the only URL writer on a migrated bar.
  // `resolvedFilters` is the server's URL→preference→default answer: a
  // remembered filter shows its chip on a bare URL, and removing that chip
  // deletes the preference instead of resurrecting it.
  const { searchParams, update, get } = useFilterParams(resolvedFilters);

  const productIds = csvParam(get("productIds"));
  const types = csvParam(get("types"));
  const statuses = csvParam(get("statuses"));
  const platforms = csvParam(get("platforms"));
  const selectedAngles = csvParam(get("angles"));
  const priorities = csvParam(get("priorities"));
  const stages = csvParam(get("stages"));
  const viewParam = (searchParams.get("view") ?? "table") as CreativeView;
  const view = creativeViewValues.includes(viewParam) ? viewParam : "table";

  // Debounced `?q=` (the shared hook: instant typing, echo-guarded writes).
  const [qInput, setQInput] = useDebouncedSearchParam(searchParams.get("q") ?? "", (trimmed) =>
    update((next) => {
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
    }),
  );

  /** The shell hands back the WHOLE next value of a multi filter. */
  const writeMulti = (key: string, values: readonly string[]) =>
    update((next) => {
      if (values.length === 0) next.delete(key);
      else next.set(key, values.join(","));
    });

  const setView = (v: CreativeView) =>
    update((next) => {
      // Table is the default, so it carries no param; grid is the opt-in.
      if (v === "table") next.delete("view");
      else next.set("view", v);
    });

  // ── TIER 2: one entry each; the shell derives panel, chips, badge, sheet ──
  // The status FACET STRIP above the list writes these same params — it is a
  // summary of the listing, not a second filter bar, so its chips simply light
  // up the shell's `statuses` chip too.
  const filters: FilterDef[] = [
    {
      key: "productIds",
      label: "Products",
      type: "multi",
      options: products.map((p) => ({
        value: p.id,
        label: p.name,
        hint: int(p.creatives),
      })),
      values: productIds,
      onChange: (next) => writeMulti("productIds", next),
      emptyHint: "No products yet",
      panel: "list",
    },
    {
      key: "types",
      label: "Type",
      type: "multi",
      options: TYPES.map((t) => ({ value: t.value, label: t.label })),
      values: types,
      onChange: (next) => writeMulti("types", next),
    },
    {
      key: "statuses",
      label: "Status",
      type: "multi",
      options: STATUSES.map((s) => ({ value: s.value, label: s.label })),
      values: statuses,
      onChange: (next) => writeMulti("statuses", next),
    },
    {
      key: "angles",
      label: "Angles",
      type: "multi",
      options: angles.map((a) => ({ value: a, label: a })),
      values: selectedAngles,
      onChange: (next) => writeMulti("angles", next),
      emptyHint: "No angles yet",
      panel: "list",
    },
    {
      key: "priorities",
      label: "Priority",
      type: "multi",
      options: PRIORITY_FILTER_VALUES.map((v) => ({
        value: v,
        label: PRIORITY_FILTER_LABEL[v as PriorityFilterValue],
        pill: v === "unrated" ? undefined : <PriorityMark value={Number(v)} />,
      })),
      values: priorities,
      onChange: (next) => writeMulti("priorities", next),
    },
    {
      key: "stages",
      label: "Stage",
      type: "multi",
      options: STAGE_FILTER_VALUES.map((v) => ({ value: v, label: stageFilterLabel(v) })),
      values: stages,
      onChange: (next) => writeMulti("stages", next),
    },
  ];

  const togglePlatform = (p: (typeof ALL_PLATFORMS)[number]) =>
    writeMulti(
      "platforms",
      platforms.includes(p) ? platforms.filter((v) => v !== p) : [...platforms, p],
    );
  const viewsProps = {
    views,
    currentUserId,
    isAdmin,
    page: "creatives",
    clearLabel: "Show all creatives (ignore default)",
  };

  return (
    <FilterShell
      filters={filters}
      tier1={({ fullWidth, inPanelClass }) => (
        <>
          {/* A view switch, not a filter — kept in tier 1 beside search. */}
          <div className={inPanelClass}>
            <ViewsControl {...viewsProps} />
          </div>
          <FilterSearch
              value={qInput}
              onChange={setQInput}
              placeholder="Search name, angle, notes…"
          />
          <div className={inPanelClass}>
            <PlatformsPill
              options={ALL_PLATFORMS}
              selected={platforms}
              onToggle={togglePlatform}
              fullWidth={fullWidth}
            />
          </div>
        </>
      )}
      side={{
        label: "Views and filters",
        top: <ViewsPanel {...viewsProps} />,
        // Tier 1 wherever it is drawn: Clear leaves it alone.
        bottom: (
          <PanelField
            label="Platform"
            count={platforms.length}
            tip={
              <InfoTip label="What the platform changes">
                Every creative stays in the list. The numbers and the status on each row follow the
                chosen platforms.
              </InfoTip>
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {ALL_PLATFORMS.map((p) => (
                <PanelPill
                  key={p}
                  on={platforms.includes(p)}
                  onToggle={() => togglePlatform(p)}
                  label={PLATFORM_LABEL[p]}
                  icon={<PlatformLogo platform={p} />}
                />
              ))}
            </div>
          </PanelField>
        ),
        chips:
          platforms.length === 0
            ? []
            : [
                {
                  key: "platforms",
                  label: `Platform: ${platformsText(platforms)}`,
                  lead: {
                    prefix: "Platform: ",
                    icon: <PlatformLogo platform={platforms[0]!} />,
                    value: platformsText(platforms),
                  },
                  onRemove: () => writeMulti("platforms", []),
                },
              ],
        children,
      }}
      toolbar={({ fullWidth }) => (
        <>
          {/* A view switch and the data-scope toggle — never filters, so
              Clear skips them. Sort sits in the list's own title row. */}
          <ExcludedParamToggle on={includeExcluded} fullWidth={fullWidth} />
          <SegmentedControl<CreativeView>
            ariaLabel="Show the creatives as"
            value={view}
            onChange={setView}
            options={[
              { value: "table", label: "List", icon: <TableIcon className="h-3.5 w-3.5" /> },
              { value: "grid", label: "Cards", icon: <LayoutGrid className="h-3.5 w-3.5" /> },
            ]}
          />
        </>
      )}
    />
  );
}

/** "TikTok", or "TikTok +2" — the chips' own wording. */
function platformsText(platforms: readonly string[]): string {
  const [first, ...rest] = platforms;
  const name = PLATFORM_LABEL[first as (typeof ALL_PLATFORMS)[number]] ?? first ?? "";
  return rest.length === 0 ? name : `${name} +${rest.length}`;
}

/** One, two or three stars — a Priority pill's face; the pill is named in words. */
function PriorityMark({ value }: { value: number }) {
  return (
    <span aria-hidden className="inline-flex items-center gap-0.5">
      {Array.from({ length: value }, (_, i) => (
        <Star key={i} className="h-3 w-3 fill-current text-warn" />
      ))}
    </span>
  );
}

function csvParam(v: string | null): string[] {
  if (!v) return [];
  return v.split(",").filter(Boolean);
}
