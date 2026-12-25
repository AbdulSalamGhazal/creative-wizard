"use client";

import { useMemo } from "react";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import { blend, type Blend } from "@/price-structure/engine/blend";
import type { PlanResult } from "@/price-structure/engine/plan";
import type { Product, Settings } from "@/price-structure/engine/types";
import { DASH, money0, num2, pct1, pct2, roas2, usd0 } from "@/price-structure/format";
import { Num } from "../num";
import { productColor } from "../palette";
import { TableTitle } from "../section-card";

/** Extra costs sell nothing; other products are sold with no orders or ads of their own. */
const offered = (r: Row) => r.kind === "product" || r.kind === "offer";
const sold = (r: Row) => r.kind !== "extra";
const NONE = <span className="text-ink-3">{DASH}</span>;

interface Row {
  key: string;
  kind: "product" | "offer" | "other" | "extra";
  label: string;
  color?: string;
  b: Blend;
  spendShare: number;
}

const num1 = (v: number) => num2(Math.round(v * 10) / 10);

/** The blend's other outputs — offered, collapsed on a first visit. */
const BREAKDOWN_DEFAULT_HIDDEN = [
  "delivered",
  "netRevenue",
  "cogs",
  "contribution",
  "acct",
  "cpa",
] as const;

/** Products with orders (their blend), then their offers; what else sells; the extra costs; the total. */
export function PlanBreakdown({ result, products, settings, mult, perLabel }: { result: PlanResult; products: readonly Product[]; settings: Settings; mult: number; perLabel: string }) {
  const { lines, total, other, extra } = result;
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const spend = total.adSpend || 1;
    for (const p of products) {
      const mine = lines.filter((l) => l.product.id === p.id && l.orders > 0);
      if (mine.length === 0) continue;
      const pb = blend(mine, settings);
      out.push({ key: p.id, kind: "product", label: p.name, color: productColor(p.colorSlot), b: pb, spendShare: pb.adSpend / spend });
      for (const l of mine) {
        const ob = blend([l], settings);
        out.push({ key: l.offer.id, kind: "offer", label: l.offer.name, b: ob, spendShare: ob.adSpend / spend });
      }
    }
    const none = blend([], settings);
    if (other.gross > 0) {
      const b = { ...none, gross: other.gross, netRevenue: other.netRevenue, cogs: other.cogs, contribution: other.cml, profit: other.cml, margin: other.cml / other.netRevenue, cogsPct: other.cogs / other.netRevenue };
      out.push({ key: "other", kind: "other", label: "Other products", b, spendShare: 0 });
    }
    if (extra > 0) out.push({ key: "extra", kind: "extra", label: "Extra costs", b: { ...none, contribution: -extra, profit: -extra }, spendShare: 0 });
    return out;
  }, [lines, total.adSpend, other, extra, products, settings]);

  const columns = useMemo<DataColumn<Row>[]>(
    () => [
      {
        key: "name",
        label: "Product / offer",
        pinned: true,
        render: (r) => (
          <span className={r.kind === "offer" ? "block truncate pl-5 text-ink-2" : "inline-flex max-w-full items-center gap-2 font-medium text-ink"}>
            {r.color && <span className="size-2 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden />}
            <span className="truncate" dir="auto">{r.label}</span>
          </span>
        ),
        total: () => "Total",
      },
      { key: "orders", label: "Orders", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{num1(r.b.orders * mult)}</span> : NONE, total: () => <span className="tabular-nums">{num1(total.orders * mult)}</span> },
      { key: "revenue", label: "Revenue (SAR)", align: "right", render: (r) => sold(r) ? <span className="tabular-nums">{money0(r.b.gross * mult)}</span> : NONE, total: () => <span className="tabular-nums">{money0(total.gross * mult)}</span> },
      { key: "budget", label: "Ad budget ($)", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{usd0((r.b.adSpend * mult) / settings.usdToSar)}</span> : NONE, total: () => <span className="tabular-nums">{usd0((total.adSpend * mult) / settings.usdToSar)}</span> },
      { key: "spendShare", label: "Share of spend", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{pct1(r.spendShare)}</span> : NONE, total: () => <span className="tabular-nums">100%</span> },
      { key: "roas", label: "ROAS", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{roas2(r.b.platformRoas)}</span> : NONE, total: () => <span className="tabular-nums">{roas2(total.platformRoas)}</span> },
      { key: "acct", label: "Accountant ROAS", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{roas2(r.b.accountantRoas)}</span> : NONE, total: () => <span className="tabular-nums">{roas2(total.accountantRoas)}</span> },
      { key: "cogsPct", label: "COGS %", align: "right", render: (r) => sold(r) ? <span className="tabular-nums">{pct2(r.b.cogsPct)}</span> : NONE, total: () => <span className="tabular-nums">{pct2(total.cogsPct)}</span> },
      { key: "mktPct", label: "Marketing %", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{pct2(r.b.marketingPct)}</span> : NONE, total: () => <span className="tabular-nums">{pct2(total.marketingPct)}</span> },
      { key: "cml", label: "CML (SAR)", align: "right", render: (r) => <Num value={r.b.profit * mult} kind="money0" />, total: () => <Num value={total.profit * mult} kind="money0" /> },
      { key: "cmlPct", label: "CML %", align: "right", render: (r) => sold(r) ? <Num value={r.b.margin} kind="pct2" /> : NONE, total: () => <Num value={total.margin} kind="pct2" /> },
      // Optional (defaultHidden): the blend's other outputs, at the same scale.
      { key: "delivered", label: "Delivered", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{num1(r.b.delivered * mult)}</span> : NONE, total: () => <span className="tabular-nums">{num1(total.delivered * mult)}</span> },
      { key: "units", label: "Units", align: "right", render: (r) => offered(r) ? <span className="tabular-nums">{num1(r.b.units * mult)}</span> : NONE, total: () => <span className="tabular-nums">{num1(total.units * mult)}</span> },
      { key: "netRevenue", label: "Net revenue (SAR)", align: "right", render: (r) => sold(r) ? <span className="tabular-nums">{money0(r.b.netRevenue * mult)}</span> : NONE, total: () => <span className="tabular-nums">{money0(total.netRevenue * mult)}</span> },
      { key: "cogs", label: "COGS (SAR)", align: "right", render: (r) => sold(r) ? <span className="tabular-nums">{money0(r.b.cogs * mult)}</span> : NONE, total: () => <span className="tabular-nums">{money0(total.cogs * mult)}</span> },
      { key: "contribution", label: "Contribution (SAR)", align: "right", render: (r) => <Num value={r.b.contribution * mult} kind="money0" />, total: () => <Num value={total.contribution * mult} kind="money0" /> },
      { key: "cpa", label: "CPA $", align: "right", render: (r) => offered(r) ? <Num value={r.b.cpaUsd} kind="usd2" red={false} /> : NONE, total: () => <Num value={total.cpaUsd} kind="usd2" red={false} /> },
    ],
    [mult, total, settings.usdToSar],
  );
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.PS_PLAN_BREAKDOWN,
    hideable,
    defaults: hideable,
    defaultHidden: BREAKDOWN_DEFAULT_HIDDEN,
  });

  return (
    <DataTable<Row>
      heading={
        <TableTitle
          title="Per product and offer"
          subtitle={perLabel}
          info="Revenue is what customers pay, incl. VAT. Every percentage is of net revenue: delivered orders, before VAT."
        />
      }
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      rowClassName={(r) => (r.kind === "offer" ? "" : "bg-surface-2/40")}
      showTotals={rows.length > 0}
      minWidthClass="min-w-[960px]"
      empty={<span className="text-xs text-ink-2">No orders planned.</span>}
      {...cols.tableProps}
    />
  );
}
