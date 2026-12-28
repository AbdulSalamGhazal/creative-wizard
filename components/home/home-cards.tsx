"use client";

import { Explain } from "@/components/explain/explain";
import type { ExplainKey, ExplainStep } from "@/lib/explain/catalog";
import { Calculator, MonitorPlay, Store } from "lucide-react";
import { platformLabel } from "@/components/budget/budget-shared";
import { Sparkline } from "@/components/charts/sparkline";
import { MetricCard, type BreakdownBar } from "@/components/overview/metric-card";
import { SeriesSwatch } from "@/components/platform/platform-logo";
import { Against } from "@/components/price-structure/results/against";
import { plural, roas as fmtRoas, sar, sar0, usd, usd0 } from "@/lib/format";
import type { HomeTotals, HomeYesterday } from "@/lib/home";
import { ShareBar } from "./share-bar";
import { PLATFORM_COLOR, type PlatformKey } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { money0, pct1 } from "@/price-structure/format";

export interface HomeCmlFigures {
  hasData: boolean;
  pct: number | null;
  planPct: number | null;
  sar: number | null;
  planSar: number | null;
  /** Shares of net revenue, worked out by Pricing; null while CML is withheld. */
  split: { cogs: number; ads: number; extra: number; cml: number } | null;
  withheld: "cost" | "products" | null;
  missingAds: number;
  yesterdayPct: number | null;
}

export interface CardLink {
  href: string;
  label: string;
}

/** Each card is null when its page is closed to the viewer. */
export interface HomeCardsProps {
  totals: HomeTotals;
  yesterday: HomeYesterday | null;
  spend: CardLink | null;
  revenue: CardLink | null;
  /** ROAS needs both sides; it sits in the revenue card. */
  roas: boolean;
  /** `null` figures = the brand has no live pricing setup. */
  cml: { link: CardLink; figures: HomeCmlFigures | null; yesterday: boolean } | null;
  /** The days' own lines, for the small drawings beside the figures. */
  trend: { spend: number[]; revenue: number[] };
}

const COLS: Record<number, string> = {
  1: "",
  2: "@2xl/main:grid-cols-2",
  3: "@2xl/main:grid-cols-2 @4xl/main:grid-cols-3",
};

/** The brand's numbers (list 6.2–6.7), each a door to the page it comes from. */
export function HomeCards({ totals, yesterday: y, spend, revenue, roas, cml, trend }: HomeCardsProps) {
  const count = [spend, revenue, cml].filter(Boolean).length;
  if (count === 0) return null;
  const partial = y !== null && y.uploaded > 0 && y.uploaded < y.running ? `${y.uploaded} of ${y.running} platforms` : null;
  const bars = spendBars(totals);
  return (
    <div className={cn("grid grid-cols-1 gap-4", COLS[count])}>
      {spend && (
        <MetricCard
          label="Ad spend"
          icon={MonitorPlay}
          value={usd0(totals.spend)}
          explain={{ k: "home.adSpend", steps: bars.map((b) => ({ label: b.label, value: b.display })) }}
          valueTitle={usd(totals.spend)}
          trend={trend.spend.length > 1 && <Sparkline values={trend.spend} color="var(--m-ads)" responsive height={36} />}
          caption={
            y &&
            y.running > 0 && (
              <Yesterday value={y.uploaded > 0 ? usd0(y.spendUsd) : null} missing="not uploaded" note={partial} />
            )
          }
          hideBreakdown
          door={spend}
        >
          {bars.length > 0 && (
            <ul className="mt-4 space-y-1 border-t border-line pt-3">
              {bars.map((b) => (
                <li key={b.key} className="flex min-h-7 items-center gap-2.5 text-[13px]">
                  <SeriesSwatch seriesKey={b.key} label={b.label} color={b.color} />
                  <span className="w-20 shrink-0 truncate font-medium text-ink" title={b.label}>
                    {b.label}
                  </span>
                  <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-3">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${Math.max(2, b.fraction * 100)}%`, background: b.color }}
                    />
                  </span>
                  <span className="min-w-16 shrink-0 text-right font-semibold tabular-nums text-ink">{b.display}</span>
                </li>
              ))}
            </ul>
          )}
        </MetricCard>
      )}
      {revenue && (
        <MetricCard
          label="Store revenue"
          icon={Store}
          value={sar0(totals.revenue)}
          explain={{ k: "home.storeRevenue" }}
          valueTitle={sar(totals.revenue)}
          trend={trend.revenue.length > 1 && <Sparkline values={trend.revenue} color="var(--m-store)" responsive height={36} />}
          caption={
            y &&
            totals.revenue !== null && (
              <Yesterday value={y.revenueSar === null ? null : sar0(y.revenueSar)} missing="no orders in yet" />
            )
          }
          hideBreakdown
          door={revenue}
        >
          {roas && (
            <SecondFigure
              label="ROAS from store revenue"
              value={fmtRoas(totals.roas)}
              explain={{ k: "home.roas" }}
              besideLabel={y && y.running > 0 ? "Yesterday" : undefined}
              beside={y && (y.roas === null ? "ads not all uploaded" : fmtRoas(y.roas))}
            />
          )}
        </MetricCard>
      )}
      {cml && <CmlCard {...cml} />}
    </div>
  );
}

