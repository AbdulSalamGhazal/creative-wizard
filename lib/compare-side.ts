import type { CompareDimensionRow, KpiFilters } from "@/db/queries/performance";
import { PLATFORMS_WITH_CREATIVES } from "@/lib/palette";
import { OWN_LANDING_PAGE, sideLandingFilter, type CompareSide } from "@/lib/compare-params";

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

/** The folded picks (14.9) — they narrow the creatives every level offers. */
export const SIDE_EXTRAS = ["products", "types", "angles"] as const;
export type SideExtra = (typeof SIDE_EXTRAS)[number];
export type SideExtras = Pick<CompareSide, SideExtra>;

/** A dimension row fits a side's folded picks (each empty = all; they AND). */
export function fitsExtras(d: CompareDimensionRow, x: SideExtras): boolean {
  return (
    (x.products.length === 0 || x.products.includes(d.productId)) &&
    (x.types.length === 0 || (x.types as readonly string[]).includes(d.creativeType)) &&
    (x.angles.length === 0 || d.creativeAngles.some((a) => x.angles.includes(a)))
  );
}

/** Map a Compare side's selections onto the shared KpiFilters shape. */
export function sideFilter(
  side: SidePicks & Partial<SideExtras>,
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
    productIds: side.products?.length ? side.products : undefined,
    types: side.types?.length ? side.types : undefined,
    angles: side.angles?.length ? side.angles : undefined,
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
  level: SideLevel | "extras",
  dimensions: readonly CompareDimensionRow[],
): T {
  const next = { ...side };
  // The folded picks sit above every level: a change there prunes them all.
  const extras = side as Partial<SideExtras>;
  let pool =
    extras.products && extras.types && extras.angles
      ? dimensions.filter((d) => fitsExtras(d, extras as SideExtras))
      : dimensions;
  const from = level === "extras" ? -1 : SIDE_LEVELS.indexOf(level);
  SIDE_LEVELS.forEach((l, i) => {
    if (i > from && next[l].length > 0) {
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
