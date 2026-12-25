"use client";

import { onFill } from "@/lib/palette";
import { useSearchParams } from "next/navigation";
import { Plus, X } from "lucide-react";
import Link from "@/components/nav/link";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { cn } from "@/lib/utils";
import { blend } from "@/price-structure/engine/blend";
import type { PlanResult } from "@/price-structure/engine/plan";
import { normaliseShares, planMix, setOrders, setShare, splitEvenly, splitOffersEvenly, type MixRow } from "@/price-structure/engine/shares";
import type { Plan, Product, Settings } from "@/price-structure/engine/types";
import { money0, num2, pct1, roas2 } from "@/price-structure/format";
import { NumberField } from "../fields";
import { productColor } from "../palette";
import { SectionCard } from "../section-card";

const ROW = "grid grid-cols-[minmax(0,1fr)_5.25rem_5.75rem] items-center gap-2 px-2 py-1 text-xs @md/mix:grid-cols-[minmax(0,1fr)_5.25rem_5.75rem_3rem_3.25rem] @2xl/mix:grid-cols-[minmax(0,1fr)_6rem_7rem_5rem_5rem]";
const WIDE = "hidden text-right tabular-nums @md/mix:block";

/**
 * "Who sells what" (the sales mix): how the plan's orders split over products, then offers. Every
 * row takes a share OR a number of orders; typing one works the other out,
 * and a typed number holds whatever the total. An EDITOR grid, hand-rolled by
 * decision (D22).
 */
