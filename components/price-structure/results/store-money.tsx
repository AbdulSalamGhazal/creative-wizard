"use client";

import { useMemo } from "react";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { TABLE_KEYS } from "@/lib/table-columns";
import type { ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1 } from "@/price-structure/format";
import { SectionCard, TableTitle } from "../section-card";
import { StepBars, type StepBar } from "./step-bars";

/** A deduction as a step: 0 stays 0 (never "−0"). */
const neg = (v: number) => (v === 0 ? 0 : -v);

/** The steps from the store's total to net revenue: the card below, and the Net revenue tile's explanation. */
export function storeTotalBars(s: ResultsModel["store"]): StepBar[] {
  return [
    { key: "total", label: "Store total", value: s.storeTotalInclVat, kind: "total" },
    { key: "vat", label: "VAT", value: neg(s.vat), kind: "step", color: "var(--ink-3)" },
    { key: "lost", label: "Lost orders", value: neg(s.lostNet), kind: "step", color: "var(--neg)", title: "Cancelled, deleted or returned" },
    { key: "open", label: "Open, expected to fail", value: neg(s.openFailNet + s.uploadedFailNet), kind: "step", color: "var(--neg)" },
    { key: "net", label: "Net revenue", value: s.netRevenue, kind: "total", strong: true },
  ];
}

/** The store's total down to net revenue: what VAT, the lost orders and the open ones took. */
export function StoreTotal({ model }: { model: ResultsModel }) {
  const bars = storeTotalBars(model.store);
  return (
    <SectionCard title="From the store's total to net revenue" subtitle="SAR">
      <StepBars bars={bars} />
    </SectionCard>
  );
}

/** Closed at the foot of the page: the orders still open, day by day. */
export function OpenOrdersSection({ model }: { model: ResultsModel }) {
  const s = model.store;
  return (
    <CollapsibleSection title="Open orders" subtitle={`${int0(s.openTotal.open)} open, ${int0(s.counts.lost)} lost`}>
      <OpenOrders store={s} />
    </CollapsibleSection>
  );
}

/** Open-orders columns a person opts into: kept off the phone's width by default. */
const OPEN_DEFAULT_HIDDEN = ["delivered", "openNet"];

/** A count that can be fractional (an expected number of orders): whole when it is, one decimal otherwise. */
const count1 = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? int0(v) : v.toFixed(1));

function OpenOrders({ store }: { store: ResultsModel["store"] }) {
  type Row = ResultsModel["store"]["open"][number];
  const t = store.openTotal;
  const columns: DataColumn<Row>[] = useMemo(() => {
    const num = (v: string) => <span className="tabular-nums">{v}</span>;
    return [
      { key: "day", label: "Order day", pinned: true, render: (o) => num(o.day), total: () => "Total" },
      { key: "placed", label: "Orders", align: "right", render: (o) => num(int0(o.placed)), total: () => num(int0(t.placed)) },
      { key: "delivered", label: "Delivered", align: "right", render: (o) => num(int0(o.delivered)), total: () => num(int0(t.delivered)) },
      { key: "lost", label: "Lost", align: "right", render: (o) => num(int0(o.lost)), total: () => num(int0(t.lost)) },
      { key: "open", label: "Open", align: "right", render: (o) => num(int0(o.open)), total: () => num(int0(t.open)) },
      { key: "fail", label: "Expected to fail", align: "right", render: (o) => num(count1(o.projectedFail)), total: () => num(count1(t.projectedFail)) },
      { key: "factor", label: "Each counts at", align: "right", render: (o) => num(pct1(o.factor)), total: () => num(pct1(t.factor)) },
      { key: "openNet", label: "Open net revenue", align: "right", render: (o) => num(money0(o.openNet)), total: () => num(money0(t.openNet)) },
      { key: "expected", label: "Expected", align: "right", render: (o) => num(money0(o.expectedNet)), total: () => num(money0(t.expectedNet)) },
    ];
  }, [t]);
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_OPEN, hideable, defaults: hideable, defaultHidden: OPEN_DEFAULT_HIDDEN });
  return (
    <DataTable<Row>
      heading={
        <TableTitle
          title="Open orders"
          subtitle={`Held to ${pct1(store.deliveryRate)} delivered`}
          info="Each order day is held to the brand's delivery rate (Admin → Brands), counted in orders. The orders it has already lost count toward it; only the rest is expected to fail, spread evenly over the day's open orders."
        />
      }
      columns={columns}
      rows={store.open}
      rowKey={(o) => o.day}
      showTotals={store.open.length > 1}
      pageSize={31}
      empty={<span className="text-xs text-ink-2">Every order is closed.</span>}
      {...cols.tableProps}
    />
  );
}
