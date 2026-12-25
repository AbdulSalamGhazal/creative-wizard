import { Panel } from "@/components/ui/panel";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { RateChip } from "@/components/rating/rate-chip";
import { TrendBadge } from "@/components/trends/launch-fatigue";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { int, roas, usd, usd0 } from "@/lib/format";
import type { RatableBlock, RatingRules } from "@/lib/rating";
import type { FatigueAssessment } from "@/lib/launch-fatigue";

export interface CreativePlatformCard {
  platform: PlatformKey;
  spend: number;
  conversions: number | null;
  conversionValue: number;
  cpa: number | null;
  roas: number | null;
  rate: { block: RatableBlock | undefined; rules: RatingRules };
  /** The platform's fatigue verdict; absent where fatigue isn't judged (Google). */
  fatigue?: { assessment: FatigueAssessment; daysSinceLaunch: number };
}

/**
 * Each platform the creative ran on, side by side (2026-12, Ads list 4.14):
 * its five headline numbers in the dates shown, its Rate there (4.15, the
 * platform's own rules and fair test) and its fatigue verdict (4.16a). Heaviest
 * spend first. The cards are leaves — numbers only, no table or chart inside.
 */
export function CreativePlatformCards({ cards }: { cards: CreativePlatformCard[] }) {
  return (
    <div className="grid grid-cols-1 @xl/main:grid-cols-2 @5xl/main:grid-cols-4 gap-3">
      {cards.map((c) => (
        <Panel key={c.platform} padding="sm" className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-ink whitespace-nowrap">
              <PlatformLogo platform={c.platform} />
              {PLATFORM_LABEL[c.platform]}
            </span>
            <span className="inline-flex items-center gap-1.5 shrink-0">
              {c.fatigue && (
                <TrendBadge
                  tier={c.fatigue.assessment.tier}
                  daysSinceLaunch={c.fatigue.daysSinceLaunch}
                  caughtBy={c.fatigue.assessment.caughtBy}
                />
              )}
              <RateChip block={c.rate.block} rules={c.rate.rules} />
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2 tabular-nums">
            <Figure label={METRIC_LABEL.spend} value={usd0(c.spend)} />
            <Figure label={METRIC_LABEL.conversions} value={int(c.conversions)} />
            <Figure label={METRIC_LABEL.revenue} value={usd0(c.conversionValue)} />
            <Figure label={METRIC_LABEL.cpa} value={usd(c.cpa)} />
            <Figure label={METRIC_LABEL.roas} value={roas(c.roas)} />
          </dl>
        </Panel>
      ))}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-ink-2 truncate">{label}</dt>
      <dd className="text-sm text-ink truncate">{value}</dd>
    </div>
  );
}
