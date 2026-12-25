"use client";

import { useMemo } from "react";
import { BrandMark } from "@/components/account/brand-mark";
import { toneText } from "@/components/budget/budget-shared";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { pacingTone } from "@/lib/budget";
import { sar0, signedPct, usd0 } from "@/lib/format";
import { pct1 } from "@/price-structure/format";
import type { HomeAccess } from "@/lib/home";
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
}

/** One row per brand the viewer may open (list 6.12). */
export function HomeBrands({ rows, see }: { rows: HomeBrandRow[]; see: HomeAccess }) {
  const columns = useMemo<DataColumn<HomeBrandRow>[]>(() => {
    const num = (key: string, label: string, value: (r: HomeBrandRow) => number | null, show: (v: number | null) => React.ReactNode): DataColumn<HomeBrandRow> => ({
      key,
      label,
      align: "right",
      render: (r) => <span className="tabular-nums">{show(value(r))}</span>,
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
        csv: (r) => r.name,
      },
      ...(see.spend ? [num("spend", "Spend", (r) => r.spend, usd0)] : []),
      ...(see.spend && see.plan ? [num("spendVsPlan", "Spend vs plan", (r) => r.spendDeviation, vsPlan)] : []),
      ...(see.revenue ? [num("revenue", "Revenue", (r) => r.revenue, sar0)] : []),
      ...(see.revenue && see.plan ? [num("revenueVsPlan", "Revenue vs plan", (r) => r.revenueDeviation, vsPlan)] : []),
      ...(see.cml
        ? [
            {
              key: "cml",
              label: "CML",
              align: "right" as const,
              render: (r: HomeBrandRow) => <span className="tabular-nums">{r.cmlWithheld ? "Incomplete" : pct1(r.cmlPct)}</span>,
              csv: (r: HomeBrandRow) => r.cmlPct,
            },
          ]
        : []),
    ];
  }, [see]);
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.HOME_BRANDS, hideable, defaults: hideable });
  return (
    <section className="min-w-0 space-y-3 @4xl/main:col-span-7" aria-labelledby="home-brands">
      <h2 id="home-brands" className="text-base font-bold tracking-tight text-ink">
        Your brands
      </h2>
      <DataTable<HomeBrandRow>
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        minWidthClass="min-w-[640px]"
        {...cols.tableProps}
      />
    </section>
  );
}
