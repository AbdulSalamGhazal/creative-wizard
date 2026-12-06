"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { storeOrders, storeUploadBatches } from "@/db/schema";
import { can, requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { brandChanged } from "@/lib/action-failure";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import {
  listStoreFields,
  existingStoreOrderIds,
  writeStoreBatch,
} from "@/db/queries/store";
import { parseStoreFile } from "@/store/parse";
import { runStorePipeline, type StoreParsedRow } from "@/store/pipeline";
import { type StoreValidationError } from "@/store/errors";
import type { StoreField } from "@/store/fields";
import { actionError } from "@/lib/action-error";
import { notifyRoutes } from "@/db/queries/notifications";
import { connectorHeldOrderIds } from "@/db/queries/store-connector";
import { int, plural } from "@/lib/format";
import { ROLLBACK_WINDOW_HOURS, withinRollbackWindow } from "@/lib/upload-batches";
import { uuidSchema } from "@/validators/shared";

/**
 * Store-order upload flow — parallel to the ads pipeline, but a self-contained
 * server-action pair (no session table): the client VALIDATES a file, then, on
 * confirm, re-submits the SAME file to COMMIT (re-parsed + re-validated inside a
 * transaction). Files are ≤ 4 MB (`MAX_FILE_BYTES`). STRICTLY additive to `store_orders`; touches no
 * ads table. Rollback removes a batch's INSERTED rows only.
 */


export type StoreUploadReport =
  | {
      ok: false;
      errors: StoreValidationError[];
      warnings: StoreValidationError[];
    }
  | {
      ok: true;
      summary: {
        total: number;
        newCount: number;
        updatedCount: number;
        /** Orders the Salla feed already holds — only extra columns apply. */
        syncedCount: number;
        upsert: boolean;
        ignoredColumns: string[];
        /** Configured custom fields with no column in this file. */
        absentFieldLabels: string[];
        /**
         * Rows with a blank cell in a system-required field (utm_source /
         * channel). INFORMATION, not a problem — the review states it plainly.
         */
        blankCounts: Array<{ key: string; label: string; count: number }>;
      };
      warnings: StoreValidationError[];
      /** The brand this preview ran under — the commit is pinned to it. */
      brand: string;
    };

export type StoreCommitResult =
  | { ok: false; error: string; errors?: StoreValidationError[]; stale?: boolean }
  | { ok: true; rowsInserted: number; rowsUpdated: number; batchId: string };

interface FileInput {
  content: ArrayBuffer;
  byteLength: number;
  fileName: string;
  upsert: boolean;
}

/** Pull the File + upsert flag out of a FormData. */
async function readFile(formData: FormData): Promise<FileInput | null> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return null;
  const upsert = ["true", "1", "on"].includes(String(formData.get("upsert")));
  return {
    content: await file.arrayBuffer(),
    byteLength: file.size,
    fileName: file.name,
    upsert,
  };
}

/**
 * Existing order_ids among those present in the file (best-effort light
 * parse). The parse gets the file NAME and size like the full pipeline's: a
 * legacy `.xls` (BIFF, not a zip) is only recognized by its extension, so a
 * nameless parse took the CSV path, failed, and saw no existing orders — a
 * strict upload then "validated" and died on the unique index at commit, and
 * upsert counted every existing order as new (W1-6, audit B-08).
 */
async function existingIdsForFile(
  input: FileInput,
  fields: StoreField[],
): Promise<Set<string>> {
  const p = parseStoreFile({
    content: input.content,
    byteLength: input.byteLength,
    fileName: input.fileName,
  });
  if (!p.ok) return new Set();
  const orderIdField = fields.find((f) => f.key === "order_id");
  if (!orderIdField) return new Set();
  const lookup = new Map(p.header.map((h, i) => [h.trim().toLowerCase(), i] as const));
  let col: number | undefined;
  for (const acc of orderIdField.headers) {
    const idx = lookup.get(acc.trim().toLowerCase());
    if (idx !== undefined) {
      col = idx;
      break;
    }
  }
  if (col === undefined) return new Set();
  const ids = p.rows.map((r) => (r[col!] ?? "").trim()).filter(Boolean);
  return existingStoreOrderIds(ids);
}

