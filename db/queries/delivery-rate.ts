import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts } from "@/db/schema";

/**
 * THE brand's delivery rate (2026-12-05, user rule: moved out of every Pricing
 * version into configuration, beside the USD → SAR rate). It lives on the
 * brand (`accounts.delivery_rate`) and is edited only on Configuration →
 * Brands. Every Pricing version read carries it in `settings.deliveryRate`
 * (`db/queries/price-structure.ts`), so the plan model and Pricing · Results —
 * which holds each order day's open orders to it — read the one rate.
 */
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export const DEFAULT_DELIVERY_RATE = 0.85;
export const MIN_DELIVERY_RATE = 0.01;

const rateOf = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) && n >= MIN_DELIVERY_RATE && n <= 1 ? n : DEFAULT_DELIVERY_RATE;
};

/** One brand's rate. Pass the transaction's `tx` when called inside one. */
export async function brandDeliveryRate(acct: string, exec: Exec = db): Promise<number> {
  const [row] = await exec
    .select({ rate: accounts.deliveryRate })
    .from(accounts)
    .where(eq(accounts.id, acct))
    .limit(1);
  return rateOf(row?.rate);
}

/** Several brands' rates at once (the Brands tab). */
export async function brandDeliveryRates(ids: readonly string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: accounts.id, rate: accounts.deliveryRate })
    .from(accounts)
    .where(inArray(accounts.id, [...ids]));
  return new Map(rows.map((r) => [r.id, rateOf(r.rate)]));
}

export { rateOf as parseDeliveryRate };
