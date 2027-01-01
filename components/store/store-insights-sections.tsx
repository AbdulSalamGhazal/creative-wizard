"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Cell, Pie, PieChart } from "recharts";
import { seriesColor } from "@/lib/palette";
import { Chip } from "@/components/ui/chip";
import { StoreCard, StoreHeading } from "@/components/store/store-card";
import { ExplainSign } from "@/components/explain/explain";
import { RowToggle } from "@/components/ui/row-split-toggle";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { useTableSort } from "@/components/ui/use-table-sort";
import { TotalLabel } from "@/components/ui/total-label";
import { TABLE_KEYS } from "@/lib/table-columns";
import { cn } from "@/lib/utils";
import { int, intCompact, num, pct1, sar0, sarBare } from "@/lib/format";
import {
  OTHER_VALUE,
  WEEKDAYS,
  aov,
  avgDeliveryDays,
  deliveryRate,
  foldSection,
  hourGrid,
  rate,
  share,
  stageTotals,
  type HourCell,
  type LensSums,
  type LensValue,
  type SectionLens,
  type SectionRow,
} from "@/lib/store-insights";
import { ORDER_STAGE_LABEL, orderStatusLabel, orderStatusTone, type OrderStage } from "@/store/order-status";
import { paymentMethodLabel } from "@/store/payment-methods";
import type {
  ProductPair,
  StoreInsightsKpis,
  StoreInsightsProduct,
  StoreInsightsProducts,
} from "@/db/queries/store-insights";

/**
 * Store → Insights, the decision sections (2026-11-27, user-chosen): Products ·
 * how customers pay, where orders end up, new and returning · cities, discounts,
 * shipping · when customers order, bought together. Presentational only — every figure is a sum the server scanned over
 * the SAME filtered orders as the KPI tiles, and every list folds its tail
 * into "Other" so its rows add up to the range. No verdict colours: a rate is
 * a figure, the reader judges it (ux-standards: show, don't label).
 */

// ── The ranked list: one row per value, a share bar, a few figures ─────────

interface ListColumn {
  label: string;
  render: (r: SectionRow) => ReactNode;
}

