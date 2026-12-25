"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth";
import {
  deleteRecords,
  previewCleanup,
  type CleanupPreview,
} from "@/db/queries/cleanup";
import { cleanupExpectedSchema, cleanupFiltersSchema } from "@/validators/cleanup";
import { CLEANUP_SCOPE_CHANGED, CleanupScopeChangedError } from "@/lib/cleanup-guard";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";

export interface PreviewResult {
  ok: boolean;
  error?: string;
  preview?: CleanupPreview;
}

export interface CleanupResult {
  ok: boolean;
  error?: string;
  deleted?: number;
}

/**
 * Count + summarize what a cleanup selection would remove. Read-only,
 * editor-or-admin. The UI calls this before showing the destructive confirm.
 */
export async function previewCleanupAction(
  input: unknown,
): Promise<PreviewResult> {
  try {
    await requirePermission("upload.cleanup");
    const parsed = cleanupFiltersSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid filters" };
    }
    const preview = await previewCleanup(parsed.data);
    return { ok: true, preview };
  } catch (err) {
    return { ok: false, error: actionError(err, "cleanup") };
  }
}

/**
 * Permanently delete the performance_records matching the selection.
 *
 * This is a sanctioned exit path for performance_records (alongside batch
 * rollback): editor-or-admin, requires at least one filter, and writes an
 * audit entry recording the exact selection and the row count removed.
 *
 * The input carries the count the user PREVIEWED (`expectedRows`); the delete
 * removes exactly that many rows or rolls back (W1-7).
 */
export async function runCleanup(input: unknown): Promise<CleanupResult> {
  try {
    const user = await requirePermission("upload.cleanup");
    const parsed = cleanupFiltersSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid filters" };
    }
    const f = parsed.data;
    const expected = cleanupExpectedSchema.safeParse(input);
    if (!expected.success) {
      return { ok: false, error: expected.error.issues[0]?.message ?? "Preview the impact before deleting." };
    }
    const { expectedRows } = expected.data;

    // Capture the impact for the audit log before deleting.
    const preview = await previewCleanup(f);
    if (preview.rows === 0) {
      return { ok: false, error: "Nothing matches that selection." };
    }
    if (preview.rows !== expectedRows) {
      return { ok: false, error: CLEANUP_SCOPE_CHANGED };
    }

    let deleted: number;
    let touches: Awaited<ReturnType<typeof deleteRecords>>["touches"];
    try {
      ({ deleted, touches } = await deleteRecords(f, expectedRows));
    } catch (err) {
      if (err instanceof CleanupScopeChangedError) return { ok: false, error: err.message };
      throw err;
    }

    try {
      revalidatePath("/");
      revalidatePath("/overview");
      revalidatePath("/library");
      revalidatePath("/summary");
      revalidatePath("/uploads");
    } catch (err) {
      console.warn("revalidatePath after cleanup failed:", err);
    }

    await logAudit({
      action: AUDIT_ACTIONS.RECORDS_BULK_DELETE,
      entityType: "upload",
      entityId: null,
      entityLabel: `${deleted} record${deleted === 1 ? "" : "s"} deleted`,
      actorUserId: user.id,
      meta: {
        deleted,
        spend: preview.spend,
        creatives: preview.creatives,
        dateSpan: preview.from && preview.to ? `${preview.from} → ${preview.to}` : null,
        filters: {
          platforms: f.platforms,
          from: f.from ?? null,
          to: f.to ?? null,
          productIds: f.productIds,
          creativeIds: f.creativeIds,
          campaigns: f.campaigns,
          parentCampaignIds: f.parentCampaignIds,
        },
      },
      touches,
    });

    return { ok: true, deleted };
  } catch (err) {
    return { ok: false, error: actionError(err, "cleanup") };
  }
}
