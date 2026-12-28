"use client";

import { useMemo } from "react";
import Link from "@/components/nav/link";
import { ListHeading } from "@/components/creative/list-heading";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { DownloadCsvButton } from "@/components/ui/download-csv-button";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { InfoTip } from "@/components/ui/info-tip";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { rowsToCsv, type CsvColumn } from "@/lib/csv-export";
import type { ExplainKey } from "@/lib/explain/catalog";
import { isPlainClick } from "@/lib/shallow-url";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import type { Evaluated, OfferRow } from "@/price-structure/engine/all-offers";
import { mechanicText } from "@/price-structure/engine/mechanics";
import { METRICS, metricValue, rankCompare, statusAgainst } from "@/price-structure/engine/metrics";
import type { MetricKey, Product, Status } from "@/price-structure/engine/types";
import { formatMetric, money0, targetText } from "@/price-structure/format";
import { MetricSelect } from "../metric-select";
import { Num, type NumKind } from "../num";
import { productColor, STATUS_META } from "../palette";
import { StatusBadge } from "../status-badge";

export type CostView = "pct" | "sar";
export type Grouping = "grouped" | "ranked";

/** The table's optional columns — the engine's other outputs, collapsed on a first visit. */
const DEFAULT_HIDDEN = ["netRevenue", "vat", "discountValue", "deliveryRate", "contribution", "adCostPct"] as const;

type Row = { kind: "product"; key: string; product: Product } | { kind: "offer"; key: string; row: OfferRow };

/** A number column: what it reads, how it shows, and its CSV cell. */
interface NumCol {
  key: string;
  label: string;
  kind: NumKind;
  value: (o: OfferRow) => number;
  /** The hover on each cell; a column with an `explain` door has none. */
  title?: string;
  /** Explanation mode: one sign on the column's header. */
  explain?: ExplainKey;
  /** Colour a negative red (off where a negative means nothing bad). */
  red?: boolean;
}

/** Percentages go to the file as 40.12 under a "%" header, the rest to the cent. */
const csvNumber = (kind: NumKind, v: number): number | null => {
  if (!Number.isFinite(v)) return null;
  return Math.round((kind === "pct1" || kind === "pct2" ? v * 100 : v) * 100) / 100;
};
const csvLabel = (c: NumCol) => (c.kind.startsWith("pct") && !c.label.includes("%") ? `${c.label} %` : c.label);

/** Every offer at the order the table shows: by product, or best first by one number. */
export function orderedOffers(evaluated: Evaluated, grouping: Grouping, metric: MetricKey): OfferRow[] {
  if (grouping === "grouped") return evaluated.rows;
  const cmp = rankCompare(metric);
  return [...evaluated.rows].sort((a, b) => cmp(metricValue(a.r, metric), metricValue(b.r, metric)));
}

/**
 * "All offers": every offer of the setup, grouped under its product or ranked
 * by any number, with a column per target that is on. A row opens the offer
 * in the editor above.
 */
