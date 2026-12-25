import { homeBrandFigures, homeCml, homeFacts, homeMoney } from "@/db/queries/home";
import { can, requireAuth } from "@/lib/auth";
import { shiftIso, type DateRangeValue } from "@/lib/date-presets";
import { homeTotals, rangeWords, type HomeAccess } from "@/lib/home";
import { factsWanted, homeItems, visibleHomeItems } from "@/lib/home-attention";
import { PAGE_PERMS } from "@/lib/page-gates";
import type { Permission } from "@/lib/permissions";
import { getActiveAccountId, listAccounts } from "@/lib/tenant";
import { withBrand } from "@/lib/brand-path";
import { HomeAttentionList } from "./home-attention-list";
import { HomeBrands } from "./home-brands";
import { HomeCards, type CardLink } from "./home-cards";
import { HomeChart } from "./home-chart";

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
    roas: pick([[PAGE_PERMS["/budget"], budget]]),
    cml: { href: `/price-structure/results${dates}`, label: "Results" },
  };
}

/** The four numbers and the chart under them. */
export async function HomeFigures({ range, today, see, children }: HomePartProps & { children: React.ReactNode }) {
  const [user, brand] = await Promise.all([requireAuth(), getActiveAccountId()]);
  const [money, cml] = await Promise.all([
    see.spend || see.revenue ? homeMoney(brand, range, today) : null,
    see.cml ? homeCml(brand, range, today) : null,
  ]);
  const links = doors((p) => can(user, p), range);
  const none = { spend: null, revenue: null, roas: null, parts: [] };
  const all = money ? homeTotals(money.model, see.plan) : none;
  return (
    <>
      <HomeCards
        title={money?.month ?? rangeWords(range)}
        totals={{
          spend: see.spend ? all.spend : null,
          revenue: see.revenue ? all.revenue : null,
          roas: see.spend && see.revenue ? all.roas : null,
          parts: see.spend ? all.parts : [],
        }}
        plan={see.plan && money ? money.model.card : null}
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
        roas={see.spend && see.revenue ? { link: links.roas } : null}
        cml={see.cml ? { link: links.cml, figures: cml, yesterday: range.to >= shiftIso(today, -1) } : null}
      />
      <div className="grid gap-4 @4xl/main:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @4xl/main:items-start">
        {children}
        {money && (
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
        )}
      </div>
    </>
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
  return <HomeBrands rows={rows} see={see} />;
}
