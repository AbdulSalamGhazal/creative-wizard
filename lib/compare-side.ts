import type { CompareDimensionRow, KpiFilters } from "@/db/queries/performance";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { OWN_LANDING_PAGE, sideLandingFilter, type CompareSide } from "@/validators/compare";

/** A Compare side's five picks, top to bottom — each narrows the ones below. */
export const SIDE_LEVELS = [
  "platforms",
  "parents",
  "campaigns",
  "creatives",
  "landingPages",
] as const;
export type SideLevel = (typeof SIDE_LEVELS)[number];
export type SidePicks = Pick<CompareSide, SideLevel>;

/** Map a Compare side's selections onto the shared KpiFilters shape. */
export function sideFilter(
  side: SidePicks,
  range: { from: string; to: string },
  includeExcluded: boolean,
): KpiFilters {
  return {
    // "All" is all the platforms Compare COVERS, never google (2026-12-13):
    // the pickers left it out while an unfiltered side's numbers counted it.
    platforms: side.platforms.length ? side.platforms : [...PLATFORMS_WITH_CREATIVES],
    parentCampaignIds: side.parents.length ? side.parents : undefined,
    campaignNames: side.campaigns.length ? side.campaigns : undefined,
    creativeIds: side.creatives.length ? side.creatives : undefined,
    ...sideLandingFilter(side.landingPages),
    includeExcluded,
    ...range,
  };
}

/** The value a data row carries at a level, as that level's picks store it. */
function valueAt(d: CompareDimensionRow, level: SideLevel): string | null {
  switch (level) {
    case "platforms":
      return d.platform;
    case "parents":
      return d.parentId;
    case "campaigns":
      return d.campaign;
    case "creatives":
      return d.creativeId;
    case "landingPages":
      return d.landingPageId ?? OWN_LANDING_PAGE;
  }
}

/**
 * The side after a pick changed at `level`: every pick BELOW it that no longer
 * fits what is chosen above is dropped. The levels AND together, so a leftover
 * one (a TikTok ad set under Platform = Instagram) silently matches nothing
 * and every number reads "—". Picks at `level` and above are left alone.
 */
export function pruneBelow<T extends SidePicks>(
  side: T,
  level: SideLevel,
  dimensions: readonly CompareDimensionRow[],
): T {
  const next = { ...side };
  let pool = dimensions;
  SIDE_LEVELS.forEach((l, i) => {
    if (i > SIDE_LEVELS.indexOf(level) && next[l].length > 0) {
      const fits = new Set(pool.map((d) => valueAt(d, l)));
      Object.assign(next, { [l]: (next[l] as readonly string[]).filter((v) => fits.has(v)) });
    }
    const picked: readonly string[] = next[l];
    if (picked.length > 0) {
      pool = pool.filter((d) => {
        const v = valueAt(d, l);
        return v !== null && picked.includes(v);
      });
    }
  });
  return next;
}
