import { creativeTypeEnum } from "@/lib/enums";
import { CREATIVE_STAGE_OPTIONS, type CreativeStage } from "@/lib/funnel-stages";

type CreativeType = (typeof creativeTypeEnum)[number];

/** One count on the coverage strip. */
export interface CoverageCount<K extends string = string> {
  key: K;
  count: number;
}

export interface LibraryCoverage {
  /** Every type, in the house order — a zero is a gap and is kept. */
  types: CoverageCount<CreativeType>[];
  /** Every stage the creative can declare, then "none" (unassigned). */
  stages: CoverageCount<CreativeStage | "none">[];
  /** Every angle in the vocabulary, FEWEST first (gaps lead), then by name. */
  angles: CoverageCount[];
}

/**
 * The Library's coverage (2026-12, Ads list 2.6/2.7): how many creatives in
 * the list on screen carry each type, stage and angle, so the gaps show. It
 * counts the rows the list shows — the filters apply, like the status counts
 * — and lists every value of each vocabulary, a zero included: an angle no
 * creative carries is the gap the strip exists to show. A creative counts
 * once under each stage and each angle it carries, so those don't sum to the
 * list's size; types do.
 */
export function libraryCoverage(
  rows: ReadonlyArray<{ type: string; stages: readonly string[]; angles: readonly string[] }>,
  vocabulary: readonly string[],
): LibraryCoverage {
  const types = new Map<string, number>();
  const stages = new Map<string, number>();
  const angles = new Map<string, number>(vocabulary.map((a) => [a, 0]));
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (const r of rows) {
    bump(types, r.type);
    if (r.stages.length === 0) bump(stages, "none");
    for (const s of new Set(r.stages)) bump(stages, s);
    for (const a of new Set(r.angles)) bump(angles, a);
  }

  return {
    types: creativeTypeEnum.map((t) => ({ key: t, count: types.get(t) ?? 0 })),
    stages: [...CREATIVE_STAGE_OPTIONS, "none" as const].map((s) => ({
      key: s,
      count: stages.get(s) ?? 0,
    })),
    angles: [...angles.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => a.count - b.count || a.key.localeCompare(b.key, "en")),
  };
}
