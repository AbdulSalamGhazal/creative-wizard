import { Suspense } from "react";
import { auth, can } from "@/lib/auth";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";
import { attributionFiltersSchema } from "@/validators/store";
import { resolveIncludeExcluded, resolvePreferredRange } from "@/db/queries/user-prefs";
import { defaultDateRange } from "@/lib/date-presets";
import { listStoreFields } from "@/db/queries/store";
import { STORE_SOURCE_FIELD_KEY, SYSTEM_REQUIRED_FIELDS } from "@/store/fields";
import {
  utmClaimedDaily,
  utmDailyByBucket,
  utmSourceBreakdown,
  utmSourceDaily,
} from "@/db/queries/store-utms";
import {
  distinctStoreChannelValues,
  distinctStoreSourceValues,
  listStoreChannelMappings,
  listStoreSourceMappings,
  platformDataHorizons,
} from "@/db/queries/reconciliation";
import { historyFrom } from "@/lib/store-attribution";
import { TOP_SOURCE_SERIES } from "@/lib/store-utms";
import { AttributionView } from "@/components/store/attribution/attribution-view";
import { MappingAdmin } from "@/components/store/attribution/mapping-admin";
import { Skeleton } from "@/components/ui/skeleton";

export const dynamic = "force-dynamic";

export const metadata = { title: "Store · Attribution" };

type SearchParams = Record<string, string | string[] | undefined>;
const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Store → Attribution (2026-12-24; UTMs and Reconciliation in one page). How
 * far each platform's claimed orders can be believed, against the store's own
 * orders and their UTMs — COUNTS ONLY, platform level only. Read-open to any
 * brand member; mapping a source or a channel needs `config.store`.
 */
export default async function StoreAttributionPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const refused = await refusePage("/store/attribution", "Store · Attribution");
  if (refused) return refused;

  const sp = await searchParams;
  const f = attributionFiltersSchema.parse({ from: pick(sp.from), to: pick(sp.to) });

  // The scans' inputs first — the range resolved SERVER-side (URL → the user's
  // saved range → last 30 days), so the picker and the queries read one value.
  const user = await auth();
  const canConfig = user ? can(user, "config.store") : false;
  const includeExcluded = await resolveIncludeExcluded(pick(sp.includeExcluded));
  const range = await resolvePreferredRange(f.from, f.to, defaultDateRange(30));
  // The flags and each score's own past read the days before the range.
  const since = historyFrom(range);

  const [fields, daily, breakdown, claimed, horizons] = await Promise.all([
    listStoreFields(),
    utmDailyByBucket(since, range.to),
    utmSourceBreakdown(range.from, range.to),
    utmClaimedDaily(since, range.to, includeExcluded),
    platformDataHorizons(),
  ]);
  // The blank bucket is named from the field's own label ("No UTM source"),
  // which a brand may have renamed.
  const sourceFieldLabel =
    fields.find((x) => x.key === STORE_SOURCE_FIELD_KEY)?.label ??
    SYSTEM_REQUIRED_FIELDS.find((x) => x.key === STORE_SOURCE_FIELD_KEY)!.label;

  // Per-day series for the top sources only (the breakdown is ordered by
  // orders) — bounded by N × days, never by the long tail.
  const topValues = breakdown.rows.slice(0, TOP_SOURCE_SERIES).map((r) => r.value);
  const sourceDaily = await utmSourceDaily(range.from, range.to, topValues);

  return (
    <PageShell>
      <PageHeader
        eyebrow="Store"
        title="Attribution"
        info="Counts of orders only. Store revenue is in SAR and platform value in USD, so money is never compared here."
      />
      <AttributionView
        from={f.from ?? null}
        to={f.to ?? null}
        resolvedRange={range}
        includeExcluded={includeExcluded}
        sourceFieldLabel={sourceFieldLabel}
        daily={daily}
        claimed={claimed}
        breakdown={breakdown.rows}
        totalValues={breakdown.totalValues}
        sourceDaily={sourceDaily}
        horizons={horizons}
        canConfig={canConfig}
        mappings={
          canConfig ? (
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <Mappings />
            </Suspense>
          ) : null
        }
      />
    </PageShell>
  );
}

/**
 * The two mapping settings. They list every raw value the brand has EVER
 * carried (unbounded DISTINCT scans), so they stream in behind the page.
 */
async function Mappings() {
  const [mappings, channelMappings, values, channelValues] = await Promise.all([
    listStoreSourceMappings(),
    listStoreChannelMappings(),
    distinctStoreSourceValues(STORE_SOURCE_FIELD_KEY),
    distinctStoreChannelValues(),
  ]);
  return (
    <MappingAdmin
      mappings={mappings}
      values={values}
      channelMappings={channelMappings}
      channelValues={channelValues}
    />
  );
}
