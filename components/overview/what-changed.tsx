import { ParamSwitch } from "@/components/filters/param-switch";
import { InfoTip } from "@/components/ui/info-tip";
import { AdDataGate } from "@/components/ui/no-ad-data-state";
import { WhatChangedList } from "@/components/overview/what-changed-list";
import type { ChangeRadarRow } from "@/components/trends/change-radar";
import {
  changeBreakdown,
  type ChangeDim,
  type KpiFilters,
} from "@/db/queries/performance";
import { assessChange, CHANGE_TIER_ORDER, CHANGE_TIER_TONE, type ChangeTier } from "@/lib/change-radar";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";
import { adSetPath, campaignPath } from "@/lib/campaign";
import { PLATFORM_LABEL } from "@/lib/palette";
import { withDateRange } from "@/lib/url";
import { CHANGE_DIM_DEFAULT, CHANGE_SORT_DEFAULT } from "@/validators/filters";

// `campaign` is the AD SET (the stored word), `parent_campaign` the CAMPAIGN —
// the default since 2026-11, and so the clean URL.
const DIMS: Array<{ value: ChangeDim; label: string }> = [
  { value: "platform", label: "Platform" },
  { value: "parent_campaign", label: "Campaign" },
  { value: "campaign", label: "Ad set" },
  { value: "creative", label: "Creative" },
];

const SORTS = [
  { value: "worst", label: "Worst first" },
  { value: "moved", label: "Spend moved most" },
] as const;
type ChangeSort = (typeof SORTS)[number]["value"];

function entityHref(
  dim: ChangeDim,
  row: { key: string; label: string; network: string | null },
): string | null {
  switch (dim) {
    case "platform":
      // A platform has no page of its own — its row is a label.
      return null;
    case "parent_campaign":
      // A campaign's address is its network + name; the key is its id.
      return row.network ? campaignPath(row.network, row.label) : "/campaigns";
    case "campaign":
      return adSetPath(row.key);
    case "creative":
      return `/library/${encodeURIComponent(row.label)}`;
  }
}

const spendMove = (r: ChangeRadarRow) => Math.abs(r.curSpend - r.prevSpend);

/**
 * What changed — the Overview's warning list (2026-12, list 1.16–1.26; it was
 * the Changes page, and replaces Top movers). Every platform, campaign, ad set
 * or creative against the window of equal length just before, worst first or
 * by the spend that moved most; ten rows, then Show all. Links keep the dates.
 */
export async function WhatChanged({
  filters,
  dim,
  sort,
  rangeFrom,
  rangeTo,
}: {
  filters: KpiFilters & { from: string; to: string };
  dim: ChangeDim;
  sort: ChangeSort;
  /** Raw URL dates, carried into each row's link (list 1.23). */
  rangeFrom?: string;
  rangeTo?: string;
}) {
  const breakdown = await changeBreakdown(filters, dim);

  const totalCurSpend = breakdown.rows.reduce((s, r) => s + r.cur.spend, 0);
  const rows: ChangeRadarRow[] = breakdown.rows.map((r) => {
    const href = entityHref(dim, r);
    return {
      key: r.key,
      label:
        dim === "platform"
          ? (PLATFORM_LABEL[r.key as keyof typeof PLATFORM_LABEL] ?? r.key)
          : r.label,
      platform: dim === "platform" ? r.key : undefined,
      sub: r.sub,
      href: href ? withDateRange(href, rangeFrom, rangeTo) : null,
      share: totalCurSpend > 0 ? r.cur.spend / totalCurSpend : null,
      curSpend: r.cur.spend,
      prevSpend: r.prev.spend,
      assessment: assessChange(r.cur, r.prev),
    };
  });
  rows.sort((a, b) => {
    if (sort === "moved") return spendMove(b) - spendMove(a);
    // Loudest problems first, then by spend weight within a tier.
    const t = CHANGE_TIER_ORDER[a.assessment.tier] - CHANGE_TIER_ORDER[b.assessment.tier];
    if (t !== 0) return t;
    return Math.max(b.curSpend, b.prevSpend) - Math.max(a.curSpend, a.prevSpend);
  });

  const count = (tier: ChangeTier) => rows.filter((r) => r.assessment.tier === tier).length;
  const counts: Array<{ tier: ChangeTier; n: number; words: string }> = [
    { tier: "drop" as const, n: count("drop"), words: plural(count("drop"), "big drop") },
    { tier: "watch" as const, n: count("watch"), words: `${count("watch")} to watch` },
    { tier: "gone" as const, n: count("gone"), words: `${count("gone")} gone` },
    { tier: "new" as const, n: count("new"), words: `${count("new")} new` },
    { tier: "stable" as const, n: count("stable"), words: `${count("stable")} stable` },
    { tier: "low" as const, n: count("low"), words: `${count("low")} low spend` },
  ].filter((c) => c.n > 0);

  return (
    <section id="what-changed" className={cn(panelClass(), "scroll-mt-24 space-y-3")}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold tracking-tight text-ink">What changed</h2>
          <InfoTip label="About What changed">
            {`Against ${breakdown.prevRange.from} → ${breakdown.prevRange.to}, the same number of days just before. Watch: ROAS, CPA, CTR or CvR at least 25% worse; big drop: 50%. A change in spend alone never warns, and under $150 in both windows is low spend.`}
          </InfoTip>
          {counts.map((c) => (
            <Chip key={c.tier} tone={CHANGE_TIER_TONE[c.tier]} className="tabular-nums">
              {c.words}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <ParamSwitch
            param="dim"
            options={DIMS}
            value={dim}
            defaultValue={CHANGE_DIM_DEFAULT}
            ariaLabel="List what changed by platform, campaign, ad set or creative"
          />
          <ParamSwitch
            param="changeSort"
            label="Sort"
            options={SORTS}
            value={sort}
            defaultValue={CHANGE_SORT_DEFAULT}
            ariaLabel="Sort what changed worst first or by the spend that moved most"
          />
        </div>
      </div>
      <AdDataGate>
        <WhatChangedList rows={rows} />
      </AdDataGate>
    </section>
  );
}