/** Shared validate step (used by validate AND commit). */
async function validate(input: FileInput): Promise<
  | { ok: false; errors: StoreValidationError[]; warnings: StoreValidationError[] }
  | {
      ok: true;
      rows: StoreParsedRow[];
      newCount: number;
      updatedCount: number;
      syncedCount: number;
      ignoredColumns: string[];
      presentFieldKeys: string[];
      absentFieldLabels: string[];
      blankCounts: Array<{ key: string; label: string; count: number }>;
      warnings: StoreValidationError[];
    }
> {
  const fields = await listStoreFields();
  const existing = await existingIdsForFile(input, fields);
  // Which of those the Salla feed already holds — never an error, never
  // overwritten (the feed wins).
  const held =
    existing.size > 0
      ? await connectorHeldOrderIds(await getActiveAccountId(), [...existing])
      : new Set<string>();
  return runStorePipeline({
    content: input.content,
    byteLength: input.byteLength,
    fileName: input.fileName,
    fields,
    existingOrderIds: existing,
    connectorHeldIds: held,
    upsert: input.upsert,
  });
}

/** Gate: uploading needs `store.upload`; upsert additionally needs `upload.upsert`. */
async function gate(upsert: boolean) {
  const me = await requirePermission("store.upload");
  if (upsert && !can(me, "upload.upsert")) {
    throw new Error("You don't have permission to use upsert mode.");
  }
  return me;
}

export async function validateStoreUpload(
  formData: FormData,
): Promise<StoreUploadReport> {
  try {
    const input = await readFile(formData);
    if (!input) return { ok: false, errors: [], warnings: [] };
    await gate(input.upsert);
    const acct = await getActiveAccountId();

    const res = await validate(input);
    if (!res.ok) return { ok: false, errors: res.errors, warnings: res.warnings };
    return {
      ok: true,
      brand: acct,
      summary: {
        total: res.rows.length,
        newCount: res.newCount,
        updatedCount: res.updatedCount,
        syncedCount: res.syncedCount,
        upsert: input.upsert,
        ignoredColumns: res.ignoredColumns,
        absentFieldLabels: res.absentFieldLabels,
        blankCounts: res.blankCounts,
      },
      warnings: res.warnings,
    };
  } catch (err) {
    return {
      ok: false,
      errors: [
        {
          code: "S002",
          severity: "FATAL",
          message: actionError(err, "validateStoreUpload"),
        },
      ],
      warnings: [],
    };
  }
}

export async function commitStoreUpload(
  formData: FormData,
): Promise<StoreCommitResult> {
  try {
    const input = await readFile(formData);
    if (!input) return { ok: false, error: "No file provided." };
    const me = await gate(input.upsert);
    const acct = await getActiveAccountId();
    // Pinned at preview: a brand switched in another tab would file these
    // orders under the OTHER brand (2026-11-01).
    const moved = brandChanged(formData.get("brand"), acct);
    if (moved) return moved;

    const res = await validate(input);
    if (!res.ok) {
      return { ok: false, error: "The file no longer validates.", errors: res.errors };
    }

    const toWrite = (r: StoreParsedRow) => ({
      orderId: r.orderId,
      orderDate: r.orderDate,
      totalAmount: r.totalAmount,
      attributes: r.attributes,
    });
    const inserts = res.rows.filter((r) => !r.isUpdate).map(toWrite);
    const updates = res.rows.filter((r) => r.isUpdate).map(toWrite);

    const { batchId, rowsInserted, rowsUpdated } = await writeStoreBatch({
      accountId: acct,
      fileName: input.fileName,
      uploadedByUserId: me.id,
      upsert: input.upsert,
      inserts,
      updates,
      // Only these fields had a column in the file; everything else keeps its
      // stored value on an upsert update.
      presentFieldKeys: res.presentFieldKeys,
      afterWrite: (tx, written) =>
        notifyRoutes(tx, acct, "store.upload_committed", {
          title: `Store upload: ${int(written.rowsInserted + written.rowsUpdated)} ${
            written.rowsInserted + written.rowsUpdated === 1 ? "order" : "orders"
          }`,
          body: input.fileName,
          href: "/store/uploads",
          actorUserId: me.id,
          entity: { type: "store", id: written.batchId },
        }).then(() => undefined),
    });

    // NO revalidatePath (W2-1): the upload panel navigates to /store/uploads
    // after a commit, and that navigation is the one render (a panel that
    // stays put refreshes itself instead).
    await logAudit({
      action: AUDIT_ACTIONS.STORE_UPLOAD_COMMIT,
      entityType: "store",
      entityId: batchId,
      entityLabel: input.fileName,
      actorUserId: me.id,
      meta: {
        fileName: input.fileName,
        rowsInserted,
        rowsUpdated,
        upsert: input.upsert,
      },
    });

    return {
      ok: true,
      rowsInserted,
      rowsUpdated,
      batchId,
    };
  } catch (err) {
    return { ok: false, error: actionError(err, "commitStoreUpload") };
  }
}

