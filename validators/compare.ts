import { z } from "zod";
import { creativeTypeEnum, type platformEnum } from "@/lib/enums";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import type { CompareMetric } from "@/db/queries/performance";
import { defaultDateRange, explicitRange } from "@/lib/date-presets";
import { parseCsvEnum, parseCsvText } from "@/lib/csv-params";
import {
  COMPARE_METRICS,
  MAX_COMPARE_BLOCKS,
  OWN_LANDING_PAGE,
  sideIsEmpty,
  type CompareSide,
  type SideKey,
} from "@/lib/compare-params";

// The zod-free half — a CLIENT module imports it from `lib/compare-params`.
export * from "@/lib/compare-params";

type Platform = (typeof platformEnum)[number];

/** Dedup-preserving-order helper. */
function uniq<T>(xs: T[]): T[] {
  return [...new Set(xs)];
}

function csvList(s: string | undefined): string[] {
  return s ? uniq(s.split(",").filter(Boolean)) : [];
}

/** Only the platforms Compare covers — `aPlatforms=google` is dropped. */
function csvPlatforms(s: string | undefined): Platform[] {
  return uniq(parseCsvEnum(s, PLATFORMS_WITH_CREATIVES));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids only — a token that isn't a uuid is dropped, never sent to the query. */
function csvUuids(s: string | undefined): string[] {
  return csvList(s).filter((v) => UUID.test(v));
}

/**
 * Compare is a 2-or-3-sided comparison. Each side is defined by an independent
 * 5-level filter (Platform → Campaign → Ad set → Creative → Landing page; an
 * empty level = "all"; `xParents` is the campaign, `xCampaigns` the ad set —
 * lib/campaign.ts "TWO LEVELS") plus
 * an optional side-specific time window (`aFrom`/`aTo`, …) that overrides the
 * shared `from`/`to`. Side params are CSV in the URL (`xCampaigns` holds NAMES,
 * so it is written by `joinCsvText`, which keeps a name's own comma). The third side renders
 * when `sides=3` or when any `c*` param carries state (so shared URLs keep
 * their third side even if the flag is dropped).
 */
export const compareFiltersSchema = z
  .object({
    aPlatforms: z.string().optional(),
    aParents: z.string().optional(),
    aCampaigns: z.string().optional(),
    aCreatives: z.string().optional(),
    aLandingPages: z.string().optional(),
    aProducts: z.string().optional(),
    aTypes: z.string().optional(),
    aAngles: z.string().optional(),
    aFrom: z.string().optional(),
    aTo: z.string().optional(),
    bPlatforms: z.string().optional(),
    bParents: z.string().optional(),
    bCampaigns: z.string().optional(),
    bCreatives: z.string().optional(),
    bLandingPages: z.string().optional(),
    bProducts: z.string().optional(),
    bTypes: z.string().optional(),
    bAngles: z.string().optional(),
    bFrom: z.string().optional(),
    bTo: z.string().optional(),
    cPlatforms: z.string().optional(),
    cParents: z.string().optional(),
    cCampaigns: z.string().optional(),
    cCreatives: z.string().optional(),
    cLandingPages: z.string().optional(),
    cProducts: z.string().optional(),
    cTypes: z.string().optional(),
    cAngles: z.string().optional(),
    cFrom: z.string().optional(),
    cTo: z.string().optional(),
    sides: z.string().optional(),
    metrics: z
      .string()
      .optional()
      .transform((s): CompareMetric[] => {
        const list = s ? s.split(",").filter(Boolean) : [];
        const valid = list.filter((m): m is CompareMetric =>
          (COMPARE_METRICS as readonly string[]).includes(m),
        );
        const deduped = uniq(valid).slice(0, MAX_COMPARE_BLOCKS);
        return deduped.length > 0 ? deduped : ["spend"];
      }),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .transform((v) => {
    const mk = (
      key: SideKey,
      platforms: string | undefined,
      parents: string | undefined,
      campaigns: string | undefined,
      creatives: string | undefined,
      landingPages: string | undefined,
      extras: { products?: string; types?: string; angles?: string },
      from: string | undefined,
      to: string | undefined,
    ): CompareSide => {
      // Both ends real dates in order, or the side follows the shared range.
      const r = explicitRange(from, to);
      return {
        key,
        label: `Side ${key.toUpperCase()}`,
        platforms: csvPlatforms(platforms),
        parents: csvUuids(parents),
        campaigns: parseCsvText(campaigns),
        creatives: csvUuids(creatives),
        landingPages: csvList(landingPages).filter((v) => v === OWN_LANDING_PAGE || UUID.test(v)),
        products: csvUuids(extras.products),
        types: uniq(parseCsvEnum(extras.types, creativeTypeEnum)),
        // Angle NAMES — written by `joinCsvText`, so a name keeps its comma.
        angles: parseCsvText(extras.angles),
        from: r?.from ?? null,
        to: r?.to ?? null,
      };
    };
    const sides: CompareSide[] = [
      mk("a", v.aPlatforms, v.aParents, v.aCampaigns, v.aCreatives, v.aLandingPages,
        { products: v.aProducts, types: v.aTypes, angles: v.aAngles }, v.aFrom, v.aTo),
      mk("b", v.bPlatforms, v.bParents, v.bCampaigns, v.bCreatives, v.bLandingPages,
        { products: v.bProducts, types: v.bTypes, angles: v.bAngles }, v.bFrom, v.bTo),
    ];
    const c = mk("c", v.cPlatforms, v.cParents, v.cCampaigns, v.cCreatives, v.cLandingPages,
        { products: v.cProducts, types: v.cTypes, angles: v.cAngles }, v.cFrom, v.cTo);
    if (v.sides === "3" || !sideIsEmpty(c) || c.from !== null) sides.push(c);
    // Both ends real dates in order, else the last 7 days (2026-12-14: each end
    // was checked alone, so a backwards range came through and matched nothing).
    const shared = explicitRange(v.from, v.to) ?? defaultDateRange();
    return { sides, metrics: v.metrics, from: shared.from, to: shared.to };
  });
