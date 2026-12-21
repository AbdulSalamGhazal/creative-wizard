import { Chip } from "@/components/ui/chip";
import { roas as fmtRoas, usd } from "@/lib/format";
import {
  MIN_SPEND_DAYS,
  RATING_META,
  hasFairTest,
  rateBlock,
  type RatableBlock,
  type RatingRules,
} from "@/lib/rating";

/**
 * The Rate verdict as a small solid pill — ONE look wherever a creative's
 * Rate is shown (Ads, the ad set page's creatives). The verdict itself is
 * `rateBlock` over the range block with its days of spend (the fair test,
 * `db/queries/fair-test.ts`); this only draws it, with those figures as its
 * title.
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
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"} with spend`;
  const title = !block
    ? "No spend here in these dates"
    : hasFairTest(block, rules)
      ? `${usd(block.spend)} over ${days(block.spendDays)}, at ${fmtRoas(block.roas)} ROAS`
      : `${usd(block.spend)} over ${days(block.spendDays)}: needs ${usd(rules.minSpend)} and ${MIN_SPEND_DAYS} days with spend`;
  return (
    <Chip tone="solid" className={meta.badgeClass} title={title}>
      {meta.label}
    </Chip>
  );
}