export async function rollbackStoreBatch(
  batchId: unknown,
): Promise<{ ok: boolean; error?: string; removed?: number }> {
  try {
    const me = await requirePermission("upload.rollback");
    const parsed = uuidSchema.safeParse(batchId);
    if (!parsed.success) return { ok: false, error: "Invalid batch id" };
    const acct = await getActiveAccountId();

    const [batch] = await db
      .select({
        id: storeUploadBatches.id,
        fileName: storeUploadBatches.fileName,
        status: storeUploadBatches.status,
        uploadedAt: storeUploadBatches.uploadedAt,
      })
      .from(storeUploadBatches)
      .where(and(eq(storeUploadBatches.accountId, acct), eq(storeUploadBatches.id, parsed.data)))
      .limit(1);
    // The same words as the ads rollback (D30) — they are one action twice.
    if (!batch) return { ok: false, error: "Batch not found." };
    if (batch.status !== "active") return { ok: false, error: "Batch is not active." };
    if (!withinRollbackWindow(batch.uploadedAt)) {
      return {
        ok: false,
        error: `Rollback window (${ROLLBACK_WINDOW_HOURS} h) has elapsed for this batch.`,
      };
    }

    const deleted = await db.transaction(async (tx) => {
      // CLAIM first, inside the transaction (W1-13): two concurrent rollbacks
      // both passed the check above; the loser now matches nothing here.
      const [claimed] = await tx
        .update(storeUploadBatches)
        .set({ status: "rolled_back", rolledBackAt: new Date(), rolledBackByUserId: me.id })
        .where(
          and(
            eq(storeUploadBatches.accountId, acct),
            eq(storeUploadBatches.id, parsed.data),
            eq(storeUploadBatches.status, "active"),
          ),
        )
        .returning({ id: storeUploadBatches.id });
      if (!claimed) return null;
      // An order this batch inserted that the Salla feed has since written
      // is the feed's now: detach it instead of deleting it (the connector
      // would not send it again until its next change).
      await tx
        .update(storeOrders)
        .set({ uploadBatchId: null })
        .where(
          and(
            eq(storeOrders.accountId, acct),
            eq(storeOrders.uploadBatchId, parsed.data),
            isNotNull(storeOrders.connectorUpdatedAt),
          ),
        );
      // Deletes only rows this batch INSERTED — updated rows kept their original
      // batch id, so they survive (updates aren't rollback-able, same as ads).
      // The feed check is repeated here: a webhook that commits between the
      // detach above and this delete would otherwise lose its order — the
      // detach never saw it, and READ COMMITTED lets the delete see it
      // (audit, 2026-12-06).
      const rows = await tx
        .delete(storeOrders)
        .where(
          and(
            eq(storeOrders.accountId, acct),
            eq(storeOrders.uploadBatchId, parsed.data),
            isNull(storeOrders.connectorUpdatedAt),
          ),
        )
        .returning({ id: storeOrders.id });
      // Notify like the ads rollback does (D30) — in the same transaction as
      // the delete, so nobody is told about a rollback that didn't happen.
      await notifyRoutes(tx, acct, "store.upload_rolled_back", {
        title: `Store upload rolled back: ${plural(rows.length, "order")} removed`,
        body: batch.fileName,
        href: "/store/uploads",
        actorUserId: me.id,
        entity: { type: "store", id: parsed.data },
      });
      return rows.length;
    });
    if (deleted === null) return { ok: false, error: "Batch is not active." };

    try {
      revalidatePath("/store/uploads");
      revalidatePath("/store/orders");
    } catch (e) {
      console.warn("revalidatePath after store rollback failed:", e);
    }
    await logAudit({
      action: AUDIT_ACTIONS.STORE_UPLOAD_ROLLBACK,
      entityType: "store",
      entityId: parsed.data,
      entityLabel: batch.fileName,
      actorUserId: me.id,
      meta: { rowsDeleted: deleted },
    });
    return { ok: true, removed: deleted };
  } catch (err) {
    return { ok: false, error: actionError(err, "store_upload") };
  }
}
