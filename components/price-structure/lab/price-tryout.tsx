"use client";

import { useMemo } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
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
  const head = "sticky left-0 z-10 min-w-[5.75rem] bg-surface py-1.5 pr-1 sm:min-w-28 sm:pr-3 text-left text-xs font-normal text-ink-2";
  const cell = "px-1 sm:px-2 py-1.5 text-right align-top text-sm tabular-nums text-ink";

  return (
    <SectionCard
      title="Try prices"
      subtitle="One unit at full price"
      info="The most one placed order may cost in ads, and the platform ROAS that equals, so each price still reaches your target."
      actions={
        prices.length < MAX_PRICES ? (
          <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => save([...prices, Math.round((prices[prices.length - 1] ?? 0) * 1.1)])}>
            <Plus aria-hidden /> Add a price
          </Button>
        ) : undefined
      }
    >
      <div className="relative isolate overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={head}>
                Price, SAR
              </th>
              {prices.map((p, i) => (
                <th key={i} scope="col" className="min-w-[6.5rem] px-1 py-1.5 sm:min-w-[7.5rem] sm:px-2 font-normal">
                  <span className="flex items-center justify-end gap-1">
                    {prices.length > 1 && (
                      <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remove price ${money2(p)}`} title="Remove" onClick={() => save(prices.filter((_, j) => j !== i))}>
                        <X aria-hidden />
                      </Button>
                    )}
                    <NumberField value={p} min={0} ariaLabel={`Price ${i + 1}`} className="w-[4.5rem] sm:w-20" onChange={(v) => save(prices.map((x, j) => (j === i ? v : x)))} />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line border-t border-line">
            <tr>
              <th scope="row" className={head}>
                Left before ads, SAR
              </th>
              {cols.map((c, i) => (
                <td key={i} className={cell} title="Net revenue minus COGS, per delivered order">
                  <span className={c.left < 0 ? "text-neg" : undefined}>{money2(c.left)}</span>
                  <span className="block text-[11px] text-ink-2">{pct1(c.leftPct)}</span>
                </td>
              ))}
            </tr>
            {target &&
              (["a", "b"] as const).map((k) => (
                <tr key={k}>
                  <th scope="row" className={head}>
                    Most per order for {k.toUpperCase()}
                    <span className="block text-[11px] tabular-nums text-ink-3">
                      {METRICS[target.metric].short} {formatMetric(target.metric, target[k])}
                    </span>
                  </th>
                  {cols.map((c, i) => {
                    const room = c[k];
                    return (
                      <td key={i} className={cell}>
                        {room && Number.isFinite(room.maxCpaUsd) ? (
                          <>
                            <span title="The most one placed order may cost in ads">{usd2(room.maxCpaUsd)}</span>
                            <span className="block text-[11px] text-ink-2" title="The platform ROAS needed">
                              ROAS {roas2(room.roas)}
                            </span>
                          </>
                        ) : (
                          <span className="text-xs text-neg">Out of reach</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            {!readOnly && (
              <tr>
                <th scope="row" className={head}>
                  <span className="sr-only">Use a price</span>
                </th>
                {prices.map((p, i) => (
                  <td key={i} className="px-1 py-2 text-right sm:px-2">
                    {p === product.price ? (
                      <Chip>Price now</Chip>
                    ) : (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          // The prices being compared stay put when the product's own price moves.
                          save(prices);
                          onUse(p);
                        }}
                      >
                        Use this price
                      </Button>
                    )}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {!target && <p className="mt-2 text-xs text-ink-2">Turn on a CML target at the top of the page to see what each price lets you spend on ads.</p>}
    </SectionCard>
  );
}
