import type { ReactNode } from "react";
import {
  listAllMappings,
  platformRecordCounts,
} from "@/db/queries/platforms";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { plural } from "@/lib/format";
import {
  FIELD_META,
  INTERNAL_FIELDS,
  isFieldUnavailableOn,
  type InternalField,
  type Platform,
} from "@/csv/platforms/types";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";

// Derived from the single field registry (csv/platforms/types), PER PLATFORM:
// a field the platform can't report at all (google has no landing-page views,
// cart/payment events or video funnel) is not a gap in its mapping, so it
// counts on neither side. Required fields gate the "mapping ready" badge;
// optional ones still count toward the "all fields" total but don't block it.
const fieldsFor = (p: Platform) =>
  INTERNAL_FIELDS.filter((f) => !isFieldUnavailableOn(f, p));
const requiredFieldsFor = (p: Platform) =>
  fieldsFor(p).filter((f) => FIELD_META[f].required);

/**
 * Platform readiness — the supported ad channels (a fixed set: adding a new
 * one is a code-level change) with each platform's CSV-mapping readiness and
 * how much data it currently holds.
 *
 * The first card of Ads settings → Column names, directly above the
 * per-platform header editors it summarises.
 */
export async function PlatformsAdmin({ action }: { action?: ReactNode }) {
  const [mappings, records] = await Promise.all([
    listAllMappings(),
    platformRecordCounts(),
  ]);

  // Which internal fields have ≥1 header candidate, per platform.
  const mappedByPlatform = new Map<string, Set<InternalField>>();
  for (const m of mappings) {
    const set = mappedByPlatform.get(m.platform) ?? new Set<InternalField>();
    set.add(m.internalField);
    mappedByPlatform.set(m.platform, set);
  }

  return (
    <section className={panelClass()}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold tracking-tight text-ink">Platforms</h2>
          <p className="mt-1 text-xs text-ink-2">
            A fixed set — adding a network is a code change, not a setting.
          </p>
        </div>
        {action}
      </div>

      <ul className="mt-2 divide-y divide-line">
        {ALL_PLATFORMS.map((p) => {
          const mapped = mappedByPlatform.get(p) ?? new Set<InternalField>();
          const requiredFields = requiredFieldsFor(p);
          const allFields = fieldsFor(p);
          const requiredMapped = requiredFields.filter((f) => mapped.has(f)).length;
          const totalMapped = allFields.filter((f) => mapped.has(f)).length;
          const ready = requiredMapped === requiredFields.length;

          return (
            <li key={p} className="flex items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <PlatformLogo platform={p} />
                <span className="text-sm font-semibold text-ink">{PLATFORM_LABEL[p]}</span>
                <span className="text-xs tabular-nums text-ink-2">
                  Required fields {requiredMapped}/{requiredFields.length} · All fields{" "}
                  {totalMapped}/{allFields.length} · {plural(records[p] ?? 0, "performance row")}
                </span>
              </div>
              <Chip tone={ready ? "pos" : "warn"}>
                {ready ? "Mapping ready" : "Mapping incomplete"}
              </Chip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
