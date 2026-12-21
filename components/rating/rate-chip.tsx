import { Chip } from "@/components/ui/chip";
import { roas as fmtRoas, usd } from "@/lib/format";
import {
  FAIR_TEST_DAYS,
  RATING_META,
  rateBlock,
  type RatableBlock,
  type RatingRules,
} from "@/lib/rating";

/**
 * The Rate verdict as a small solid pill — ONE look wherever a creative's
 * Rate is shown (Ads, the ad set page's creatives). The verdict itself is
 * `rateBlock` over the FAIR-TEST block (the creative's first days of spend,
 * `db/queries/fair-test.ts`); this only draws it, with those days' figures as
 * its title.
 */
export function RateChip({
  block,
  rules,
}: {
  block: RatableBlock | undefined | null;
  rules: RatingRules;
}) {
  const rating = rateBlock(block, rules);
  const meta = RATING_META[rating];
  const title = !block
    ? "Never spent here"
    : block.spend < rules.minSpend
      ? `First ${FAIR_TEST_DAYS} days: ${usd(block.spend)}, under the ${usd(rules.minSpend)} minimum`
      : `First ${FAIR_TEST_DAYS} days: ${usd(block.spend)} at ${fmtRoas(block.roas)} ROAS`;
  return (
    <Chip tone="solid" className={meta.badgeClass} title={title}>
      {meta.label}
    </Chip>
  );
}
