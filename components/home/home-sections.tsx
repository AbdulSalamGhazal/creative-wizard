import { homeBrandFigures, homeCml, homeFacts, homeMoney, homeStats } from "@/db/queries/home";
import { can, requireAuth } from "@/lib/auth";
import { shiftIso, type DateRangeValue } from "@/lib/date-presets";
import { latestCoverage } from "@/lib/budget";
import { monthDay } from "@/lib/format";
import { Suspense } from "react";
import { brandTotals, homeTotals, rangeWords, type HomeAccess } from "@/lib/home";
import { factsWanted, homeItems, visibleHomeItems } from "@/lib/home-attention";
import { PAGE_PERMS } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { withBrand } from "@/lib/brand-path";
import { HomeAttentionList } from "./home-attention-list";
import { HomeBrands } from "./home-brands";
import { HomeCards, type CardLink } from "./home-cards";
import { HomeChart } from "./home-chart";
import { HomePlan } from "./home-plan";
import { HomeStatsSkeleton } from "./home-skeletons";
import { HomeStatsTiles } from "./home-stats";

/**
 * Home's streamed parts. Each reads only what the viewer may open, so a number
 * they can't see is never sent to them.
 */
export interface HomePartProps {
  range: DateRangeValue;
  today: string;
  see: HomeAccess;
  /** `?from=…&to=…` to carry on, empty for this month so far. */
  query: string;
}

type Has = (p: Permission) => boolean;

/** The page a number comes from, on the same dates: the first of its pages the viewer can open. */
function doors(has: Has, { from, to }: DateRangeValue) {
  const dates = `?from=${from}&to=${to}`;
  const month = from.slice(0, 7) === to.slice(0, 7) ? `?month=${from.slice(0, 7)}` : "";
  const budget: CardLink = { href: `/budget${month}`, label: "Budget" };
  const pick = (options: Array<[Permission, CardLink]>) => options.find(([p]) => has(p))?.[1] ?? null;
  return {
    spend: pick([
      [PAGE_PERMS["/budget"], budget],
      [PAGE_PERMS["/overview"], { href: `/overview${dates}`, label: "Overview" }],
      [PAGE_PERMS["/summary"], { href: `/summary${dates}`, label: "Ads" }],
    ]),
    revenue: pick([
      [PAGE_PERMS["/store/insights"], { href: `/store/insights${dates}`, label: "Insights" }],
      [PAGE_PERMS["/store/orders"], { href: `/store/orders${dates}`, label: "Orders" }],
      [PAGE_PERMS["/budget"], budget],
    ]),
    plan: budget.href,
    cml: { href: `/price-structure/results${dates}`, label: "Results" },
    orders: pick([
      [PAGE_PERMS["/store/orders"], { href: `/store/orders${dates}`, label: "Orders" }],
      [PAGE_PERMS["/store/insights"], { href: `/store/insights${dates}`, label: "Insights" }],
      [PAGE_PERMS["/budget"], budget],
    ]),
    store: pick([[PAGE_PERMS["/store/insights"], { href: `/store/insights${dates}`, label: "Insights" }]]),
    ads: pick([[PAGE_PERMS["/summary"], { href: `/summary${dates}`, label: "Ads" }]]),
  };
}

/** "Sidra · Dec 1 – Dec 25 · ads through Dec 24 · store through Dec 25": whose page, and how fresh. */
export async function HomeFacts({ brand: name, range, today, see }: Omit<HomePartProps, "query"> & { brand: string }) {
  const money = see.spend || see.revenue ? await homeMoney(await getActiveAccountId(), range, today) : null;
  const ads = see.spend && money ? latestCoverage(money.model.coverage) : null;
  const store = see.revenue ? (money?.model.storeHorizon ?? null) : null;
  return (
    <>
      <bdi>{name}</bdi> · {rangeWords(range)}
      {ads && <> · ads through {monthDay(ads)}</>}
      {store && <> · store through {monthDay(store)}</>}
    </>
  );
}

