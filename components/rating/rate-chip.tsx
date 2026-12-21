import { Chip } from "@/components/ui/chip";
import { RATING_META, rateBlock, type RatableBlock, type RatingRules } from "@/lib/rating";

/**
 * The Rate verdict as a small solid pill — ONE look wherever a creative's
 * Rate is shown (Ads, the ad set page's creatives). The verdict itself is
 * `rateBlock`; this only draws it.
 */
export function RateChip({
  block,
  rules,
}: {
  block: RatableBlock | undefined | null;
  rules: RatingRules;
}) {
  const meta = RATING_META[rateBlock(block, rules)];
  return (
    <Chip tone="solid" className={meta.badgeClass}>
      {meta.label}
    </Chip>
  );
}
