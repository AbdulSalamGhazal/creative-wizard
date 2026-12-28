"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { setAdShareMode } from "@/app/actions/price-results";
import { Chip } from "@/components/ui/chip";
import { Explain } from "@/components/explain/explain";
import Link from "@/components/nav/link";
import { DataTable, type DataColumn } from "@/components/ui/data-table";
import { RowToggle } from "@/components/ui/row-split-toggle";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useTableColumns } from "@/components/ui/use-table-columns";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { AdShareMode } from "@/lib/enums";
import { TABLE_KEYS } from "@/lib/table-columns";
import type { OtherResult, ProductResult, ResultsModel } from "@/price-structure/actual/results";
import { int0, money0, pct1 } from "@/price-structure/format";
import { PART_COLOR, PART_LABEL, productColor } from "../palette";
import { SectionCard, TableTitle } from "../section-card";
import { useViewPref } from "../view-prefs";
import { GapCount, GapMoney, GapPts } from "./gap";
import { Swatch } from "./swatch";

type Row =
  | { kind: "product"; key: string; p: ProductResult }
  | { kind: "bucket"; key: string; b: ProductResult["buckets"][number] }
  | { kind: "other"; key: string; o: OtherResult };

const num = (v: string, muted = false) => <span className={muted ? "tabular-nums text-ink-2" : "tabular-nums"}>{v}</span>;

/** A figure with its distance from the plan under it. */
function WithGap({ value, gap }: { value: React.ReactNode; gap: React.ReactNode }) {
  return (
    <span className="block leading-tight">
      {value}
      {gap && <span className="block text-[11px]">{gap}</span>}
    </span>
  );
}

const dot = (p: ProductResult) => (p.colorSlot === null ? "var(--ink-3)" : productColor(p.colorSlot));

/**
 * Every product, biggest revenue first: what it sold, what it kept, and how
 * far that is from its plan. A row opens to HOW it sold (full price, each
 * discount, 2+ units) beside the plan's shares; or the same products as bars
 * of where their revenue went.
 */
export function ProductResults({ model, canEdit }: { model: ResultsModel; canEdit: boolean }) {
  const [view, setView] = useViewPref<"table" | "bars">("results.products", "table", ["table", "bars"]);
  const known = model.withheld === null;
  const about = {
    // The CML column repeats on every row and a column label is a string: the one door is the heading.
    title: <Explain k="pricing.productCml">By product</Explain>,
    subtitle: canEdit ? undefined : model.adShareMode === "revenue" ? "Ads shared by revenue" : "Ads from Advertising",
    info: "Open a product to see how it really sold. The small number is the distance from the plan. An order with two products counts once in each. By revenue: every product carries ad spend in proportion to its net revenue. From Advertising: each product carries what was spent on its own ads (Store → Products → Ad costs).",
  };
  const worst = model.needsAdjusting;
  const tools = (
    <>
      {worst && (
        <Chip tone="warn" className="max-w-full" title={`${worst.name} left ${money0(-worst.gap)} SAR less than its plan, over the days with ads`}>
          <span className="shrink-0">Needs adjusting most:</span>
          <bdi className="min-w-0 truncate">{worst.name}</bdi>
          <span className="shrink-0 tabular-nums">· −{money0(-worst.gap)} SAR</span>
        </Chip>
      )}
      {canEdit && <AdShareSwitch mode={model.adShareMode} />}
      {known && (
        <SegmentedControl<"table" | "bars">
          ariaLabel="Show products as"
          value={view}
          onChange={setView}
          options={[
            { value: "table", label: "Table" },
            { value: "bars", label: "Bars" },
          ]}
        />
      )}
    </>
  );
  if (view === "bars" && known) {
    return (
      <SectionCard {...about} actions={tools}>
        <Bars products={model.products} />
      </SectionCard>
    );
  }
  return <ProductTable model={model} known={known} heading={<TableTitle {...about}>{tools}</TableTitle>} />;
}

/** How ad spend is shared between products: the brand's one choice, for everyone. */
function AdShareSwitch({ mode }: { mode: AdShareMode }) {
  const [saving, start] = useTransition();
  const [chosen, setChosen] = useState<AdShareMode | null>(null);
  const shown = saving ? (chosen ?? mode) : mode;
  return (
    <SegmentedControl<AdShareMode>
      ariaLabel="Share ad spend between products"
      value={shown}
      onChange={(next) => {
        setChosen(next);
        start(async () => {
          const res = await safeAction(() => setAdShareMode({ mode: next }));
          if (!res.ok) toastActionFailure(res, "Couldn't change how ads are shared");
        });
      }}
      className={saving ? "opacity-70" : undefined}
      options={[
        { value: "revenue", label: "Ads by revenue", title: "Each product carries ad spend in proportion to its net revenue" },
        { value: "ads", label: "From Advertising", title: "Each product carries what was spent on its own ads" },
      ]}
    />
  );
}

