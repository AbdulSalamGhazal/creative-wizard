"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { performanceRecords, uploadBatches } from "@/db/schema";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { getActiveAccountId } from "@/lib/tenant";
import { actionError } from "@/lib/action-error";
import { notifyRoutes } from "@/db/queries/notifications";
import { deleteBudgetObservationsForBatch } from "@/db/queries/campaign-budget";
import { plural } from "@/lib/format";
import { touchesFromRecords } from "@/lib/audit-touches";
import { ROLLBACK_WINDOW_HOURS, updateOnly, withinRollbackWindow } from "@/lib/upload-batches";


export interface RollbackResult {
  ok: boolean;
  error?: string;
  /** Records the rollback actually removed. */
  removed?: number;
}

/**
 * Roll back an upload batch. Admin only. Within 24h of the batch's
 * `uploaded_at`. Deletes every `performance_records` row for the batch and
 * flips the batch's status to `rolled_back` with the user + timestamp.
 *
 * Beyond 24h, returns an error — admins must operate on the DB directly per
 * the validation spec §8.
 */
export async function rollbackBatch(batchId: string): Promise<RollbackResult> {
  try {
    const user = await requirePermission("upload.rollback");
    const acct = await getActiveAccountId();

    const [batch] = await db
      .select({
        id: uploadBatches.id,
        uploadedAt: uploadBatches.uploadedAt,
        status: uploadBatches.status,
        platform: uploadBatches.platform,
        fileName: uploadBatches.fileName,
        rowsImported: uploadBatches.rowsImported,
        rowsUpdated: uploadBatches.rowsUpdated,
      })
      .from(uploadBatches)
      .where(and(eq(uploadBatches.accountId, acct), eq(uploadBatches.id, batchId)))
      .limit(1);

    if (!batch) return { ok: false, error: "Batch not found." };
    if (batch.status !== "active") {
      return { ok: false, error: "Batch is not active." };
    }
    // An update-only upload has no rows of its own (15.20/15.22) — the
    // history shows its Roll back off, and the server says the same.
    if (updateOnly(batch)) {
      return {
        ok: false,
        error: "Nothing to roll back: this file only updated rows already here.",
      };
    }
    if (!withinRollbackWindow(batch.uploadedAt)) {
      return {
        ok: false,
        error: `Rollback window (${ROLLBACK_WINDOW_HOURS} h) has elapsed for this batch.`,
      };
    }

    const deleted = await db.transaction(async (tx) => {
      // CLAIM the batch first — `WHERE status = 'active'`, inside the
      // transaction. The check above ran outside it, so two concurrent
      // rollbacks both passed it and both "succeeded", with duplicate
      // notifications and audit rows (W1-13). The loser of the row lock now
      // matches nothing and stops here.
      const [claimed] = await tx
        .update(uploadBatches)
        .set({
          status: "rolled_back",
          rolledBackAt: new Date(),
          rolledBackByUserId: user.id,
        })
        .where(
          and(
            eq(uploadBatches.accountId, acct),
            eq(uploadBatches.id, batchId),
            eq(uploadBatches.status, "active"),
          ),
        )
        .returning({ id: uploadBatches.id });
      if (!claimed) return null;

      // Count what was ACTUALLY removed rather than trusting the batch's
      // recorded rowsImported — the two diverge whenever rows were deleted by
      // the cleanup tool or a creative/campaign delete after the import.
      const rows = await tx
        .delete(performanceRecords)
        .where(
          and(
            eq(performanceRecords.accountId, acct),
            eq(performanceRecords.uploadBatchId, batchId),
          ),
        )
        .returning({
          id: performanceRecords.id,
          creativeId: performanceRecords.creativeId,
          campaignId: performanceRecords.campaignId,
          date: performanceRecords.date,
        });
      // …and the budgets this upload recorded (2026-12) — through `tx`.
      await deleteBudgetObservationsForBatch(tx, acct, batchId);

      // Same transaction as the delete: if the rollback fails, nobody is told
      // it happened.
      await notifyRoutes(tx, acct, "upload.rolled_back", {
        title: `Upload rolled back: ${plural(rows.length, "row")} removed`,
        body: batch.fileName,
        href: "/uploads",
        actorUserId: user.id,
        entity: { type: "upload", id: batchId },
      });
      // What the rollback touched, named by the DELETE itself — once it
      // commits, nothing is left to resolve it from.
      return {
        removed: rows.length,
        touches: touchesFromRecords(rows, { months: true }),
      };
    });
    if (deleted === null) return { ok: false, error: "Batch is not active." };

    try {
      revalidatePath("/");
      revalidatePath("/overview");
      revalidatePath("/library");
      revalidatePath("/uploads");
    } catch (err) {
      console.warn("revalidatePath after rollback failed:", err);
    }

    await logAudit({
      action: AUDIT_ACTIONS.UPLOAD_ROLLBACK,
      entityType: "upload",
      entityId: batchId,
      entityLabel: batch.fileName,
      actorUserId: user.id,
      meta: {
        platform: batch.platform,
        rowsDeleted: deleted.removed,
        uploadedAt: batch.uploadedAt,
      },
      touches: deleted.touches,
    });

    return { ok: true, removed: deleted.removed };
  } catch (err) {
    return { ok: false, error: actionError(err, "rollback") };
  }
}
