/**
 * Upload-batch facts shared by BOTH upload histories (ads `/uploads`, Store
 * `/store/uploads`), their rollback actions and their rollback buttons — a
 * plain module so a server action, a server page and a client table read the
 * same values (W3-3/W3-7: the window was defined five times, and the ads
 * history printed the stored `rolled_back` identifier).
 */

/** How long after upload a batch can still be rolled back. */
export const ROLLBACK_WINDOW_HOURS = 24;
export const ROLLBACK_WINDOW_MS = ROLLBACK_WINDOW_HOURS * 60 * 60 * 1000;

/** True while a batch uploaded at `uploadedAt` is inside the rollback window.
 *  The server action and the UI's "eligible" check both call this. */
export function withinRollbackWindow(
  uploadedAt: Date | string,
  now: number = Date.now(),
): boolean {
  const at = typeof uploadedAt === "string" ? Date.parse(uploadedAt) : uploadedAt.getTime();
  return now - at <= ROLLBACK_WINDOW_MS;
}

/** A batch status in the product's words — never the stored identifier
 *  (the ads history printed `rolled_back`; the Store history's wording won). */
/**
 * An upload that only UPDATED rows already there (Ads list 15.20): it has a
 * history line but no rows of its own, so there is nothing to roll back.
 */
export function updateOnly(b: { rowsImported: number; rowsUpdated: number | null }): boolean {
  return b.rowsImported === 0 && (b.rowsUpdated ?? 0) > 0;
}

export function batchStatusLabel(status: string): string {
  const words = status.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