/** The card's second number, under a hairline: its label, and a quieter figure to compare. */
function SecondFigure({
  label,
  value,
  besideLabel,
  beside,
  explain,
}: {
  label: string;
  value: string;
  /** Explanation mode: how this figure is worked out. */
  explain?: { k: ExplainKey; steps?: readonly ExplainStep[] };
  besideLabel?: string;
  beside?: React.ReactNode;
}) {
  return (
    <div className="mt-4 flex items-end justify-between gap-4 border-t border-line pt-3.5">
      <div className="min-w-0">
        <div className="text-label text-ink-2">{label}</div>
        <div className="mt-1 whitespace-nowrap font-display text-3xl leading-none tabular-nums text-ink">
          {explain ? (
            <Explain k={explain.k} value={value} steps={explain.steps}>
              {value}
            </Explain>
          ) : (
            value
          )}
        </div>
      </div>
      {besideLabel && beside && (
        <div className="min-w-0 text-right">
          <div className="text-label text-ink-2">{besideLabel}</div>
          <div className="mt-1 text-base font-semibold leading-tight tabular-nums text-ink">{beside}</div>
        </div>
      )}
    </div>
  );
}

const WITHHELD = { cost: "something sold has no cost", products: "an uploaded order lists no products" };

function CmlCard({ link, figures: f, yesterday }: NonNullable<HomeCardsProps["cml"]>) {
  if (!f || !f.hasData || f.withheld) {
    return (
      <MetricCard
        label="CML"
        icon={Calculator}
        value={f?.withheld ? "Incomplete" : "—"}
        explain={f ? { k: "home.cml" } : undefined}
        caption={!f ? "no live pricing setup yet" : f.withheld ? WITHHELD[f.withheld] : "no orders or ad spend in these dates"}
        hideBreakdown
        door={link}
      />
    );
  }
  return (
    <MetricCard
      label="CML"
      icon={Calculator}
      value={pct1(f.pct)}
      explain={{
        k: "home.cml",
        steps: f.split
          ? [
              { label: "Product cost, of net revenue", value: pct1(f.split.cogs) },
              { label: "Ads", value: pct1(f.split.ads) },
              { label: "Extra costs", value: pct1(f.split.extra) },
              { label: "Clean money left", value: pct1(f.split.cml) },
            ]
          : undefined,
      }}
      caption={
        <>
          <Against f={{ value: f.pct, plan: f.planPct }} kind="share" />
          {yesterday && (
            <span className="block">
              <Yesterday value={f.yesterdayPct === null ? null : pct1(f.yesterdayPct)} missing="not complete yet" />
            </span>
          )}
        </>
      }
      hideBreakdown
      door={link}
    >
      {f.sar !== null && (
        <>
          <SecondFigure
            label="CML in riyals"
            value={money0(f.sar)}
            besideLabel={f.planSar !== null ? "Plan" : undefined}
            beside={f.planSar !== null && money0(f.planSar)}
          />
          {f.planSar !== null && (
            <p className="mt-2 text-xs text-ink-2">
              <Against f={{ value: f.sar, plan: f.planSar }} kind="money" />
            </p>
          )}
        </>
      )}
      {f.split && <CmlSplit split={f.split} />}
      {f.missingAds > 0 && (
        <p className="mt-2 text-xs text-ink-2">{plural(f.missingAds, "day")} without ads left out</p>
      )}
    </MetricCard>
  );
}

/** Home's own colours, as its mockup drew them (user, 2026-12-27): Pricing's pages keep theirs. */
const SPLIT = [
  { key: "cogs", label: "COGS", color: "var(--series-8)" },
  { key: "ads", label: "Ads", color: "var(--m-ads)" },
  { key: "extra", label: "Extra costs", color: "var(--series-6)" },
  { key: "cml", label: "CML", color: "var(--m-pricing)" },
] as const;

/** Where each riyal went. */
function CmlSplit({ split }: { split: NonNullable<HomeCmlFigures["split"]> }) {
  return <ShareBar parts={SPLIT.map((p) => ({ ...p, value: split[p.key] }))} />;
}

function Yesterday({ value, missing, note }: { value: string | null; missing: string; note?: string | null }) {
  return (
    <span className="tabular-nums">
      Yesterday <span className="font-semibold text-ink">{value ?? missing}</span>
      {value !== null && note && ` · ${note}`}
    </span>
  );
}

/** Bars against the largest part, so the biggest fills its track. */
function spendBars({ parts }: HomeTotals): BreakdownBar[] {
  const max = Math.max(...parts.map((p) => p.usd), 0);
  return parts.map((p) => ({
    key: p.key,
    label: p.key === "costs" ? "Extra costs" : platformLabel(p.key),
    color: p.key === "costs" ? "var(--ink-3)" : PLATFORM_COLOR[p.key as PlatformKey],
    fraction: max > 0 ? p.usd / max : 0,
    display: usd0(p.usd),
  }));
}