function ProductTable({ model, known, heading }: { model: ResultsModel; known: boolean; heading: ReactNode }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo<Row[]>(
    () => [
      ...model.products.map((p): Row => ({ kind: "product", key: p.key, p })),
      ...model.others.map((o): Row => ({ kind: "other", key: o.key, o })),
    ],
    [model],
  );

  const columns = useMemo<DataColumn<Row>[]>(() => {
    const f = model.figures;
    const share = (v: number | null) => num(known ? pct1(v) : "—", true);
    return [
      {
        key: "name",
        label: "Product",
        pinned: true,
        render: (r) => {
          if (r.kind === "bucket") return <span className="block max-w-[11rem] truncate pl-6 text-ink-2 sm:max-w-[20rem]">{r.b.label}</span>;
          if (r.kind === "other") {
            return (
              <span className="block max-w-[11rem] truncate pl-6 text-ink-2 sm:max-w-[20rem]" title={r.o.name}>
                {r.o.kind === "ads" ? (
                  <Link href="/store/products?view=ads" className="text-warn hover:underline" title="No product carries these ads. Choose one">
                    <bdi>{r.o.name}</bdi>
                  </Link>
                ) : (
                  <bdi>{r.o.name}</bdi>
                )}
              </span>
            );
          }
          const p = r.p;
          return (
            <span className="flex min-w-0 max-w-[11rem] items-center gap-1.5 sm:max-w-[20rem]" title={p.name}>
              {p.buckets.length > 0 ? (
                <RowToggle
                  open={open.has(p.key)}
                  noun="how it sold"
                  onToggle={() =>
                    setOpen((prev) => {
                      const next = new Set(prev);
                      if (!next.delete(p.key)) next.add(p.key);
                      return next;
                    })
                  }
                />
              ) : (
                <span className="size-4 shrink-0" aria-hidden />
              )}
              <span className="size-2 shrink-0 rounded-full" style={{ background: dot(p) }} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate text-left font-medium" dir="auto">
                  {p.name}
                </span>
                {p.sub && <span className="block truncate text-xs text-ink-2">{p.sub}</span>}
              </span>
            </span>
          );
        },
        total: () => "Total",
        csv: (r) => (r.kind === "product" ? r.p.name : r.kind === "other" ? r.o.name : r.b.label),
      },
      {
        key: "orders",
        label: "Orders",
        align: "right",
        render: (r) => {
          if (r.kind === "other") return null;
          if (r.kind === "bucket") {
            return (
              <WithGap
                value={num(`${int0(r.b.orders)} · ${pct1(r.b.share)}`, true)}
                gap={r.b.planShare === null ? null : <span className="tabular-nums text-ink-2">plan {pct1(r.b.planShare)}</span>}
              />
            );
          }
          return <WithGap value={num(int0(r.p.orders))} gap={r.p.planOrders === null ? null : <GapCount v={r.p.orders - r.p.planOrders} />} />;
        },
        total: () => <WithGap value={num(int0(f.orders.value))} gap={f.orders.plan === null ? null : <GapCount v={f.orders.value! - f.orders.plan} />} />,
        csv: (r) => (r.kind === "product" ? r.p.orders : null),
      },
      {
        key: "revenue",
        label: "Net revenue",
        align: "right",
        render: (r) => {
          if (r.kind === "bucket") return null;
          if (r.kind === "other") return r.o.revenue === null ? null : num(money0(r.o.revenue), true);
          return <WithGap value={num(money0(r.p.revenue))} gap={r.p.planRevenue === null ? null : <GapMoney v={r.p.revenue - r.p.planRevenue} />} />;
        },
        total: () => <WithGap value={num(money0(f.netRevenue.value))} gap={f.netRevenue.plan === null ? null : <GapMoney v={f.netRevenue.value! - f.netRevenue.plan} />} />,
        csv: (r) => (r.kind === "product" ? r.p.revenue : r.kind === "other" ? r.o.revenue : null),
      },
      {
        key: "cogs",
        label: PART_LABEL.cogs,
        align: "right",
        render: (r) => (r.kind === "product" ? share(r.p.margin.cogs) : null),
        total: () => share(f.cogsPct.value),
        csv: (r) => (r.kind === "product" && known ? r.p.margin.cogs : null),
      },
      {
        key: "ads",
        label: PART_LABEL.marketing,
        align: "right",
        render: (r) => (r.kind === "product" ? share(r.p.margin.ads) : null),
        total: () => share(f.adPct.value),
        csv: (r) => (r.kind === "product" && known ? r.p.margin.ads : null),
      },
      {
        key: "cmlPct",
        label: "CML %",
        align: "right",
        render: (r) => {
          if (r.kind !== "product") return null;
          const { cml } = r.p.margin;
          const plan = r.p.planMargin?.cml ?? null;
          return (
            <WithGap
              value={<span className="font-medium tabular-nums">{known ? pct1(cml) : "—"}</span>}
              gap={known && cml !== null && plan !== null ? <GapPts v={cml - plan} /> : null}
            />
          );
        },
        total: () => (
          <WithGap
            value={<span className="font-medium tabular-nums">{pct1(f.cmlPct.value)}</span>}
            gap={f.cmlPct.value !== null && f.cmlPct.plan !== null ? <GapPts v={f.cmlPct.value - f.cmlPct.plan} /> : null}
          />
        ),
        csv: (r) => (r.kind === "product" && known ? r.p.margin.cml : null),
      },
      {
        key: "cml",
        label: "CML",
        align: "right",
        render: (r) => (r.kind === "bucket" ? null : num(known ? money0(r.kind === "product" ? r.p.cml : r.o.cml) : "—", r.kind === "other")),
        total: () => num(money0(f.cml.value)),
        csv: (r) => (known && r.kind !== "bucket" ? (r.kind === "product" ? r.p.cml : r.o.cml) : null),
      },
    ];
  }, [model, known, open]);
  const hideable = columns.filter((c) => !c.pinned).map((c) => c.key);
  const cols = useTableColumns({ tableKey: TABLE_KEYS.PS_ACTUAL_PRODUCTS, hideable, defaults: hideable });

  return (
    <DataTable<Row>
      heading={heading}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.key}
      subRows={(r) =>
        r.kind === "product" && open.has(r.key) ? r.p.buckets.map((b): Row => ({ kind: "bucket", key: `${r.key}:${b.key}`, b })) : undefined
      }
      showTotals={rows.length > 1}
      minWidthClass="min-w-[640px]"
      csvFileName="results-by-product"
      empty={<span className="text-xs text-ink-2">No products sold in these dates.</span>}
      {...cols.tableProps}
    />
  );
}

