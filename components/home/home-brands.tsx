"use client";

import { useMemo } from "react";
import { BrandMark } from "@/components/account/brand-mark";
import { toneText } from "@/components/budget/budget-shared";
import { MetricCard } from "@/components/overview/metric-card";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { InfoTip } from "@/components/ui/info-tip";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { pacingTone } from "@/lib/budget";
import { int, plural, roas as fmtRoas, sar0, signedPct, usd0 } from "@/lib/format";
import { pct1 } from "@/price-structure/format";
import type { BrandTotals, HomeAccess } from "@/lib/home";
import { TABLE_KEYS } from "@/lib/table-columns";

export interface HomeBrandRow {
  id: string;
  name: string;
  color: string | null;
  logoUrl: string | null;
  /** That brand's Home, on the same dates. */
  href: string;
  spend: number | null;
  spendDeviation: number | null;
  revenue: number | null;
  revenueDeviation: number | null;
  cmlPct: number | null;
  cmlWithheld: boolean;
  orders: number | null;
  averageOrder: number | null;
  netRevenue: number | null;
  roas: number | null;
}

/**
 * Every brand the viewer may open (list 6.12; totals 2026-12-27): what they
 * add up to, then one row each. `dates` is the range in words.
 */
export function HomeBrands({ rows, see, totals, dates }: { rows: HomeBrandRow[]; see: HomeAccess; totals: BrandTotals; dates: string }) {
  const columns = useMemo<DataColumn<HomeBrandRow>[]>(() => {
    const num = (
      key: string,
      label: string,
      value: (r: HomeBrandRow) => number | null,
      show: (v: number | null) => React.ReactNode,
      total?: number | null,
    ): DataColumn<HomeBrandRow> => ({
      key,
      label,
      align: "right",
      render: (r) => <span className="tabular-nums">{show(value(r))}</span>,
      total: total === undefined ? undefined : () => <span className="tabular-nums">{show(total)}</span>,
      csv: value,
    });
    const vsPlan = (v: number | null) => (v === null ? "—" : <span className={toneText(pacingTone(v))}>{signedPct(v, 0)}</span>);
    return [
      {
        key: "brand",
        label: "Brand",
        pinned: true,
        href: (r) => r.href,
        render: (r) => (
          <span className="flex min-w-0 items-center gap-2">
            <BrandMark brand={r} size="md" />
            <bdi className="truncate">{r.name}</bdi>
          </span>
        ),
        total: () => "All brands",
        csv: (r) => r.name,
      },
      ...(see.revenue ? [num("orders", "Orders", (r) => r.orders, int, totals.orders)] : []),
      ...(see.revenue ? [num("revenue", "Revenue", (r) => r.revenue, sar0, totals.revenue)] : []),
      ...(see.cml ? [num("netRevenue", "Net revenue", (r) => r.netRevenue, sar0, totals.net)] : []),
      ...(see.revenue ? [num("averageOrder", "Average order", (r) => r.averageOrder, sar0, totals.averageOrder)] : []),
      ...(see.spend ? [num("spend", "Spend", (r) => r.spend, usd0, totals.spend)] : []),
      ...(see.spend && see.revenue ? [num("roas", "ROAS", (r) => r.roas, fmtRoas, totals.roas)] : []),
      ...(see.cml
        ? [
            {
              key: "cml",
              label: "CML",
              align: "right" as const,
              render: (r: HomeBrandRow) => <span className="tabular-nums">{r.cmlWithheld ? "Incomplete" : pct1(r.cmlPct)}</span>,
              total: () => <span className="tabular-nums">{pct1(totals.cmlPct)}</span>,
              csv: (r: HomeBrandRow) => r.cmlPct,
            },
          ]
        : []),
      ...(see.spend && see.plan ? [num("spendVsPlan", "Spend vs plan", (r) => r.spendDeviation, vsPlan)] : []),
      ...(see.revenue && see.plan ? [num("revenueVsPlan", "Revenue vs plan", (r) => r.revenueDeviation, vsPlan)] : []),
    ];
  }, [see, totals]);
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.HOME_BRANDS, hideable, defaults: hideable });
  const both = see.spend && see.revenue;
  const tile = (props: Parameters<typeof MetricCard>[0]) => <MetricCard size="sm" hideBreakdown {...props} />;
  return (
    <section className="min-w-0 space-y-3" aria-labelledby="home-brands">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h2 id="home-brands" className="text-lg font-bold tracking-tight text-ink">
          All your brands
        </h2>
        <span className="text-sm text-ink-2">
          {plural(rows.length, "brand")} · {dates}
        </span>
        {(both || see.cml) && (
          <InfoTip label="How the totals are worked out">
            Orders and money are added up. ROAS is every brand&apos;s store revenue over every brand&apos;s ad spend with extra
            costs, its dollars turned to riyals at its own rate. CML is every brand&apos;s clean money left over every brand&apos;s
            net revenue. A brand missing one side is left out of both.
          </InfoTip>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 @3xl/main:grid-cols-5 [&>*:first-child:nth-last-child(odd)]:col-span-2 @3xl/main:[&>*:first-child:nth-last-child(odd)]:col-span-1">
        {see.revenue && tile({ label: "Orders", value: int(totals.orders), empty: totals.orders === null })}
        {see.revenue && tile({ label: "Store revenue", value: sar0(totals.revenue), empty: totals.revenue === null })}
        {see.spend && tile({ label: "Ad spend", value: usd0(totals.spend), empty: totals.spend === null })}
        {both && tile({ label: "ROAS", value: fmtRoas(totals.roas), empty: totals.roas === null, explain: { k: "home.brandsTotals" } })}
        {see.cml &&
          tile({
            label: "CML",
            value: pct1(totals.cmlPct),
            explain: { k: "home.brandsTotals" },
            empty: totals.cmlPct === null,
            caption: totals.cmlPct !== null && totals.cmlMissing > 0 ? `${plural(totals.cmlMissing, "brand")} without a CML left out` : undefined,
          })}
      </div>
      <DataTable<HomeBrandRow>
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        showTotals
        minWidthClass="min-w-[980px]"
        {...cols.tableProps}
      />
    </section>
  );
}