function RankedList({
  rows,
  total,
  labelOf,
  columns,
  empty,
  heading,
}: {
  rows: readonly SectionRow[];
  total: number;
  labelOf: (r: SectionRow) => ReactNode;
  columns: readonly ListColumn[];
  empty: string;
  /** The first column's header — needed when a section holds two lists. */
  heading?: string;
}) {
  if (total === 0) return <p className="py-2 text-sm text-ink-2">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.orders));
  // Every figure fits a third-width card and a phone; the bar needs more room.
  const grid = cn(
    "grid items-center gap-x-2 @md:gap-x-3",
    columns.length === 1
      ? "grid-cols-[minmax(0,1fr)_3.25rem_4.75rem] @md:grid-cols-[minmax(0,1fr)_7rem_4.75rem]"
      : "grid-cols-[minmax(0,1fr)_3.25rem_4.25rem_3.25rem] @md:grid-cols-[minmax(0,1fr)_7rem_4.75rem_4.25rem]",
  );
  return (
    <div role="table" className="text-xs">
      <div role="row" className={cn(grid, "pb-1.5 text-ink-2")}>
        <span role="columnheader">{heading}</span>
        <span role="columnheader" className="text-right">
          Orders
        </span>
        {columns.map((c) => (
          <span
            key={c.label}
            role="columnheader"
            className="text-right"
          >
            {c.label}
          </span>
        ))}
      </div>
      {rows.map((r) => {
        const muted = r.value === null || r.value === OTHER_VALUE;
        const label = labelOf(r);
        return (
          <div
            key={r.value ?? "__blank__"}
            role="row"
            className={cn(grid, "border-t border-line/60 py-1.5")}
          >
            <span
              role="cell"
              dir="auto"
              // `dir="auto"` shapes an Arabic value right; the column still
              // reads from the left like every other label in it.
              className={cn("min-w-0 text-left", muted ? "text-ink-2" : "text-ink")}
            >
              <span className="block truncate" title={typeof label === "string" ? label : undefined}>
                {label}
              </span>
              {/* Too narrow for the bar's own column: it runs under the name. */}
              <span className="mt-1 block h-1 rounded-full bg-surface-2 @md:hidden" dir="ltr" aria-hidden>
                <span
                  className="block h-full rounded-full bg-brand"
                  style={{ width: `${(r.orders / max) * 100}%` }}
                />
              </span>
            </span>
            <span role="cell" className="flex items-center justify-end gap-2">
              <span className="relative hidden h-1.5 w-10 shrink-0 rounded-full bg-surface-2 @md:block" aria-hidden>
                <span
                  className="absolute inset-y-0 left-0 rounded-full bg-brand"
                  style={{ width: `${(r.orders / max) * 100}%` }}
                />
              </span>
              <span className="tabular-nums" title={`${int(r.orders)} orders`}>
                {pct1(share(r.orders, total))}
              </span>
            </span>
            {columns.map((c) => (
              <span
                key={c.label}
                role="cell"
                className="text-right tabular-nums"
              >
                {c.render(r)}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** How an "Other" or blank row reads in every section. */
function rowLabel(r: SectionRow, word: (v: string) => string, blank = "Not reported"): string {
  if (r.value === OTHER_VALUE) return `Other (${int(r.foldedCount)})`;
  if (r.value === null) return blank;
  return word(r.value);
}

const lostRate = (r: Pick<LensValue, "lost" | "orders">) => pct1(rate(r.lost, r.orders));
const aovOf = (r: Pick<LensValue, "revenue" | "orders">) => sar0(aov(r.revenue, r.orders));

// ── Sections ───────────────────────────────────────────────────────────────

export function StoreInsightsSections({
  lenses,
  total,
  kpis,
  products,
  hours,
  pairs,
  from,
  to,
}: {
  lenses: Record<SectionLens, LensValue[]>;
  total: LensSums;
  kpis: StoreInsightsKpis;
  products: StoreInsightsProducts;
  hours: readonly HourCell[];
  pairs: readonly ProductPair[];
  from: string;
  to: string;
}) {
  const fold = useMemo(
    () => ({
      payment: foldSection(lenses.payment, total),
      status: foldSection(lenses.status, total),
      city: foldSection(lenses.city, total),
      coupon: foldSection(lenses.coupon, total, 6),
      offer: foldSection(lenses.offer, total, 4),
      shipping: foldSection(lenses.shipping, total, 5),
    }),
    [lenses, total],
  );
  const lostCol: ListColumn = { label: "Lost", render: lostRate };

  return (
    <div className="space-y-4">
      <ProductsSection products={products} />

      <div className="grid grid-cols-1 gap-4 @3xl/main:grid-cols-12">
        <StoreCard
          className="@3xl/main:col-span-6 @5xl/main:col-span-4"
          id="ins-payment"
          title="How customers pay"
          info="Each payment method's share of the orders, its average order and how many of its orders were cancelled, deleted or returned (Lost). Every order counts in the totals whatever its status."
        >
          <RankedList
            rows={fold.payment}
            total={total.orders}
            labelOf={(r) => rowLabel(r, paymentMethodLabel)}
            columns={[{ label: "AOV", render: aovOf }, lostCol]}
            empty="No orders in this range."
          />
        </StoreCard>

        <StatusSection
          values={lenses.status}
          rows={fold.status}
          total={total.orders}
          delivery={deliveryRate({ delivered: kpis.delivered, lost: kpis.cancelled + kpis.refunded, onTheWay: kpis.onTheWay })}
        />

        <CustomersSection kpis={kpis} />

        <StoreCard
          className="@3xl/main:col-span-6 @5xl/main:col-span-4"
          id="ins-city"
          title="Cities"
          info="Where the orders ship to, by the city Salla reports. Lost = cancelled, deleted or returned."
        >
          <RankedList
            rows={fold.city}
            total={total.orders}
            labelOf={(r) => rowLabel(r, (v) => v)}
            columns={[{ label: "AOV", render: aovOf }, lostCol]}
            empty="No orders in this range."
          />
        </StoreCard>

        <DiscountsSection kpis={kpis} products={products} coupons={fold.coupon} offers={fold.offer} total={total.orders} />

        <StoreCard
          className="@3xl/main:col-span-12 @5xl/main:col-span-4"
          id="ins-shipping"
          title="Shipping companies"
          info="Days to deliver = from the order day to the day Salla marked it delivered, averaged over the delivered orders only."
        >
          <RankedList
            rows={fold.shipping}
            total={total.orders}
            labelOf={(r) => rowLabel(r, (v) => v)}
            columns={[
              {
                label: "Days",
                render: (r) => {
                  const d = avgDeliveryDays(r);
                  return d === null ? "—" : num(Math.round(d * 10) / 10);
                },
              },
              lostCol,
            ]}
            empty="No orders in this range."
          />
        </StoreCard>

        <HoursSection hours={hours} orders={kpis.orders} from={from} to={to} />
        <PairsSection pairs={pairs} />
      </div>
    </div>
  );
}

// ── Where orders end up ────────────────────────────────────────────────────

const STAGE_COLOR: Record<OrderStage, string> = {
  delivered: "var(--pos)",
  on_the_way: "var(--ahead)",
  in_progress: seriesColor(0),
  cancelled: "var(--neg)",
  refunded: "var(--warn)",
  awaiting: "var(--ink-3)",
  none: "var(--line-2)",
};
const DONUT = 132;

/**
 * Where orders end up: one ring of the Orders page's stages, the delivery rate
 * in its middle, and each Salla status behind the disclosure.
 */
function StatusSection({
  values,
  rows,
  total,
  delivery,
}: {
  values: readonly LensValue[];
  rows: readonly SectionRow[];
  total: number;
  /** Delivered ÷ (delivered + lost + on the way), as its tile states it. */
  delivery: number | null;
}) {
  const stages = useMemo(() => stageTotals(values), [values]);
  return (
    <StoreCard
      className="@3xl/main:col-span-6 @5xl/main:col-span-4"
      id="ins-status"
      title="Where orders end up"
      info="Each order's current Salla status, by stage: its share of the orders and their revenue in SAR. The rate in the middle is delivered ÷ (delivered + cancelled + returned + on the way), so it leaves out orders not shipped yet. Cancelled and returned orders still count in every total."
    >
      {total === 0 ? (
        <p className="py-2 text-sm text-ink-2">No orders in this range.</p>
      ) : (
        <>
          <div className="flex flex-col items-center gap-x-4 gap-y-4 @2xs:flex-row">
            <div className="relative shrink-0" style={{ width: DONUT, height: DONUT }} aria-hidden>
              <PieChart width={DONUT} height={DONUT}>
                <Pie
                  data={stages}
                  dataKey="orders"
                  nameKey="stage"
                  innerRadius={48}
                  outerRadius={DONUT / 2}
                  startAngle={90}
                  endAngle={-270}
                  paddingAngle={stages.length > 1 ? 2 : 0}
                  stroke="none"
                  isAnimationActive={false}
                  rootTabIndex={-1}
                >
                  {stages.map((s) => (
                    <Cell key={s.stage} fill={STAGE_COLOR[s.stage]} />
                  ))}
                </Pie>
              </PieChart>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-xl leading-none tabular-nums text-ink">{pct1(delivery, 0)}</span>
                <span className="mt-1 text-[11px] text-ink-2">delivery rate</span>
              </div>
            </div>
            <dl className="w-full min-w-0 flex-1 space-y-1.5 text-xs">
              {stages.map((s) => (
                <div key={s.stage} className="flex items-baseline gap-2" title={`${int(s.orders)} orders · ${sar0(s.revenue)}`}>
                  <dt className="flex min-w-0 flex-1 items-baseline gap-1.5 text-ink">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: STAGE_COLOR[s.stage] }} aria-hidden />
                    <span className="min-w-0">{ORDER_STAGE_LABEL[s.stage]}</span>
                  </dt>
                  <dd className="shrink-0 font-bold tabular-nums text-ink">{pct1(share(s.orders, total))}</dd>
                  <dd className="w-10 shrink-0 text-right tabular-nums text-ink-2">
                    {intCompact(s.revenue)}
                    <span className="sr-only"> SAR</span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <details className="group/statuses mt-4">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-semibold text-module-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-3 transition-transform group-open/statuses:rotate-90" aria-hidden />
              Every Salla status
            </summary>
            <div className="mt-3">
              <RankedList
                rows={rows}
                total={total}
                labelOf={(r) =>
                  r.value === null || r.value === OTHER_VALUE ? (
                    rowLabel(r, (v) => v)
                  ) : (
                    <Chip tone={orderStatusTone(r.value)}>{orderStatusLabel(r.value)}</Chip>
                  )
                }
                columns={[{ label: "Revenue", render: (r) => sar0(r.revenue) }]}
                empty="No orders in this range."
              />
            </div>
          </details>
        </>
      )}
    </StoreCard>
  );
}

// ── New vs returning ───────────────────────────────────────────────────────

function CustomersSection({ kpis }: { kpis: StoreInsightsKpis }) {
  const known = kpis.newOrders + kpis.returningOrders;
  const parts = [
    { key: "new", label: "New", orders: kpis.newOrders, revenue: kpis.newRevenue, fill: "bg-brand" },
    {
      key: "returning",
      label: "Returning",
      orders: kpis.returningOrders,
      revenue: kpis.returningRevenue,
      fill: "bg-ahead",
    },
  ];
  return (
    <StoreCard
      className="@3xl/main:col-span-12 @5xl/main:col-span-4"
      id="ins-customers"
      title="New and returning customers"
      info={
        <>
          A customer is their phone number, or their Salla customer ID when there is no phone; it
          is never shown. An order is returning when that customer had ordered with this brand
          before{kpis.historyFrom ? `, as far back as the orders go (${kpis.historyFrom})` : ""}.
        </>
      }
    >
      {known === 0 ? (
        <p className="py-2 text-sm text-ink-2">
          {kpis.orders === 0
            ? "No orders in this range."
            : "No order in this range carries a phone or a Salla customer ID."}
        </p>
      ) : (
        <div className="space-y-3">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            {parts.map((p) => (
              <span key={p.key} className={p.fill} style={{ width: `${(p.orders / known) * 100}%` }} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {parts.map((p) => (
              <div key={p.key} className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-ink-2">
                  <span className={cn("h-2 w-2 rounded-full", p.fill)} aria-hidden />
                  {p.label}
                </div>
                <div className="text-lg font-medium tabular-nums text-ink">
                  {pct1(share(p.orders, known))}
                </div>
                <div className="text-xs tabular-nums text-ink-2">
                  {int(p.orders)} orders · AOV {sar0(aov(p.revenue, p.orders))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs tabular-nums text-ink-2">
            {int(kpis.customers)} customers · {int(kpis.repeatCustomers)} ordered more than once in
            this range
            {kpis.unknownCustomerOrders > 0 &&
              ` · ${int(kpis.unknownCustomerOrders)} orders with no customer`}
          </p>
        </div>
      )}
    </StoreCard>
  );
}

// ── Discounts and offers ───────────────────────────────────────────────────

function DiscountsSection({
  kpis,
  products,
  coupons,
  offers,
  total,
}: {
  kpis: StoreInsightsKpis;
  products: StoreInsightsProducts;
  coupons: readonly SectionRow[];
  offers: readonly SectionRow[];
  total: number;
}) {
  const stats = [
    {
      key: "coupon",
      label: "Coupons",
      value: sar0(kpis.couponDiscount),
      sub: `${pct1(share(kpis.couponOrders, kpis.orders))} of orders`,
    },
    {
      key: "offer",
      label: "Offers",
      value: sar0(kpis.offerDiscount),
      sub: `${int(kpis.offerOrders)} orders`,
    },
    {
      key: "sale",
      label: "Sale prices",
      value: sar0(products.total.markdown),
      sub: "markdown on units sold",
    },
  ];
  const usedCoupons = coupons.filter((r) => r.value !== null);
  const usedOffers = offers.filter((r) => r.value !== null);
  return (
    <StoreCard
      className="@3xl/main:col-span-6 @5xl/main:col-span-4"
      id="ins-discounts"
      title="Discounts and offers"
      explain="store.discounts"
      info="What promotions gave away, before VAT: coupon codes, Salla special offers (buy two, get one) and sale prices (the regular price minus what the item sold for). Offers before 2026-11-23 arrived as coupons."
    >
      {total === 0 ? (
        <p className="py-2 text-sm text-ink-2">No orders in this range.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            {stats.map((s) => (
              <div key={s.key} className="min-w-0 space-y-0.5">
                <div className="text-xs text-ink-2">{s.label}</div>
                <div className="truncate text-base font-medium tabular-nums text-ink">{s.value}</div>
                <div className="text-xs tabular-nums text-ink-2">{s.sub}</div>
              </div>
            ))}
          </div>
          {usedCoupons.length > 0 && (
            <RankedList
              heading="Coupon"
              rows={usedCoupons}
              total={total}
              labelOf={(r) => rowLabel(r, (v) => v)}
              columns={[
                {
                  label: "Avg off",
                    render: (r) => sar0(r.orders > 0 ? r.couponDiscount / r.orders : null),
                },
                { label: "AOV", render: aovOf },
              ]}
              empty=""
            />
          )}
          {usedOffers.length > 0 && (
            <RankedList
              heading="Offer"
              rows={usedOffers}
              total={total}
              labelOf={(r) => rowLabel(r, (v) => v)}
              columns={[{ label: "AOV", render: aovOf }]}
              empty=""
            />
          )}
        </div>
      )}
    </StoreCard>
  );
}

// ── Bought together ────────────────────────────────────────────────────────

const PAIR_GRID = "grid grid-cols-[minmax(0,1fr)_3.5rem_4.5rem] items-center gap-x-3";

function PairsSection({ pairs }: { pairs: readonly ProductPair[] }) {
  return (
    <StoreCard
      className="@3xl/main:col-span-12 @5xl/main:col-span-4"
      id="ins-pairs"
      title="Bought together"
      info="The ten product pairs most often in one order. Share = of the orders with the less-ordered product (shown first), how many also hold the other. Two colours of one product are one product."
    >
      {pairs.length === 0 ? (
        <p className="py-2 text-sm text-ink-2">No order in this range holds two products.</p>
      ) : (
        <div role="table" aria-labelledby="ins-pairs-title" className="text-xs">
          <div role="row" className={cn(PAIR_GRID, "pb-1.5 text-ink-2")}>
            <span role="columnheader">
              <span className="sr-only">Products</span>
            </span>
            <span role="columnheader" className="text-right">
              Orders
            </span>
            <span role="columnheader" className="text-right">
              Share
              <ExplainSign k="store.boughtTogether" className="ml-1 align-middle" />
            </span>
          </div>
          {pairs.map((p) => (
            <div
              key={`${p.key}|${p.withKey}`}
              role="row"
              className={cn(PAIR_GRID, "border-t border-line/60 py-1.5")}
            >
              <span role="cell" className="min-w-0 text-ink">
                <span dir="auto" className="block truncate text-left" title={p.name}>
                  {p.name}
                </span>
                <span className="flex min-w-0 gap-1 text-ink-2">
                  <span aria-hidden>+</span>
                  <span dir="auto" className="min-w-0 truncate text-left" title={p.withName}>
                    {p.withName}
                  </span>
                </span>
              </span>
              <span role="cell" className="text-right tabular-nums">
                {int(p.together)}
              </span>
              <span
                role="cell"
                className="text-right tabular-nums"
                title={`${int(p.together)} of the ${int(p.orders)} orders with ${p.name}`}
              >
                {pct1(rate(p.together, p.orders))}
              </span>
            </div>
          ))}
        </div>
      )}
    </StoreCard>
  );
}

// ── When customers order ───────────────────────────────────────────────────

const hourText = (h: number) => `${String(h).padStart(2, "0")}:00`;
const perDayText = (n: number) => num(Math.round(n * 10) / 10);

/** Weekday × hour, Riyadh time. The darker the cell, the more orders that hour brings. */
function HoursSection({
  hours,
  orders,
  from,
  to,
}: {
  hours: readonly HourCell[];
  /** Every order in the range, timed or not. */
  orders: number;
  from: string;
  to: string;
}) {
  const grid = useMemo(() => hourGrid(hours, from, to), [hours, from, to]);
  const [at, setAt] = useState<{ dow: number; hour: number } | null>(null);
  const read = at ?? grid.peak;
  const cell = read ? grid.cells[read.dow]![read.hour]! : null;
  const untimed = orders - grid.total;
  return (
    <StoreCard
      className="@3xl/main:col-span-12 @5xl/main:col-span-8"
      id="ins-hours"
      title="When customers order"
      info="Orders by weekday and hour, Riyadh time. The shade is the average for that weekday, so a range with five Sundays doesn't make Sunday look busy. Salla orders only: uploaded orders have no time."
      note={
        read &&
        cell && (
          <span>
            {at === null && "Busiest: "}
            <span className="text-ink">
              {WEEKDAYS[read.dow]} {hourText(read.hour)}
            </span>{" "}
            · {perDayText(cell.perDay)} a {WEEKDAYS[read.dow]}
          </span>
        )
      }
    >
      {grid.total === 0 ? (
        <p className="py-2 text-sm text-ink-2">
          {orders === 0
            ? "No orders in this range."
            : "These orders were uploaded, so they carry a date but no time."}
        </p>
      ) : (
        <>
          <table
            className="w-full table-fixed border-separate border-spacing-px text-[10px] text-ink-2"
            aria-labelledby="ins-hours-title"
            onPointerLeave={() => setAt(null)}
          >
            <thead>
              <tr>
                <th className="w-8" scope="col">
                  <span className="sr-only">Weekday</span>
                </th>
                {Array.from({ length: 24 }, (_, h) => (
                  <th key={h} scope="col" className="pb-1 text-left font-normal tabular-nums">
                    <span className={h % 6 === 0 ? undefined : "sr-only"}>{h}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.cells.map((row, dow) => (
                <tr key={dow}>
                  <th scope="row" className="pr-1 text-left font-normal">
                    {WEEKDAYS[dow]}
                  </th>
                  {row.map((c, hour) => (
                    <td
                      key={hour}
                      className={cn(
                        "h-5 rounded-sm bg-surface-2 p-0",
                        read?.dow === dow && read.hour === hour && "ring-1 ring-ink-2",
                      )}
                      style={
                        c.orders > 0
                          ? {
                              background: `color-mix(in srgb, var(--brand) ${Math.round(12 + (c.perDay / grid.max) * 88)}%, var(--surface-2))`,
                            }
                          : undefined
                      }
                      title={`${WEEKDAYS[dow]} ${hourText(hour)} · ${int(c.orders)} orders`}
                      onPointerEnter={() => setAt({ dow, hour })}
                      onClick={() => setAt({ dow, hour })}
                    >
                      <span className="sr-only">{int(c.orders)}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {untimed > 0 && (
            <p className="pt-2 text-xs tabular-nums text-ink-2">
              {int(untimed)} uploaded orders have no time
            </p>
          )}
        </>
      )}
    </StoreCard>
  );
}

// ── Products ───────────────────────────────────────────────────────────────

const PRODUCT_DEFAULT_HIDDEN = ["salesShare", "lostUnits", "markdown"] as const;

function ProductsSection({ products }: { products: StoreInsightsProducts }) {
  const { rows, total, ordersWithoutProducts } = products;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const sorting = useTableSort("units", "desc");

  const columns = useMemo((): DataColumn<StoreInsightsProduct>[] => {
    // A product opens to its SKUs when it has more than one; a SKU that no
    // product holds says so by carrying its code.
    const nameOf = (r: StoreInsightsProduct) => r.name ?? r.sku ?? r.key.replace(/^sku:/, "");
    return [
      {
        key: "product",
        label: "Product",
        pinned: true,
        sortable: true,
        sortValue: nameOf,
        defaultSortDir: "asc",
        total: () => <TotalLabel />,
        csv: nameOf,
        render: (r) => (
          <span className="flex max-w-[11rem] items-center gap-1 sm:max-w-[20rem]">
            {r.skus.length > 1 ? (
              <RowToggle
                open={open.has(r.key)}
                noun="SKUs"
                onToggle={() =>
                  setOpen((prev) => {
                    const next = new Set(prev);
                    if (next.has(r.key)) next.delete(r.key);
                    else next.add(r.key);
                    return next;
                  })
                }
              />
            ) : (
              r.sku === null && <span className="size-4 shrink-0" aria-hidden />
            )}
            <span className="min-w-0">
              <span dir="auto" className="block truncate text-left text-ink" title={nameOf(r)}>
                {nameOf(r)}
              </span>
              {r.sku && r.name && (
                <span className="block truncate text-[11px] text-ink-2" title={r.sku}>
                  {r.sku}
                </span>
              )}
            </span>
          </span>
        ),
      },
      {
        key: "units",
        label: "Units",
        align: "right",
        sortable: true,
        sortValue: (r) => r.units,
        render: (r) => <span className="tabular-nums">{int(r.units)}</span>,
        total: () => <span className="tabular-nums">{int(total.units)}</span>,
      },
      {
        key: "orders",
        label: "Orders",
        align: "right",
        sortable: true,
        sortValue: (r) => r.orders,
        render: (r) => <span className="tabular-nums">{int(r.orders)}</span>,
      },
      {
        key: "sales",
        label: "Sales (SAR)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.sales,
        render: (r) => <span className="tabular-nums">{sarBare(r.sales)}</span>,
        total: () => <span className="tabular-nums">{sarBare(total.sales)}</span>,
      },
      {
        key: "salesShare",
        label: "% of sales",
        align: "right",
        sortable: true,
        sortValue: (r) => share(r.sales, total.sales),
        render: (r) => <span className="tabular-nums">{pct1(share(r.sales, total.sales))}</span>,
      },
      {
        key: "lostUnits",
        label: "Lost units",
        align: "right",
        sortable: true,
        sortValue: (r) => r.lostUnits,
        render: (r) => <span className="tabular-nums">{int(r.lostUnits)}</span>,
      },
      {
        key: "markdown",
        label: "Sale markdown (SAR)",
        align: "right",
        sortable: true,
        sortValue: (r) => r.markdown,
        render: (r) => <span className="tabular-nums">{sarBare(r.markdown)}</span>,
        total: () => <span className="tabular-nums">{sarBare(total.markdown)}</span>,
      },
    ];
  }, [total, open]);

  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({
    tableKey: TABLE_KEYS.STORE_INSIGHTS_PRODUCTS,
    hideable,
    defaults: hideable,
    defaultHidden: PRODUCT_DEFAULT_HIDDEN,
  });

  return (
      <DataTable
        heading={
          <StoreHeading
            title="Products"
            info="Your products as named in Store → Products; a product opens to its SKUs. Sales are what customers paid for each product, incl. VAT. The top 20 products by units; the totals cover every product."
            note={
              ordersWithoutProducts > 0 &&
              `${int(ordersWithoutProducts)} uploaded orders carry no products`
            }
          />
        }
        columns={columns}
        {...cols.tableProps}
        rows={rows}
        rowKey={(r) => r.key}
        subRows={(r) => (open.has(r.key) ? r.skus : undefined)}
        {...sorting}
        showTotals={rows.length > 0}
        minWidthClass="min-w-[560px]"
        empty={
          <p className="p-6 text-sm text-ink-2">
            No products in this range. Products come with orders from the Salla feed.
          </p>
        }
      />
  );
}
