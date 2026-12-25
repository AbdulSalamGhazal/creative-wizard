import { UPLOADS_GATE } from "@/lib/page-gates";
import { brandRedirect } from "@/lib/brand-redirect";
import Link from "@/components/nav/link";
import { Plus, Upload as UploadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/format";
import { auth, can } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { RollbackButton, RollbackRefused } from "@/components/upload/rollback-button";
import { CleanupTool } from "@/components/cleanup/cleanup-tool";
import {
  listAccountCampaigns,
  listAccountParentCampaigns,
} from "@/db/queries/cleanup";
import { listCreativeOptions } from "@/db/queries/creatives";
import { listAllProductOptions } from "@/db/queries/products";
import { listUploadBatches } from "@/db/queries/uploads";
import { ROLLBACK_WINDOW_HOURS, updateOnly, withinRollbackWindow } from "@/lib/upload-batches";
import { ListHeading } from "@/components/creative/list-heading";
import { BatchHistoryTable } from "@/components/upload/batch-history-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TABLE_KEYS } from "@/lib/table-columns";
import { batchRowsUpdatedSince } from "@/db/queries/performance";
import { PageShell } from "@/components/layout/page-shell";
import { refusePage } from "@/components/layout/access-refused";
import { PageHeader } from "@/components/layout/page-header";

// Always fetch fresh — this page reflects newly-committed batches.
export const dynamic = "force-dynamic";

export const metadata = { title: "Upload ads" };

/**
 * Upload ads (15.2, 2026-12): the history, undo and clean-up, reached from the
 * Upload button on Ads — it left the sidebar. Its old CSV-mapping tab is
 * Ads settings → Column names now; `?tab=mapping` links land there.
 */
export default async function UploadsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const refused = await refusePage("/summary", "Upload ads", UPLOADS_GATE);
  if (refused) return refused;

  const currentUser = await auth();
  const canImport = currentUser ? can(currentUser, "upload.import") : false;
  const canRollback = currentUser ? can(currentUser, "upload.rollback") : false;
  const canCleanup = currentUser ? can(currentUser, "upload.cleanup") : false;

  // The mapping tab moved to Ads settings (15.29): old links follow it.
  const { tab } = await searchParams;
  if (tab === "mapping") return brandRedirect("/ads-settings?tab=columns");

  const acct = await getActiveAccountId();
  const { rows, capped } = await listUploadBatches(50);

  // How many of each rollback-eligible batch's rows a LATER upload has revised.
  // Only batches still inside the window can be rolled back, so only those are
  // worth the count.
  const updatedSinceByBatch = new Map<string, number>(
    await Promise.all(
      rows
        .filter(
          (r) =>
            canRollback &&
            r.status === "active" &&
            withinRollbackWindow(r.uploadedAt),
        )
        .map(
          async (r) =>
            [r.id, await batchRowsUpdatedSince(acct, r.id)] as const,
        ),
    ),
  );

  // Filter options for the cleanup tool (fetched for editors + admins).
  const [cleanupProducts, cleanupCreatives, cleanupCampaigns, cleanupParentCampaigns] =
    canCleanup
      ? await Promise.all([
          listAllProductOptions(),
          listCreativeOptions(),
          listAccountCampaigns(),
          listAccountParentCampaigns(),
        ])
      : [[], [], [], []];

  return (
    <PageShell>
      <PageHeader
        // Reached from the Upload button on Ads (15.1) — it is not in the
        // sidebar, so the way back is named.
        backLink={{ href: "/summary", label: "Back to Ads" }}
        title="Upload ads"
        rightSlot={
          canImport ? (
            <Button asChild>
              <Link href="/uploads/new">
                <Plus className="w-4 h-4" />
                New upload
              </Link>
            </Button>
          ) : undefined
        }
      />

      <BatchHistoryTable
        heading={
          <ListHeading
            title="History"
            // It says "latest" when the list is capped, rather than passing the
            // cap off as the total (C-21).
            count={capped ? `Latest ${rows.length} batches` : plural(rows.length, "batch", "batches")}
          />
        }
        tableKey={TABLE_KEYS.UPLOAD_HISTORY_ADS}
        showPlatform
        // The window rule, as the Status header's ⓘ (R-125) — it used to be a
        // sentence under the table.
        rollbackInfo={
          canRollback || canCleanup
            ? `Roll back any batch within ${ROLLBACK_WINDOW_HOURS} h of upload. Beyond that window, ${canCleanup ? "use the cleanup tool below." : "an admin can remove its records with the cleanup tool."}`
            : undefined
        }
        rows={rows.map((r) => ({
          id: r.id,
          uploadedAt: r.uploadedAt.toISOString(),
          platform: r.platform,
          fileName: r.fileName,
          uploadedBy: r.uploaderName,
          rolledBackAt: r.rolledBackAt?.toISOString() ?? null,
          rolledBackBy: r.rolledBackByName,
          rows: r.rowsImported,
          // null on a batch from before 2026-12: not recorded, so not shown.
          updated: r.rowsUpdated ?? undefined,
          status: r.status,
          rollbackRefused: updateOnly(r),
          rollback:
            canRollback && r.status === "active" && withinRollbackWindow(r.uploadedAt) ? (
              updateOnly(r) ? (
                <RollbackRefused />
              ) : (
              <RollbackButton
                batchId={r.id}
                fileName={r.fileName}
                rowCount={r.rowsImported}
                updatedSince={updatedSinceByBatch.get(r.id) ?? 0}
              />
              )
            ) : null,
        }))}
        empty={
          <EmptyState
            size="lg"
            icon={<UploadIcon className="h-5 w-5" />}
            title="No uploads yet."
            hint="Start with an Instagram or Facebook export, or any of the four supported platforms."
            action={
              canImport ? (
                <Button asChild>
                  <Link href="/uploads/new">Run your first upload</Link>
                </Button>
              ) : undefined
            }
          />
        }
      />

      {canCleanup && (
        <CleanupTool
          products={cleanupProducts}
          creatives={cleanupCreatives}
          campaigns={cleanupCampaigns}
          parentCampaigns={cleanupParentCampaigns}
        />
      )}
    </PageShell>
  );
}
