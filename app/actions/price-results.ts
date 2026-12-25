"use server";

import { revalidatePath } from "next/cache";
import { actionError } from "@/lib/action-error";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { EDIT_REFUSED, requirePriceStructureAccess } from "@/lib/price-structure-access";
import { getActiveAccountId } from "@/lib/tenant";
import { writeAdShareMode } from "@/db/queries/price-structure-actual";
import { adShareModeSchema } from "@/validators/price-structure";

/**
 * Pricing · Results: how the brand's ad spend is shared between its products
 * (2026-12-25) — by revenue, or as the Advertising module says. Not part of a
 * setup: it changes how real results are read, never a plan.
 */
export async function setAdShareMode(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const { user, access } = await requirePriceStructureAccess();
    if (!access.edit) return { ok: false, error: EDIT_REFUSED };
    const parsed = adShareModeSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Choose one of the two." };
    const accountId = await getActiveAccountId();
    const { from, name } = await writeAdShareMode(accountId, parsed.data.mode);
    if (from !== parsed.data.mode) {
      await logAudit({
        action: AUDIT_ACTIONS.PS_AD_SHARE_UPDATE,
        entityType: "account",
        entityId: accountId,
        entityLabel: name,
        actorUserId: user.id,
        accountId,
        meta: { from, to: parsed.data.mode },
      });
    }
    revalidatePath("/price-structure/results");
    revalidatePath("/store/products");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "price-results") };
  }
}
