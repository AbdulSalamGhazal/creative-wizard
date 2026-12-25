"use client";

import { ArrowRight } from "lucide-react";
import Link from "@/components/nav/link";
import { Hero, platformLabel } from "@/components/budget/budget-shared";
import { RangeCard, type RangeCardExtras } from "@/components/budget/range-card";
import type { BreakdownBar } from "@/components/overview/metric-card";
import { Against } from "@/components/price-structure/results/against";
import type { RangeCardData } from "@/lib/budget-range";
import { plural, roas as fmtRoas, sar, usd } from "@/lib/format";
import type { HomeTotals, HomeYesterday } from "@/lib/home";
import { PLATFORM_COLOR, type PlatformKey } from "@/lib/palette";
import { cn } from "@/lib/utils";
import { money0, pct1 } from "@/price-structure/format";

export interface HomeCmlFigures {
  hasData: boolean;
  pct: number | null;
  planPct: number | null;
  sar: number | null;
  planSar: number | null;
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
  title: string;
  totals: HomeTotals;
  /** Budget's card, only for someone who may open Budget. */
  plan: RangeCardData | null;
  yesterday: HomeYesterday | null;
  spend: CardLink | null;
  revenue: CardLink | null;
  roas: { link: CardLink | null } | null;
  /** `null` figures = the brand has no live pricing setup. */
  cml: { link: CardLink; figures: HomeCmlFigures | null; yesterday: boolean } | null;
}

const COLS: Record<number, string> = {
  1: "",
  2: "@2xl/main:grid-cols-2",
  3: "@2xl/main:grid-cols-3",
  4: "@xl/main:grid-cols-2 @5xl/main:grid-cols-4",
};

/** The brand's four numbers (list 6.2–6.7), each a door to the page it comes from. */
export function HomeCards(props: HomeCardsProps) {
  const { title, totals, plan, yesterday: y, spend, revenue, roas, cml } = props;
  const count = [spend, revenue, roas, cml].filter(Boolean).length;
  const partial = y !== null && y.uploaded > 0 && y.uploaded < y.running ? `${y.uploaded} of ${y.running} platforms` : null;
  // A figure in Budget's words, or bare for someone Budget is closed to.
  const money = (metric: "spend" | "revenue" | "roas", label: string, value: string, extras: RangeCardExtras) =>
    plan && (metric === "roas" ? plan.roas.target !== null : plan[metric].bar.plan > 0) ? (
      <RangeCard metric={metric} title={title} card={plan} fmtSpend={usd} extras={extras} />
    ) : (
      <Hero {...extras} label={label} value={value} context={plan ? "no plan for this range" : <>in {title}</>} />
    );
  return (
    <div className={cn("grid grid-cols-1 gap-3", COLS[count])}>
      {spend &&
        money("spend", "Spend", usd(totals.spend), {
          aside: <PageLink {...spend} />,
          bars: spendBars(totals),
          footer: y && y.running > 0 && (
            <Yesterday value={y.uploaded > 0 ? usd(y.spendUsd) : null} missing="not uploaded" note={partial} />
          ),
        })}
      {revenue &&
        money("revenue", "Revenue", sar(totals.revenue), {
          aside: <PageLink {...revenue} />,
          footer: y && totals.revenue !== null && <Yesterday value={y.revenueSar === null ? null : sar(y.revenueSar)} missing="no orders in yet" />,
        })}
      {roas &&
        money("roas", "ROAS", fmtRoas(totals.roas), {
          aside: roas.link && <PageLink {...roas.link} />,
          footer: y && y.running > 0 && (
            <Yesterday value={y.roas === null ? null : fmtRoas(y.roas)} missing="ads not all uploaded" />
          ),
        })}
      {cml && <CmlCard {...cml} />}
    </div>
  );
}

const WITHHELD = { cost: "something sold has no cost", products: "an uploaded order lists no products" };

function CmlCard({ link, figures: f, yesterday }: NonNullable<HomeCardsProps["cml"]>) {
  const aside = <PageLink {...link} />;
  if (!f || !f.hasData || f.withheld) {
    return (
      <Hero
        label="CML"
        aside={aside}
        value={f?.withheld ? "Incomplete" : "—"}
        context={!f ? "no live pricing setup yet" : f.withheld ? WITHHELD[f.withheld] : "no orders or ad spend in these dates"}
      />
    );
  }
  return (
    <Hero
      label="CML"
      aside={aside}
      value={pct1(f.pct)}
      context={<Against f={{ value: f.pct, plan: f.planPct }} kind="share" />}
      footer={yesterday && <Yesterday value={f.yesterdayPct === null ? null : pct1(f.yesterdayPct)} missing="not complete yet" />}
    >
      {f.sar !== null && (
        <p className="mt-3 text-sm tabular-nums text-ink">
          {money0(f.sar)} SAR{" "}
          <span className="text-xs text-ink-3">
            <Against f={{ value: f.sar, plan: f.planSar }} kind="money" />
          </span>
        </p>
      )}
      {f.missingAds > 0 && (
        <p className="mt-2 text-xs text-ink-2">{plural(f.missingAds, "day")} without ads left out</p>
      )}
    </Hero>
  );
}

function PageLink({ href, label }: CardLink) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 rounded-sm text-xs text-ink-2 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
    >
      {label}
      <ArrowRight className="h-3 w-3" aria-hidden />
    </Link>
  );
}

function Yesterday({ value, missing, note }: { value: string | null; missing: string; note?: string | null }) {
  return (
    <span className="tabular-nums">
      Yesterday <span className="text-ink-2">{value ?? missing}</span>
      {value !== null && note && ` · ${note}`}
    </span>
  );
}

function spendBars({ parts, spend }: HomeTotals): BreakdownBar[] {
  return parts.map((p) => ({
    key: p.key,
    label: p.key === "costs" ? "Extra costs" : platformLabel(p.key),
    color: p.key === "costs" ? "var(--ink-3)" : PLATFORM_COLOR[p.key as PlatformKey],
    fraction: spend ? p.usd / spend : 0,
    display: usd(p.usd),
  }));
}
