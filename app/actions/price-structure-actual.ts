"use server";

import { revalidatePath } from "next/cache";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { EDIT_REFUSED, requirePriceStructureAccess } from "@/lib/price-structure-access";
import { listVersions } from "@/db/queries/price-structure";
import {
  libraryProductInAccount,
  setAdProduct,
  setSkuOffer,
  setSkuProduct,
} from "@/db/queries/price-structure-actual";
import { psSkuMappings } from "@/db/schema";
import { mappingBatchSchema } from "@/validators/price-structure";
import type { Product } from "@/price-structure/engine/types";

/**
 * Pricing · Actual — the mapping writes (2026-11-27; batches 2026-12-01). Per
 * BRAND: a SKU → a Pricing product, a SKU at a quantity and a price paid → an
 * offer (the user's choice over the automatic price match), a Library
 * product's ad spend → a Pricing product. A batch (many SKUs or Library
 * products mapped in one go) is ONE kind of change, saved in one transaction
 * and audited as one row. Needs `price_structure.edit`. A product or offer id
 * must exist in one of the brand's versions — a caller-supplied id is
 * re-validated against the active brand before it is written (tenancy rule 4).
 */
export interface MappingResult {
  ok: boolean;
  error?: string;
}

const STALE = "That product or offer no longer exists in any version. Reload to see the latest.";

function revalidateSafe() {
  try {
    revalidatePath("/price-structure/actual");
    revalidatePath("/price-structure/actual/mapping");
  } catch (err) {
    console.warn("revalidatePath after a Pricing mapping change failed:", err);
  }
}

export async function saveMappings(input: unknown): Promise<MappingResult> {
  try {
    const { user, access } = await requirePriceStructureAccess();
    if (!access.edit) return { ok: false, error: EDIT_REFUSED };
    const parsed = mappingBatchSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const batch = parsed.data;
    const acct = await getActiveAccountId();

    // Every product the brand's versions know, by id (a copy keeps its ids,
    // so one id usually names the same product in several versions).
    const known = new Map<string, Product>();
    for (const v of await listVersions(acct)) for (const p of v.data.products) if (!known.has(p.id)) known.set(p.id, p);

    // Resolve and re-validate EVERYTHING before the transaction (prod's pool is one connection).
    const tos = new Set<string | null>();
    const keys: string[] = [];
    let offerProduct: Map<string, string> | null = null;
    for (const c of batch) {
      if (c.what === "sku" || c.what === "ads") {
        if (c.psProductId !== null) {
          const p = known.get(c.psProductId);
          if (!p) return { ok: false, error: STALE };
          tos.add(p.name);
        } else tos.add(null);
      }
      if (c.what === "ads") {
        const name = await libraryProductInAccount(db, acct, c.productId);
        if (name === null) return { ok: false, error: "That Library product isn't in this brand. Reload to see the latest." };
        keys.push(name);
      } else keys.push(c.productKey);
      if (c.what === "offer") {
        if (!offerProduct) {
          const rows = await db
            .select({ k: psSkuMappings.productKey, p: psSkuMappings.psProductId })
            .from(psSkuMappings)
            .where(
              and(
                eq(psSkuMappings.accountId, acct),
                inArray(psSkuMappings.productKey, batch.map((x) => (x.what === "offer" ? x.productKey : ""))),
              ),
            );
          offerProduct = new Map(rows.map((r) => [r.k, r.p]));
        }
        if (c.psOfferId !== null) {
          const psId = offerProduct.get(c.productKey);
          if (!psId) return { ok: false, error: "Choose the SKU's product first." };
          const offer = known.get(psId)?.offers.find((o) => o.id === c.psOfferId);
          if (!offer) return { ok: false, error: STALE };
          tos.add(offer.name);
        } else tos.add(null);
      }
    }

    await db.transaction(async (tx) => {
      for (const c of batch) {
        if (c.what === "sku") await setSkuProduct(tx, acct, user.id, c.productKey, c.psProductId);
        else if (c.what === "offer") await setSkuOffer(tx, acct, user.id, c.productKey, c.quantity, c.price, c.psOfferId);
        else await setAdProduct(tx, acct, user.id, c.productId, c.psProductId);
      }
    });

    revalidateSafe();
    const first = batch[0]!;
    const to = tos.size === 1 ? [...tos][0]! : null;
    await logAudit({
      action: AUDIT_ACTIONS.PS_MAPPING_UPDATE,
      entityType: "price_structure",
      actorUserId: user.id,
      accountId: acct,
      meta: {
        what: first.what,
        key: keys[0],
        ...(batch.length > 1 ? { count: batch.length, keys: keys.slice(0, 50) } : {}),
        ...(first.what === "offer" && batch.length === 1 ? { quantity: first.quantity, price: first.price } : {}),
        ...(first.what === "ads" ? { productId: first.productId } : {}),
        to,
      },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps_mapping") };
  }
}
