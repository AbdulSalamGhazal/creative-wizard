"use client";

import { useMemo, type ReactNode } from "react";
import { Check, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/utils";
import { METRICS } from "@/price-structure/engine/metrics";
import { resolveRoasTarget } from "@/price-structure/engine/targets";
import { priceOutcomes } from "@/price-structure/engine/try-prices";
import type { Product, VersionData } from "@/price-structure/engine/types";
import { formatMetric, money2, pct1, roas2, usd2 } from "@/price-structure/format";
import { NumberField } from "../fields";
import { SectionCard } from "../section-card";
import { useViewPref } from "../view-prefs";

const MAX_PRICES = 6;

/** Around the price it has now, until the person types their own. */
const suggested = (price: number) => (price > 0 ? [Math.round(price * 0.85), price, Math.round(price * 1.15)] : [99, 149, 199]);

function parse(raw: string, price: number): number[] {
  if (raw === "") return suggested(price);
  const typed = raw.split(",").map(Number).filter((n) => Number.isFinite(n) && n >= 0);
  return typed.length > 0 ? typed.slice(0, MAX_PRICES) : suggested(price);
}

/**
 * "Try prices" (2026-12-25): several prices for one product side by side, and
 * for each what is left before ads and how much an order may cost at target A
 * and B. One unit at full price, so the answer is about the PRICE; the offers
 * below answer for themselves. The typed prices stay in this browser: they
 * are questions, not part of the setup.
 */
export function PriceTryout({
  product,
  data,
  onUse,
  readOnly = false,
}: {
  product: Product;
  data: VersionData;
  onUse: (price: number) => void;
  readOnly?: boolean;
}) {
  const [raw, setRaw] = useViewPref<string>(`lab.prices.${product.id}`, "");
  const prices = parse(raw, product.price);
  const save = (next: readonly number[]) => setRaw(next.join(","));
  const target = resolveRoasTarget(data.targets, data.roasTargetId);
  const cols = useMemo(() => priceOutcomes(product, data.settings, target, parse(raw, product.price)), [product, data.settings, target, raw]);

  return (
    <SectionCard
      title="Try prices"
      subtitle="SAR, one unit at full price"
      info="The most one placed order may cost in ads, and the platform ROAS that equals, so each price still reaches your target."
      actions={
        prices.length < MAX_PRICES ? (
          <Button type="button" size="sm" variant="outline" onClick={() => save([...prices, Math.round((prices[prices.length - 1] ?? 0) * 1.1)])}>
            <Plus aria-hidden /> Add a price
          </Button>
        ) : undefined
      }
    >
      <ul className="grid grid-cols-2 gap-3 @lg/editor:grid-cols-3">
        {prices.map((p, i) => {
          const c = cols[i]!;
          const now = p === product.price;
          return (
            <li key={i} className={cn("flex min-w-0 flex-col gap-3 rounded-md p-3 @lg/editor:p-4", now ? "bg-module-soft ring-2 ring-module" : "bg-surface-2")}>
              <div className="flex h-6 items-center justify-between gap-1">
                <span className="truncate text-label text-ink-2">Price {i + 1}</span>
                {now ? (
                  <Chip tone="brand" size="sm" className={cn(!readOnly && "@max-[24rem]/editor:hidden")}>
                    <Check aria-hidden /> In use
                  </Chip>
                ) : null}
                {prices.length > 1 && (
                  <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove price ${money2(p)}`} title="Remove" onClick={() => save(prices.filter((_, j) => j !== i))}>
                    <X aria-hidden />
                  </Button>
                )}
              </div>
              <NumberField value={p} min={0} ariaLabel={`Price ${i + 1}`} className="h-11 bg-surface text-left text-2xl font-bold" onChange={(v) => save(prices.map((x, j) => (j === i ? v : x)))} />
              <dl className="flex-1 space-y-2 text-xs">
                <Line label="Left before ads" title="Net revenue minus COGS, SAR per delivered order">
                  <span className={c.left < 0 ? "text-neg" : undefined}>{money2(c.left)}</span>
                  <Sub>{pct1(c.leftPct)}</Sub>
                </Line>
                {target &&
                  (["a", "b"] as const).map((k) => {
                    const room = c[k];
                    return (
                      <Line key={k} label={`Most per order, ${k.toUpperCase()}`} note={`${METRICS[target.metric].short} ${formatMetric(target.metric, target[k])}`} title={`The most one placed order may cost in ads for ${METRICS[target.metric].short} ${formatMetric(target.metric, target[k])}`}>
                        {room && Number.isFinite(room.maxCpaUsd) ? (
                          <>
                            {usd2(room.maxCpaUsd)}
                            <Sub>ROAS {roas2(room.roas)}</Sub>
                          </>
                        ) : (
                          <span className="font-medium text-neg">Out of reach</span>
                        )}
                      </Line>
                    );
                  })}
              </dl>
              {!readOnly && (
                <Button
                  type="button"
                  size="sm"
                  variant={now ? "outline" : "secondary"}
                  disabled={now}
                  className="w-full"
                  onClick={() => {
                    // The prices being compared stay put when the product's own price moves.
                    save(prices);
                    onUse(p);
                  }}
                >
                  {now ? "Price now" : "Use this price"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {!target && <p className="mt-2 text-xs text-ink-2">Turn on a CML target above to see what each price lets you spend on ads.</p>}
    </SectionCard>
  );
}

function Line({ label, note, title, children }: { label: string; note?: string; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-2" title={title}>
      <dt className="leading-5 text-ink-2">
        {label}
        {note && <span className="block text-[11px] leading-4 tabular-nums">{note}</span>}
      </dt>
      <dd className="ml-auto text-right text-sm font-semibold tabular-nums text-ink">{children}</dd>
    </div>
  );
}

const Sub = ({ children }: { children: ReactNode }) => <span className="block text-[11px] font-medium text-ink-2">{children}</span>;
