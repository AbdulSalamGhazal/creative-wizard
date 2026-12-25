import { Panel } from "@/components/ui/panel";
import { PlatformLogo } from "@/components/platform/platform-logo";
import { RateChip } from "@/components/rating/rate-chip";
import { TrendBadge } from "@/components/trends/launch-fatigue";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import { METRIC_LABEL } from "@/lib/metric-labels";
import { int, pct1, roas, usd, usd0 } from "@/lib/format";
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
  const total = cards.reduce((t, c) => t + c.spend, 0);
  return (
    <div className="grid grid-cols-1 gap-3 @lg/main:grid-cols-[repeat(auto-fit,minmax(11.5rem,1fr))]">
      {cards.map((c) => (
        <Panel key={c.platform} className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
              <PlatformLogo platform={c.platform} />
              <span className="truncate">{PLATFORM_LABEL[c.platform]}</span>
            </span>
            <RateChip block={c.rate.block} rules={c.rate.rules} />
          </div>
          <div>
            <div className="font-display text-2xl leading-tight tabular-nums text-ink">{usd0(c.spend)}</div>
            <div className="text-xs tabular-nums text-ink-2">{pct1(total > 0 ? c.spend / total : null, 0)} of spend</div>
          </div>
          <dl className="space-y-1.5 text-[13px] tabular-nums">
            <Figure label={METRIC_LABEL.roas} value={roas(c.roas)} />
            <Figure label={METRIC_LABEL.cpa} value={usd(c.cpa)} />
            <Figure label={METRIC_LABEL.conversions} value={int(c.conversions)} />
            <Figure label={METRIC_LABEL.revenue} value={usd0(c.conversionValue)} />
            {c.fatigue && (
              <Figure
                label="Fatigue"
                value={
                  <TrendBadge
                    tier={c.fatigue.assessment.tier}
                    daysSinceLaunch={c.fatigue.daysSinceLaunch}
                    caughtBy={c.fatigue.assessment.caughtBy}
                  />
                }
              />
            )}
          </dl>
        </Panel>
      ))}
    </div>
  );
}

function Figure({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex min-h-6 items-center justify-between gap-2">
      <dt className="truncate text-ink-2">{label}</dt>
      <dd className="shrink-0 font-semibold text-ink">{value}</dd>
    </div>
  );
}
