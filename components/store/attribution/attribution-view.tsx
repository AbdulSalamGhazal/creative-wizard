"use client";

import { useMemo, useState, type ReactNode } from "react";
import { DateRangePicker } from "@/components/filters/date-range-picker";
import { FilterShell } from "@/components/filters/filter-shell";
import { useFilterParams } from "@/components/filters/use-filter-params";
import { ExcludedParamToggle } from "@/components/filters/excluded-param-toggle";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { dayBucketsInRange, monthBucketsInRange, weekBucketsInRange } from "@/lib/budget";
import type { DateRangeValue } from "@/lib/date-presets";
import {
  attributionPicture,
  dayRows,
  daysIn,
  latestHorizon,
  pictureSeries,
  type Horizons,
} from "@/lib/store-attribution";
import { utmCoverage, type UtmBucketDay, type UtmSourceRow } from "@/lib/store-utms";
import type { UtmClaimedDay, UtmSourceDay } from "@/db/queries/store-utms";
import { PictureSection } from "./picture-section";
import { PlatformSection } from "./platform-section";
import { ChannelSection, NoUtmSection } from "./no-utm-section";
import { SourcesSection } from "./sources-section";
import { DayTable } from "./day-table";

type GroupBy = "day" | "week" | "month";

/**
 * Store → Attribution (2026-12-24; it replaced UTMs and Reconciliation), in
 * reading order: the whole picture, which platform to believe, the orders
 * nothing explains, app against website, the sources behind it all, and the
 * day table for checking. Platform level only, counts only — store revenue is
 * SAR and platform value is USD, so money is never compared here.
 */
export function AttributionView({
  from,
  to,
  resolvedRange: range,
  includeExcluded,
  sourceFieldLabel,
  daily,
  claimed,
  breakdown,
  totalValues,
  sourceDaily,
  horizons,
  canConfig,
  mappings,
}: {
  /** Raw URL range (drives the highlighted preset), null when absent. */
  from: string | null;
  to: string | null;
  /** What the page reports on — the picker's label falls back to it. */
  resolvedRange: DateRangeValue;
  /** Effective Excluded state for the claimed side (URL → saved pref → hidden). */
  includeExcluded: boolean;
  /** The brand's label for the `utm_source` field — names the blank bucket. */
  sourceFieldLabel: string;
  /** Both sides reach back BEFORE the range (`historyFrom`) for the flags. */
  daily: UtmBucketDay[];
  claimed: UtmClaimedDay[];
  breakdown: UtmSourceRow[];
  /** Distinct source values in range before the query's group cap. */
  totalValues: number;
  /** Per-day series for the top sources (and the blank bucket). */
  sourceDaily: UtmSourceDay[];
  /** Each platform's latest ads data day. */
  horizons: Horizons;
  canConfig: boolean;
  /** The two mapping settings, streamed by the server; NULL without the grant. */
  mappings: ReactNode;
}) {
  const { update } = useFilterParams();
  // A view control, not a filter — client state, week first (list 3.5).
  const [groupBy, setGroupBy] = useState<GroupBy>("week");
  const [mappingOpen, setMappingOpen] = useState(false);

  const buckets = useMemo(
    () =>
      groupBy === "day"
        ? dayBucketsInRange(range.from, range.to)
        : groupBy === "week"
          ? weekBucketsInRange(range.from, range.to)
          : monthBucketsInRange(range.from, range.to),
    [groupBy, range.from, range.to],
  );
  const inRange = useMemo(() => daysIn(daily, range), [daily, range]);
  const claimedInRange = useMemo(() => daysIn(claimed, range), [claimed, range]);
  const picture = useMemo(
    () => attributionPicture(inRange, claimedInRange),
    [inRange, claimedInRange],
  );
  const points = useMemo(
    () => pictureSeries(inRange, claimedInRange, buckets),
    [inRange, claimedInRange, buckets],
  );
  const days = useMemo(() => dayRows(inRange, claimedInRange), [inRange, claimedInRange]);
  const coverage = useMemo(() => utmCoverage(inRange), [inRange]);

  const noOrders = picture.orders === 0;

  return (
    <div className="space-y-6">
      <FilterShell
        filters={[]}
        tier1={({ fullWidth }) => (
          <>
            <DateRangePicker
              from={from}
              to={to}
              onChange={(nf, nt) =>
                update((p) => {
                  if (nf) p.set("from", nf);
                  else p.delete("from");
                  if (nt) p.set("to", nt);
                  else p.delete("to");
                })
              }
              remember
              fullWidth={fullWidth}
              fallback={range}
            />
            <SegmentedControl<GroupBy>
              ariaLabel="Group by"
              value={groupBy}
              onChange={setGroupBy}
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
                { value: "month", label: "Month" },
              ]}
            />
          </>
        )}
        toolbar={() => <ExcludedParamToggle on={includeExcluded} />}
      />

      {noOrders && picture.claimed === 0 ? (
        <EmptyState size="lg" title="No orders in this range." kind="range" />
      ) : (
        <>
          <PictureSection picture={picture} points={points} />
          <PlatformSection
            daily={daily}
            claimed={claimed}
            range={range}
            buckets={buckets}
            horizons={horizons}
          />
          {!noOrders && (
            <>
              <NoUtmSection daily={daily} range={range} buckets={buckets} />
              <ChannelSection
                daily={daily}
                range={range}
                buckets={buckets}
                onMappings={canConfig ? () => setMappingOpen(true) : null}
              />
              <SourcesSection
                breakdown={breakdown}
                totalValues={totalValues}
                sourceDaily={sourceDaily}
                daily={inRange}
                range={range}
                coverage={coverage}
                sourceFieldLabel={sourceFieldLabel}
                canConfig={canConfig}
                onMappings={() => setMappingOpen(true)}
              />
            </>
          )}
          <DayTable
            byChannel={days.byChannel}
            byPlatform={days.byPlatform}
            maxHorizon={latestHorizon(horizons)}
          />
        </>
      )}

      <Sheet open={mappingOpen} onOpenChange={setMappingOpen}>
        <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>Mappings</SheetTitle>
            <SheetDescription>
              Which source belongs to which platform, and which channel is the website or the app.
            </SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">{mappings}</div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
