import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts } from "@/db/schema";

/**
 * THE brand's USD→SAR rate (2026-12-05, user rule: one rate, set in ONE
 * place). It lives on the brand (`accounts.usd_to_sar_rate`) and is edited
 * only on Configuration → Brands. Budget, every Pricing version, SAR ad
 * uploads and the MCP read it from here — nothing else stores or hard-codes a
 * rate. 3.77 is the default the column carries.
 */
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export const DEFAULT_USD_TO_SAR = 3.77;

const rateOf = (v: string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_USD_TO_SAR;
};

/** One brand's rate. Pass the transaction's `tx` when called inside one. */
export async function brandUsdToSar(acct: string, exec: Exec = db): Promise<number> {
  const [row] = await exec
    .select({ rate: accounts.usdToSarRate })
    .from(accounts)
    .where(eq(accounts.id, acct))
    .limit(1);
  return rateOf(row?.rate);
}

/** Several brands' rates at once (the Brands tab). */
export async function brandUsdToSarRates(ids: readonly string[]): Promise<Map<string, number>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: accounts.id, rate: accounts.usdToSarRate })
    .from(accounts)
    .where(inArray(accounts.id, [...ids]));
  return new Map(rows.map((r) => [r.id, rateOf(r.rate)]));
}

export { rateOf as parseUsdToSar };