/** The numbers, then the chart beside the plan. */
export async function HomeFigures({ range, today, see }: HomePartProps) {
  const [user, brand] = await Promise.all([requireAuth(), getActiveAccountId()]);
  const [money, cml] = await Promise.all([
    see.spend || see.revenue ? homeMoney(brand, range, today) : null,
    // With the equal period before: the Net revenue tile shows its change, and shares this read.
    see.cml ? homeCml(brand, range, today, true) : null,
  ]);
  const links = doors((p) => can(user, p), range);
  const none = { spend: null, revenue: null, roas: null, parts: [] };
  const all = money ? homeTotals(money.model, see.plan) : none;
  const known = (pick: "spendUsd" | "revenueSar") => (money?.days ?? []).flatMap((d) => d[pick] ?? []);
  return (
    <>
      <HomeCards
        totals={{
          spend: see.spend ? all.spend : null,
          revenue: see.revenue ? all.revenue : null,
          roas: see.spend && see.revenue ? all.roas : null,
          parts: see.spend ? all.parts : [],
        }}
        yesterday={
          money?.yesterday
            ? {
                ...money.yesterday,
                spendUsd: see.spend ? money.yesterday.spendUsd : null,
                revenueSar: see.revenue ? money.yesterday.revenueSar : null,
                roas: see.spend && see.revenue ? money.yesterday.roas : null,
              }
            : null
        }
        spend={see.spend ? links.spend : null}
        revenue={see.revenue ? links.revenue : null}
        roas={see.spend && see.revenue}
        cml={see.cml ? { link: links.cml, figures: cml, yesterday: range.to >= shiftIso(today, -1) } : null}
        trend={{ spend: see.spend ? known("spendUsd") : [], revenue: see.revenue ? known("revenueSar") : [] }}
      />
      <Suspense key={`stats ${range.from} ${range.to}`} fallback={<HomeStatsSkeleton />}>
        <HomeStatsStrip range={range} today={today} see={see} />
      </Suspense>
      {money && (
        <div className="grid grid-cols-1 gap-4 @4xl/main:grid-cols-12 @4xl/main:items-start">
          <div className={see.plan ? "min-w-0 @4xl/main:col-span-8" : "min-w-0 @4xl/main:col-span-12"}>
            <HomeChart
              days={money.days.map((d) => ({
                ...d,
                spendUsd: see.spend ? d.spendUsd : null,
                revenueSar: see.revenue ? d.revenueSar : null,
              }))}
              rate={money.rate}
              spend={see.spend}
              revenue={see.revenue}
              today={today}
            />
          </div>
          {see.plan && (
            <div className="min-w-0 @4xl/main:col-span-4">
              <HomePlan title={money.month ?? rangeWords(range)} card={money.model.card} href={links.plan} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** The smaller figures: their own stream, so the three cards never wait for them. */
async function HomeStatsStrip({ range, today, see }: Omit<HomePartProps, "query">) {
  const [user, brand] = await Promise.all([requireAuth(), getActiveAccountId()]);
  const [stats, cml] = await Promise.all([
    homeStats(brand, range, today, see),
    see.cml ? homeCml(brand, range, today, true) : undefined,
  ]);
  const links = doors((p) => can(user, p), range);
  return (
    <HomeStatsTiles
      stats={stats}
      net={cml === undefined ? undefined : (cml?.netRevenue ?? null)}
      range={range}
      links={{ orders: links.orders, net: see.cml ? links.cml : null, store: links.store, spend: links.spend, ads: links.ads }}
    />
  );
}

export async function HomeAttention({ today }: { today: string }) {
  const [user, brand] = await Promise.all([requireAuth(), getActiveAccountId()]);
  const has: Has = (p) => can(user, p);
  const want = factsWanted(has);
  if (!want) return null;
  const facts = await homeFacts(brand, today, want);
  return <HomeAttentionList items={visibleHomeItems(homeItems(facts), has)} />;
}

/** One row per brand they may open; nothing to compare with only one. */
export async function HomeBrandTable({ range, today, see, query }: HomePartProps) {
  const brands = await listAccounts();
  if (brands.length < 2) return null;
  const rows = await Promise.all(
    brands.map(async (b) => ({
      id: b.id,
      name: b.name,
      color: b.color,
      logoUrl: b.logoUrl,
      href: `${withBrand(b.slug, "/")}${query}`,
      ...(await homeBrandFigures(b.id, range, today, see)),
    })),
  );
  return (
    <HomeBrands
      rows={rows.map(({ parts: _parts, ...row }) => row)}
      see={see}
      totals={brandTotals(rows.map((r) => r.parts))}
      dates={rangeWords(range)}
    />
  );
}
