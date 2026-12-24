"use server";

import { requireAuth } from "@/lib/auth";
import { actionError } from "@/lib/action-error";
import { customerOtherOrders, type CustomerOrder } from "@/db/queries/store";
import { storeOrderRowIdSchema } from "@/validators/store";

/**
 * READ-ONLY: the same customer's other orders, asked for when the order panel
 * opens (list 1.13). Brand scoping happens in the query; orders are read-open
 * to every member of the brand, so there is no further grant.
 */
export async function loadCustomerOrders(
  orderRowId: unknown,
): Promise<
  { ok: true; orders: CustomerOrder[]; total: number } | { ok: false; error: string }
> {
  try {
    await requireAuth();
    const id = storeOrderRowIdSchema.safeParse(orderRowId);
    if (!id.success) return { ok: false, error: "That order could not be read." };
    return { ok: true, ...(await customerOtherOrders(id.data)) };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_order") };
  }
}