/** Each product's revenue as one bar: what was left, then ads, then its cost; the mark is the plan's CML. */
function Bars({ products }: { products: readonly ProductResult[] }) {
  const rows = products.filter((p) => p.revenue > 0 && p.margin.cml !== null);
  if (rows.length === 0) return <p className="text-xs text-ink-2">No products sold in these dates.</p>;
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <Swatch color={PART_COLOR.cml} label={PART_LABEL.cml} />
        <Swatch color={PART_COLOR.marketing} label={PART_LABEL.marketing} />
        <Swatch color={PART_COLOR.cogs} label={PART_LABEL.cogs} />
        {rows.some((p) => p.planMargin?.cml) && (
          <span className="flex items-center gap-1.5">
            <span className="h-3 w-0.5 bg-ink" aria-hidden />
            Plan CML
          </span>
        )}
      </div>
      <ul className="space-y-2">
        {rows.map((p) => {
          const cml = p.margin.cml ?? 0;
          const ads = p.margin.ads ?? 0;
          const cogs = p.margin.cogs ?? 0;
          const plan = p.planMargin?.cml ?? null;
          // A loss: ads and COGS fill the bar between them.
          const scale = Math.max(1, cogs + ads);
          const w = (v: number) => `${(Math.max(0, v) / scale) * 100}%`;
          return (
            <li
              key={p.key}
              className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3.5rem] items-center gap-3 text-xs @2xl/main:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_4rem]"
              aria-label={`${p.name}: CML ${pct1(cml)}, ads ${pct1(ads)}, COGS ${pct1(cogs)}${plan === null ? "" : `, plan CML ${pct1(plan)}`}`}
            >
              <span className="block truncate text-left font-medium text-ink" dir="auto" title={p.name}>
                {p.name}
              </span>
              <span className="relative flex h-4 rounded-sm bg-surface-2" aria-hidden>
                <span className="h-full rounded-l-sm" style={{ width: w(cml), background: PART_COLOR.cml }} />
                <span className="h-full" style={{ width: w(ads), background: PART_COLOR.marketing }} title={`${PART_LABEL.marketing} ${pct1(ads)}`} />
                <span className="h-full rounded-r-sm" style={{ width: w(cogs), background: PART_COLOR.cogs }} title={`${PART_LABEL.cogs} ${pct1(cogs)}`} />
                {plan !== null && plan > 0 && plan < 1 && (
                  <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: w(plan) }} title={`Plan CML ${pct1(plan)}`} />
                )}
              </span>
              <span className={cml < 0 ? "text-right font-medium tabular-nums text-neg" : "text-right font-medium tabular-nums text-ink"}>{pct1(cml)}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
