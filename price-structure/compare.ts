import { computePlan, planExtraPerDay, planOf, planSells, type ExtraDay } from "./engine/plan";
import type { Product, VersionData } from "./engine/types";

/**
 * Setups side by side (2026-12-25): what each one's plan makes in a month,
 * and what it charges for every product. Pure; the plan math is `computePlan`,
 * the same as the Plan page.
 */
export const MONTH_DAYS = 30;

export interface SetupFigures {
  /** null = the setup has no products or its plan sells nothing. */
  margin: number | null;
  /** Placed orders in 30 days. */
  orders: number;
  /** Net revenue, SAR, in 30 days. */
  revenue: number;
  adSpendSar: number;
  adSpendUsd: number;
}

export function setupFigures(data: VersionData, extras: readonly ExtraDay[] = []): SetupFigures {
  const plan = planOf(data);
  const r = plan ? computePlan(plan, data.products, data.settings, planExtraPerDay(plan, extras)) : null;
  if (!r || !planSells(r)) return { margin: null, orders: 0, revenue: 0, adSpendSar: 0, adSpendUsd: 0 };
  const b = r.total;
  const adSpendSar = b.adSpend * MONTH_DAYS;
  return {
    margin: b.margin,
    orders: b.orders * MONTH_DAYS,
    revenue: b.netRevenue * MONTH_DAYS,
    adSpendSar,
    adSpendUsd: adSpendSar / data.settings.usdToSar,
  };
}

export interface ComparedProduct {
  key: string;
  name: string;
  /** Price per setup, by the setup's position; null where it doesn't sell the product. */
  prices: Array<number | null>;
}

const nameKey = (p: Product) => p.name.trim().toLowerCase();

/**
 * The products across setups. One product is the same in two setups when they
 * share its id (one was saved from the other), its Store product, or its name.
 */
export function comparedProducts(setups: readonly VersionData[]): ComparedProduct[] {
  const cols: Array<ComparedProduct & { ids: Set<string>; store: Set<string>; names: Set<string> }> = [];
  setups.forEach((data, i) => {
    for (const p of data.products) {
      let col = cols.find(
        (c) => c.prices[i] === null && (c.ids.has(p.id) || (p.storeProductId !== undefined && c.store.has(p.storeProductId)) || c.names.has(nameKey(p))),
      );
      if (!col) {
        col = { key: p.storeProductId ?? p.id, name: p.name, prices: setups.map(() => null), ids: new Set(), store: new Set(), names: new Set() };
        cols.push(col);
      }
      col.prices[i] = p.price;
      col.ids.add(p.id);
      if (p.storeProductId) col.store.add(p.storeProductId);
      col.names.add(nameKey(p));
    }
  });
  return cols.map(({ key, name, prices }) => ({ key, name, prices }));
}
