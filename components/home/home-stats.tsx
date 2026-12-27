import type { ReactNode } from "react";
import { MetricCard } from "@/components/overview/metric-card";
import { Against } from "@/components/price-structure/results/against";
import type { HomeStats, HomeStoreStats, Then } from "@/db/queries/home";
import type { DateRangeValue } from "@/lib/date-presets";
import { int, plural, sar0, usd } from "@/lib/format";
import { computeDelta, deltaVsLabel } from "@/lib/period";
import { pct1 } from "@/price-structure/format";
import type { Figure } from "@/price-structure/actual/results";
import type { CardLink } from "./home-cards";
import { ShareBar } from "./share-bar";

/** The page each small figure comes from; null = no page of it is open to the viewer. */
export interface HomeStatsLinks {
  orders: CardLink | null;
  net: CardLink | null;
  store: CardLink | null;
  spend: CardLink | null;
  ads: CardLink | null;
}

export interface HomeStatsProps {
  stats: HomeStats;
  /** Pricing's net revenue: `undefined` = Pricing is closed to the viewer, `null` = no live setup. */
  net: Figure | null | undefined;
  range: DateRangeValue;
  links: HomeStatsLinks;
}

/**
 * The brand's smaller figures, under its three cards (2026-12-27). Each is
 * another page's own number beside the equal period before; a figure whose
 * page is closed to the viewer is not drawn.
 */
export function HomeStatsTiles({ stats, net, range, links }: HomeStatsProps) {
  const vs = (now: number | null, before: number | null, show: (v: number | null) => string) => ({
    delta: computeDelta(now, before),
    deltaVs: deltaVsLabel(range.from, range.to, show(before)),
  });
  const tile = (props: Parameters<typeof MetricCard>[0]) => <MetricCard size="sm" hideBreakdown {...props} />;
  const door = (link: CardLink | null) => link ?? undefined;
  const store = stats.store;
  const of = <K extends keyof HomeStoreStats>(key: K): Then<HomeStoreStats[K]> | null =>
    store && { now: store.now[key], before: store.before[key] };
  const average = of("averageOrder");
  const profit = of("grossProfit");
  const delivery = of("deliveryRate");
  const fresh = of("newShare");
  const before = (v: number | null): ReactNode => v !== null && <span className="tabular-nums">{pct1(v)} before</span>;

  const tiles: ReactNode[] = [];
  if (stats.orders) {
    const o = stats.orders;
    tiles.push(
      tile({
        label: "Orders",
        value: int(o.now),
        empty: o.now === null,
        ...vs(o.now, o.before, int),
        caption:
          o.now === null ? "no orders in these dates" : o.yesterday !== null ? (
            <span className="tabular-nums">
              Yesterday <span className="font-semibold text-ink">{int(o.yesterday)}</span>
            </span>
          ) : undefined,
        door: door(links.orders),
      }),
    );
  }
  if (net !== undefined) {
    tiles.push(
      tile({
        label: "Net revenue",
        value: net ? sar0(net.value) : "—",
        valueTitle: net?.value != null ? "After coupons and offers, before VAT; open orders at the delivery rate" : undefined,
        empty: !net || net.value === null,
        ...(net ? vs(net.value, net.prev, sar0) : {}),
        caption: !net ? "no live pricing setup yet" : net.value === null ? "no orders in these dates" : <Against f={net} kind="money" />,
        door: door(links.net),
      }),
    );
  }
  if (average) {
    tiles.push(
      tile({
        label: "Average order",
        value: sar0(average.now),
        empty: average.now === null,
        ...vs(average.now, average.before, sar0),
        door: door(links.store),
      }),
    );
  }
  if (stats.adCostPerOrder) {
    const c = stats.adCostPerOrder;
    tiles.push(
      tile({
        label: "Ad cost per order",
        value: usd(c.now),
        valueTitle: "Ad spend with extra costs ÷ store orders, over the days every platform is uploaded",
        empty: c.now === null,
        ...vs(c.now, c.before, usd),
        deltaInverted: true,
        caption: c.now === null ? "needs orders and uploaded ads on the same days" : undefined,
        door: door(links.spend),
      }),
    );
  }
  if (profit && store) {
    const without = store.now.unitsWithoutCost;
    tiles.push(
      tile({
        label: "Gross profit",
        value: sar0(profit.now),
        valueTitle: profit.now !== null ? "Product sales before VAT minus product cost, on orders not cancelled or returned" : undefined,
        empty: profit.now === null,
        ...(profit.now === null ? {} : vs(profit.now, profit.before, sar0)),
        caption:
          profit.now === null ? "no sold product has a cost yet" : without > 0 ? `${plural(without, "unit")} without a cost left out` : undefined,
        door: door(links.store),
      }),
    );
  }
  if (delivery && store) {
    const s = store.now;
    tiles.push(
      tile({
        label: "Delivery rate",
        value: pct1(delivery.now),
        valueTitle: "Delivered ÷ (delivered + cancelled + returned + on the way)",
        empty: delivery.now === null,
        caption: delivery.now === null ? "no order has a status in these dates" : before(delivery.before),
        door: door(links.store),
        children:
          delivery.now !== null && s.onTheWayShare !== null && s.lostShare !== null ? (
            <ShareBar
              parts={[
                { key: "delivered", label: "Delivered", color: "var(--pos)", value: delivery.now },
                { key: "way", label: "On the way", color: "var(--series-8)", value: s.onTheWayShare },
                { key: "lost", label: "Lost", color: "var(--neg)", value: s.lostShare },
              ]}
            />
          ) : undefined,
      }),
    );
  }
  if (fresh) {
    tiles.push(
      tile({
        label: "New customers",
        value: pct1(fresh.now),
        valueTitle: "First orders ÷ orders whose customer is known",
        empty: fresh.now === null,
        caption: fresh.now === null ? "no customers on these orders" : before(fresh.before),
        door: door(links.store),
        children:
          fresh.now !== null ? (
            <ShareBar
              parts={[
                { key: "new", label: "New", color: "var(--m-store)", value: fresh.now },
                { key: "returning", label: "Returning", color: "var(--series-2)", value: 1 - fresh.now },
              ]}
            />
          ) : undefined,
      }),
    );
  }
  if (stats.ads) {
    const a = stats.ads;
    tiles.push(
      tile({
        label: "Running ads",
        value: int(a.running),
        valueTitle: "Ads with spend inside the brand's active window, on any platform",
        caption: a.tired === null ? undefined : a.tired > 0 ? `${int(a.tired)} getting tired` : "none getting tired",
        door: door(links.ads),
      }),
    );
  }
  if (tiles.length === 0) return null;
  return (
    <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-4">
      {tiles.map((t, i) => (
        <div key={i} className="grid min-w-0">
          {t}
        </div>
      ))}
    </div>
  );
}