export function SalesMix({
  plan,
  products,
  settings,
  result,
  mult,
  perLabel,
  onChange,
  readOnly,
}: {
  plan: Plan;
  products: readonly Product[];
  settings: Settings;
  result: PlanResult;
  mult: number;
  perLabel: string;
  onChange: (fn: (p: Plan) => Plan) => void;
  readOnly: boolean;
}) {
  const v = useSearchParams().get("v");
  const target = result.target;
  const mix = planMix(plan, products, target);
  const empty = mix.sum === 0;
  const off = mix.off || [...mix.products.values()].some((p) => p.offersOff);
  const stranded = products.filter((p) => mix.products.get(p.id)!.noOffer);
  const placed = result.offers.orders;
  const orders = (row: MixRow) => (row.fixed ? row.orders * mult : Math.round(row.orders * mult * 10) / 10);
  const share = (row: MixRow) => (row.fixed ? Math.round(row.share * 1000) / 1000 : row.share);
  const productShare = (p: Product) => (placed > 0 ? result.lines.filter((l) => l.product.id === p.id).reduce((s, l) => s + l.orders, 0) / placed : 0);

  const fields = (of: "product" | "offer", id: string, name: string, row: MixRow) => (
    <>
      <NumberField
        value={share(row)}
        pct
        unit="%"
        min={0}
        max={100}
        size="xs"
        ariaLabel={`${name}: share`}
        className={row.fixed ? "text-ink-2" : undefined}
        onChange={(n) => onChange((pl) => setShare(pl, of, id, n))}
      />
      <NumberField
        value={orders(row)}
        min={0}
        size="xs"
        ariaLabel={`${name}: orders ${perLabel}`}
        className={row.fixed ? "font-medium" : "text-ink-2"}
        onChange={(n) => onChange((pl) => setOrders(pl, of, id, n / mult, row.share))}
      />
    </>
  );

  return (
    <SectionCard
      title="Who sells what"
      subtitle={perLabel}
      info="Type a share, or a number of orders. A typed number holds when the total changes; the shares split what is left. An offer's share is within its product."
      actions={
        readOnly ? undefined : (
          <Button type="button" size="sm" variant="outline" onClick={() => onChange((pl) => splitEvenly(pl, products))}>
            Split evenly
          </Button>
        )
      }
      contentClassName="space-y-3 @container/mix"
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-3">
        {placed > 0 && (
          <div className="flex h-5 w-full overflow-hidden rounded-md bg-surface-2" role="img" aria-label={products.map((p) => `${p.name} ${pct1(productShare(p))}`).join(", ")}>
            {products.map((p) => {
              const s = productShare(p);
              if (s <= 0) return null;
              return (
                <span
                  key={p.id}
                  title={`${p.name}: ${pct1(s)}`}
                  className="flex items-center justify-center overflow-hidden text-[10px] font-semibold text-on-fill"
                  style={{ width: `${s * 100}%`, background: productColor(p.colorSlot), color: onFill(productColor(p.colorSlot)) }}
                >
                  {s >= 0.1 ? pct1(s) : ""}
                </span>
              );
            })}
          </div>
        )}
        {empty && (
          <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
            No product has a share of the orders yet.
          </Callout>
        )}
        {off && (
          <Callout tone="warn" className="flex flex-wrap items-center justify-between gap-2">
            <span>Shares don&apos;t add up to 100%. Until they do, the plan scales them.</span>
            {!readOnly && (
              <Button type="button" size="sm" variant="outline" onClick={() => onChange((pl) => normaliseShares(pl, products, target))}>
                Make them 100%
              </Button>
            )}
          </Callout>
        )}
        {stranded.map((p) => (
          <Callout key={p.id} tone="warn" className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <bdi>{p.name}</bdi> has {pct1(mix.products.get(p.id)!.share)} of the orders, but {p.offers.length === 0 ? "no offers" : "none of its offers has a share"}, so they count nowhere.
            </span>
            {p.offers.length === 0 ? (
              <Link href={`/price-structure/lab${v ? `?v=${v}` : ""}`} className="text-brand hover:underline">
                Add an offer
              </Link>
            ) : (
              !readOnly && (
                <Button type="button" size="sm" variant="outline" onClick={() => onChange((pl) => splitOffersEvenly(pl, p))}>
                  Split between its offers
                </Button>
              )
            )}
          </Callout>
        ))}
        {mix.typedInstead !== null && plan.goalBy !== "revenue" && (
          <Callout tone="warn">
            The typed orders come to {num2(Math.round(mix.typedInstead * 10) / 10)} a day, not {num2(target)}. The plan uses the typed ones.
          </Callout>
        )}
        <div className="-mx-2">
          <div className={cn(ROW, "border-b border-line text-label text-ink-2")}>
            <span>Product / offer</span>
            <span className="text-right">Share</span>
            <span className="text-right">Orders</span>
            <span className={WIDE}>ROAS</span>
            <span className={WIDE}>CML</span>
          </div>
          {products.map((p) => {
            const m = mix.products.get(p.id)!;
            const b = blend(result.lines.filter((l) => l.product.id === p.id), settings);
            return (
              <div key={p.id} className="border-b border-line last:border-b-0">
                <div className={cn(ROW, "pt-2")}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: productColor(p.colorSlot) }} aria-hidden />
                    <span className="truncate font-medium text-ink" dir="auto" title={p.name}>
                      {p.name}
                    </span>
                    {m.offersOff && <span className="shrink-0 text-[11px] tabular-nums text-warn">offers {pct1(m.offerSum)}</span>}
                  </span>
                  {fields("product", p.id, p.name, m)}
                  <span className={cn(WIDE, "text-ink")}>{b.orders > 0 ? roas2(b.platformRoas) : "—"}</span>
                  <span className={cn(WIDE, b.margin < 0 ? "text-neg" : "text-ink")}>{b.orders > 0 ? pct1(b.margin) : "—"}</span>
                </div>
                {p.offers.map((o) => {
                  const line = result.lines.find((l) => l.offer.id === o.id);
                  const sells = line !== undefined && line.orders > 0;
                  const ob = sells ? blend([line], settings) : null;
                  return (
                    <div key={o.id} className={ROW}>
                      <span className="truncate pl-4 text-ink-2" dir="auto" title={o.name}>
                        {o.name}
                      </span>
                      {fields("offer", o.id, `${p.name}, ${o.name}`, m.offers.get(o.id)!)}
                      <span className={cn(WIDE, "text-ink-2")}>{ob ? roas2(ob.platformRoas) : "—"}</span>
                      <span className={cn(WIDE, ob && ob.margin < 0 ? "text-neg" : "text-ink-2")}>{ob ? pct1(ob.margin) : "—"}</span>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <div className={cn(ROW, "rounded-md bg-surface-2 py-2 font-semibold")}>
            <span>Total</span>
            <span className={cn("pr-2 text-right tabular-nums", mix.off ? "text-warn" : "text-ink")}>{pct1(mix.sum)}</span>
            <span className="pr-2 text-right tabular-nums text-ink">{num2(Math.round(placed * mult * 10) / 10)}</span>
            <span className={cn(WIDE, "text-ink")}>{placed > 0 ? roas2(result.offers.platformRoas) : "—"}</span>
            <span className={cn(WIDE, result.offers.margin < 0 ? "text-neg" : "text-ink")}>{placed > 0 ? pct1(result.offers.margin) : "—"}</span>
          </div>
        </div>
        <OtherProducts plan={plan} cml={result.other.cml * result.days} onChange={onChange} readOnly={readOnly} />
      </fieldset>
    </SectionCard>
  );
}

/** What sells besides the setup's products: revenue for the whole plan, and the CML it leaves. */
function OtherProducts({ plan, cml, onChange, readOnly }: { plan: Plan; cml: number; onChange: (fn: (p: Plan) => Plan) => void; readOnly: boolean }) {
  const other = plan.other;
  if (!other) {
    if (readOnly) return null;
    return (
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange((p) => ({ ...p, other: { revenue: 0, margin: 0.4 } }))}>
        <Plus aria-hidden /> Other products
      </Button>
    );
  }
  const set = (patch: Partial<typeof other>) => onChange((p) => ({ ...p, other: { ...other, ...patch } }));
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-surface-2 p-3 text-xs">
      <span className="font-medium text-ink">Other products</span>
      <NumberField ariaLabel="Other products: revenue incl. VAT, whole plan" unit="SAR" min={0} size="xs" value={other.revenue} wrapperClassName="w-32" onChange={(revenue) => set({ revenue })} />
      <span className="text-ink-2">incl. VAT, whole plan, at</span>
      <NumberField ariaLabel="Other products: CML before ads" unit="%" pct min={-100} max={100} size="xs" value={other.margin} wrapperClassName="w-20" onChange={(margin) => set({ margin })} />
      <span className="text-ink-2">
        CML<span className="tabular-nums"> · {money0(cml)} SAR</span>
      </span>
      {!readOnly && (
        <Button type="button" size="icon-xs" variant="ghost" className="ml-auto" aria-label="Remove other products" title="Remove" onClick={() => onChange((p) => ({ ...p, other: undefined }))}>
          <X aria-hidden />
        </Button>
      )}
    </div>
  );
}
