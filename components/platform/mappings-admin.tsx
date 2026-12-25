import { listAllMappings, type MappingRow } from "@/db/queries/platforms";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { MappingAddForm } from "@/components/platform/mapping-add-form";
import { MappingRemoveButton } from "@/components/platform/mapping-remove-button";
import {
  FIELD_LIST,
  isFieldUnavailableOn,
  type InternalField,
} from "@/csv/platforms/types";
import { CopyColumnNames } from "@/components/platform/copy-column-names";
import { missingColumnNames } from "@/db/queries/brands";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { PlatformsAdmin } from "@/components/platform/platforms-admin";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { MappingPlatformSwitch } from "@/components/platform/mapping-platform-switch";

/**
 * Ads settings → Column names, in the settings pattern of its sibling tabs:
 * a card of platforms with each one's readiness, then a card with one
 * platform's header candidates at a time.
 */
export async function MappingsAdmin() {
  const [rows, brands, acct] = await Promise.all([
    listAllMappings(),
    listAccounts(),
    getActiveAccountId(),
  ]);
  const others = brands.filter((b) => b.id !== acct);
  const missing = await missingColumnNames(acct, others.map((b) => b.id));
  const sources = others.flatMap((b) => {
    const n = missing.get(b.id) ?? 0;
    return n > 0 ? [{ id: b.id, name: b.name, missing: n }] : [];
  });

  // One platform at a time (R-081): every panel renders here, the switch
  // shows one.
  const panels = ALL_PLATFORMS.map((platform) => {
    const byField = groupByField(rows.filter((r) => r.platform === platform));
    return {
      platform,
      label: PLATFORM_LABEL[platform],
      node: (
        <>
          <MappingAddForm platform={platform} />
          <div
            aria-hidden
            className="mt-5 hidden pb-1 text-label text-ink-2 @2xl/main:grid @2xl/main:grid-cols-[12rem_minmax(0,1fr)] @2xl/main:gap-x-4"
          >
            <span>Internal field</span>
            <span>Header candidates</span>
          </div>
          <ul
            aria-label={`${PLATFORM_LABEL[platform]} header candidates by internal field`}
            className="mt-3 divide-y divide-line @2xl/main:mt-0"
          >
            {FIELD_LIST.map((f) => {
              // A field this platform can't report is shown but unmappable: a
              // header mapped here would be ignored (the pipeline stores NULL
              // for it by declaration).
              const unavailable = isFieldUnavailableOn(f.key, platform);
              const headers = byField[f.key] ?? [];
              return (
                <li
                  key={f.key}
                  className="grid grid-cols-1 gap-x-4 gap-y-1.5 py-2.5 @2xl/main:grid-cols-[12rem_minmax(0,1fr)]"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 @2xl/main:block">
                    <div className={unavailable ? "text-[13px] text-ink-2" : "text-[13px] font-semibold text-ink"}>
                      {f.label}
                    </div>
                    <div className="text-xs text-ink-2">
                      {unavailable
                        ? `not reported by ${PLATFORM_LABEL[platform]}`
                        : f.required
                          ? "required"
                          : "optional"}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {headers.length > 0 ? (
                      headers.map((r) => (
                        <Chip key={r.id} className="max-w-full pr-0.5 text-ink">
                          <span className="truncate" dir="auto" title={r.headerName}>
                            {r.headerName}
                          </span>
                          <MappingRemoveButton id={r.id} headerName={r.headerName} />
                        </Chip>
                      ))
                    ) : unavailable ? (
                      <span className="text-xs text-ink-2">
                        {PLATFORM_LABEL[platform]} exports don&apos;t carry this metric — rows are
                        stored as NULL, never 0, and it&apos;s left out of blended rates.
                      </span>
                    ) : (
                      <span className="text-xs text-ink-2">
                        No header names mapped yet — uploads won&apos;t recognize the {f.label}{" "}
                        column until you add one.
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ),
    };
  });

  return (
    <div className="space-y-4">
      <PlatformsAdmin action={<CopyColumnNames brands={sources} />} />

      <section className={panelClass()}>
        <h2 className="text-base font-bold tracking-tight text-ink">Column names</h2>
        <p className="mt-1 text-xs text-ink-2">
          Adding a new candidate is non-destructive — existing uploads aren&apos;t affected, only
          future ones. Removing the last candidate for a required field will make every upload for
          that platform fail until you add one.
        </p>
        <div className="mt-4">
          <MappingPlatformSwitch panels={panels} />
        </div>
      </section>
    </div>
  );
}

function groupByField(
  rows: MappingRow[],
): Partial<Record<InternalField, MappingRow[]>> {
  const out: Partial<Record<InternalField, MappingRow[]>> = {};
  for (const r of rows) {
    (out[r.internalField] ??= []).push(r);
  }
  return out;
}