export function OffersTable({
  evaluated,
  grouping,
  onGrouping,
  costView,
  onCostView,
  metric,
  onMetric,
  hrefOf,
  onOpen,
  fileName,
}: {
  evaluated: Evaluated;
  grouping: Grouping;
  /** The order sits in the table's own header (R-077); it also orders the riyal bars below. */
  onGrouping: (g: Grouping) => void;
  costView: CostView;
  onCostView: (v: CostView) => void;
  metric: MetricKey;
  onMetric: (m: MetricKey) => void;
  hrefOf: (productId: string, offerId?: string) => string;
  onOpen: (productId: string, offerId?: string) => void;
  fileName: string;
}) {
  const { roasTarget, enabledTargets } = evaluated;
  const offers = useMemo(() => orderedOffers(evaluated, grouping, metric), [evaluated, grouping, metric]);
  const idsOf = (r: Row): [string, string | undefined] =>
    r.kind === "product" ? [r.product.id, r.product.offers[0]?.id] : [r.row.product.id, r.row.offer.id];

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let last: string | null = null;
    for (const row of offers) {
      if (grouping === "grouped" && row.product.id !== last) {
        out.push({ kind: "product", key: `p-${row.product.id}`, product: row.product });
        last = row.product.id;
      }
      out.push({ kind: "offer", key: row.offer.id, row });
    }
    return out;
  }, [offers, grouping]);

  const pct = costView === "pct";
  const targetA = roasTarget ? targetText(roasTarget.metric, roasTarget.a) : "";
  const targetB = roasTarget ? targetText(roasTarget.metric, roasTarget.b) : "";
  const numbers: NumCol[] = [
    { key: "units", label: "Units", kind: "money0", value: (o) => o.r.units, title: "Units in the order" },
    { key: "list", label: "List price", kind: "money2", value: (o) => o.r.listPrice, title: "List price of the units in the order" },
    { key: "pays", label: "Customer pays", kind: "money2", value: (o) => o.r.paidGross, explain: "pricing.labCustomerPays" },
    { key: "discount", label: "Discount", kind: "pct1", value: (o) => o.r.discount, title: "Effective discount off list", red: false },
    { key: "cogs", label: "COGS", kind: pct ? "pct2" : "money2", value: (o) => (pct ? o.r.cogsPct : o.r.cogs), title: "Product cost per delivered order", red: false },
    { key: "marketing", label: "Marketing", kind: pct ? "pct2" : "money2", value: (o) => (pct ? o.r.marketingPct : o.r.marketing), explain: "pricing.labMarketing", red: false },
    { key: "cmlPct", label: "CML %", kind: "pct2", value: (o) => o.r.margin, title: "CML ÷ net revenue" },
    { key: "cml", label: "CML", kind: "money2", value: (o) => o.r.profit, explain: "pricing.labCml" },
    { key: "cmlUnit", label: "CML / unit", kind: "money2", value: (o) => o.r.profitPerUnit, title: "CML ÷ units in the order" },
    { key: "cpa", label: "CPA $", kind: "usd2", value: (o) => o.r.cpaUsd, title: "Ad spend per placed order" },
    { key: "platformRoas", label: "Platform ROAS", kind: "roas", value: (o) => o.r.platformRoas, explain: "pricing.labRoas" },
    { key: "acctRoas", label: "Acct. ROAS", kind: "roas", value: (o) => o.r.accountantRoas, explain: "pricing.labRoas" },
    ...(roasTarget
      ? ([
          { key: "roasA", label: "ROAS for A", kind: "roas", value: (o) => o.roasA, explain: "pricing.labRoasTargets" },
          { key: "roasB", label: "ROAS for B", kind: "roas", value: (o) => o.roasB, explain: "pricing.labRoasTargets" },
          { key: "cpaA", label: "Max CPA for A $", kind: "usd2", value: (o) => o.cpaA, title: `Highest CPA that still meets ${targetA}` },
          { key: "cpaB", label: "Max CPA for B $", kind: "usd2", value: (o) => o.cpaB, title: `Highest CPA that still meets ${targetB}` },
        ] satisfies NumCol[])
      : []),
    { key: "netRevenue", label: "Net revenue", kind: "money2", value: (o) => o.r.netRevenue, explain: "pricing.labNetRevenue" },
    { key: "vat", label: "VAT", kind: "money2", value: (o) => o.r.vat, title: "VAT in what the customer pays", red: false },
    { key: "discountValue", label: "Discount SAR", kind: "money2", value: (o) => o.r.discountValue, title: "List − paid", red: false },
    { key: "deliveryRate", label: "Delivery rate", kind: "pct1", value: (o) => o.r.deliveryRate, title: "Share of placed orders delivered", red: false },
    { key: "contribution", label: "Left before ads", kind: "money2", value: (o) => o.r.contribution, title: "Net revenue − COGS" },
    { key: "adCostPct", label: "Ad cost %", kind: "pct2", value: (o) => o.r.adCostPct, title: "Marketing ÷ net revenue", red: false },
  ];
  // One target is its own column; the overall status is only news with two or more.
  const statuses: Array<{ key: string; label: string; of: (o: OfferRow) => Status | null; title?: string }> = [
    ...enabledTargets.map((t) => ({
      key: `target:${t.id}`,
      label: `${METRICS[t.metric].short} target`,
      of: (o: OfferRow) => statusAgainst(o.r, t),
      title: `A ${formatMetric(t.metric, t.a)}, B ${formatMetric(t.metric, t.b)}`,
    })),
    ...(enabledTargets.length > 1 ? [{ key: "status", label: "All targets", of: (o: OfferRow) => o.overall, title: "The worst of its targets" }] : []),
  ];

  const openCell = (r: Row, content: React.ReactNode, title: string, className?: string) => (
    // A real link (keyboard, new tab, R-008); a plain click opens it on this page through the row.
    <Link
      href={hrefOf(...idsOf(r))}
      onClick={(e) => {
        if (isPlainClick(e)) e.preventDefault();
        else e.stopPropagation();
      }}
      className={cn("block truncate hover:text-brand", className)}
      dir="auto"
      title={title}
    >
      {content}
    </Link>
  );
  const offerCell = (r: Row) => {
    if (r.kind === "product") {
      return (
        <span className="inline-flex max-w-full items-center gap-2">
          <span className="size-2 shrink-0 rounded-full" style={{ background: productColor(r.product.colorSlot) }} aria-hidden />
          {openCell(r, r.product.name, r.product.name, "font-medium text-ink")}
          <span className="hidden truncate text-ink-2 tabular-nums sm:inline">
            cost {money0(r.product.unitCost)} · price {money0(r.product.price)} SAR
          </span>
        </span>
      );
    }
    const { offer, product } = r.row;
    const text = mechanicText(offer.mechanic);
    const ranked = grouping === "ranked";
    return (
      <span className={cn("flex max-w-full items-start gap-2", !ranked && "pl-4")}>
        {ranked && <span className="mt-1 size-2 shrink-0 rounded-full" style={{ background: productColor(product.colorSlot) }} aria-hidden />}
        <span className="min-w-0">
          {openCell(r, offer.name, offer.name, "text-ink")}
          {ranked ? (
            <span className="block truncate text-[11px] text-ink-2" dir="auto">{product.name}</span>
          ) : (
            text !== offer.name && <span className="block truncate text-[11px] text-ink-2">{text}</span>
          )}
        </span>
      </span>
    );
  };

  const columns: DataColumn<Row>[] = [
    { key: "offer", label: "Offer", pinned: true, render: offerCell },
    ...numbers.map(
      (c): DataColumn<Row> => ({
        key: c.key,
        label: c.label,
        align: "right",
        explain: c.explain,
        render: (r) => (r.kind === "offer" ? <Num value={c.value(r.row)} kind={c.kind} title={c.title} red={c.red} /> : ""),
      }),
    ),
    ...statuses.map(
      (s): DataColumn<Row> => ({
        key: s.key,
        label: s.label,
        align: "right",
        render: (r) => {
          const v = r.kind === "offer" ? s.of(r.row) : null;
          return v ? <StatusBadge status={v} compact title={s.title} /> : "";
        },
      }),
    ),
  ];
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_OVERVIEW, hideable, defaults: hideable, defaultHidden: DEFAULT_HIDDEN });

  // The file holds the offers only (a product heading is not a row of data), with the columns on show in their order.
  const order = cols.tableProps.order?.length ? cols.tableProps.order : hideable;
  const hidden = cols.tableProps.hidden ?? [];
  const fileCols: CsvColumn<OfferRow>[] = [
    { key: "product", label: "Product", value: (o) => o.product.name },
    { key: "offer", label: "Offer", value: (o) => o.offer.name },
    { key: "type", label: "Offer type", value: (o) => mechanicText(o.offer.mechanic) },
    ...order
      .filter((k) => !hidden.includes(k))
      .flatMap((k): CsvColumn<OfferRow>[] => {
        const c = numbers.find((x) => x.key === k);
        if (c) return [{ key: k, label: csvLabel(c), value: (o) => csvNumber(c.kind, c.value(o)) }];
        const s = statuses.find((x) => x.key === k);
        return s ? [{ key: k, label: s.label, value: (o) => { const v = s.of(o); return v ? STATUS_META[v].label : null; } }] : [];
      }),
  ];

  return (
    <DataTable<Row>
      heading={
        <ListHeading
          title={
            <span className="inline-flex items-center gap-2">
              All offers
              <InfoTip label="Column definitions">
                <ul className="space-y-1">
                  <li>Money is SAR per delivered order; percentages are of net revenue.</li>
                  <li><b>CML</b>: Clean Money Left, net revenue − COGS − marketing.</li>
                  <li><b>Platform ROAS</b>: what the ad platform shows.</li>
                  <li><b>Acct. ROAS</b>: net revenue ex VAT from delivered orders ÷ ad spend.</li>
                  {roasTarget && <li><b>ROAS for A / B</b>: platform ROAS needed for {targetA} / {targetB}.</li>}
                </ul>
              </InfoTip>
            </span>
          }
          count={offers.length}
        >
          <SegmentedControl<Grouping>
            ariaLabel="Table order"
            value={grouping}
            onChange={onGrouping}
            options={[
              { value: "grouped", label: "By product" },
              { value: "ranked", label: "Ranked" },
            ]}
          />
          {grouping === "ranked" && <MetricSelect value={metric} onChange={onMetric} ariaLabel="Rank by" />}
          <SegmentedControl<CostView>
            ariaLabel="Cost columns"
            value={costView}
            onChange={onCostView}
            options={[
              { value: "pct", label: "Costs as %" },
              { value: "sar", label: "Costs in SAR" },
            ]}
          />
          <DownloadCsvButton csvContent={rowsToCsv(offers, fileCols)} filename={`${fileName}.csv`} />
        </ListHeading>
      }
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      onRowClick={(r) => onOpen(...idsOf(r))}
      rowClassName={(r) => (r.kind === "product" ? "bg-surface-2/40" : "")}
      minWidthClass="min-w-[1100px]"
      {...cols.tableProps}
    />
  );
}
