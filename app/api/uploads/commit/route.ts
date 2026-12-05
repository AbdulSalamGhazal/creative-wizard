import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { and, eq, inArray, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { can, requirePermission } from "@/lib/auth";
import { authFailureStatus } from "@/lib/route-auth";
import { allowedAccountsForUser } from "@/lib/tenant";
import {
  campaigns,
  creatives,
  landingPages,
  performanceRecords,
  platformEnum,
  uploadBatches,
  uploadValidationSessions,
} from "@/db/schema";
import type { ParsedRow } from "@/csv/pipeline";
import type { BudgetObservationDraft } from "@/csv/budgets";
import { insertBudgetObservations } from "@/db/queries/campaign-budget";
import {
  bulkUpdateMetricValues,
  type PerformanceMetricUpdate,
} from "@/db/queries/performance";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { touchesFromRecords } from "@/lib/audit-touches";
import { stampAgainstActiveRules } from "@/db/queries/exclusion-rules";
import { notifyRoutes } from "@/db/queries/notifications";
import { PLATFORM_LABEL } from "@/lib/palette";
import { int } from "@/lib/format";
import { uploadCommitSchema } from "@/validators/upload";


interface StoredPayload {
  summary: {
    rows: number;
    creatives: number;
    dateRange: { from: string; to: string } | null;
    upsert?: true;
    newRows?: number;
    updatedRows?: number;
    /** SAR rows converted to USD, and the rate (csv/currency.ts). */
    converted?: { from: "SAR"; rate: number; rows: number } | null;
  };
  rows: ParsedRow[];
  /** The budgets to record (csv/budgets.ts); absent on a pre-budget session. */
  budgets?: BudgetObservationDraft[];
  warnings: unknown[];
  /**
   * Upsert only: aligned 1:1 with `rows`. Each entry is the existing
   * performance_records id to UPDATE in place, or null when the row is new
   * (insert). Absent for a plain strict-insert import.
   */
  existingIds?: (number | null)[];
}

const CHUNK_SIZE = 500;

/** A landing page's code changed between validate and this transaction. */
class LandingPagesChangedError extends Error {}
/**
 * An upsert's matched records are fixed at VALIDATE time (`existingIds`). If
 * one is removed before the commit — a rollback, a cleanup — its UPDATE
 * touches nothing and the row is neither updated nor inserted. Thrown inside
 * the transaction so the whole commit (and the token claim) rolls back:
 * all-or-nothing, never a success that silently dropped rows (W1-8).
 */
class RecordsChangedError extends Error {}

/**
 * POST /api/uploads/commit
 *
 * Body: { token }. Looks up the validation session, opens a transaction,
 * inserts an upload_batches row + bulk inserts performance_records, deletes
 * the session, commits. Returns { batchId, rowsImported, rowsUpdated, upsert }.
 *
 * In upsert mode (the session carries `existingIds`) rows that already exist
 * are UPDATEd in place and only the new rows are inserted under a fresh batch
 * — a pure-update upsert creates no batch (batchId null).
 *
 * Status codes:
 *   200 — committed
 *   400 — bad input
 *   401 — not signed in · 403 — signed in without `upload.import`
 *   410 — token absent or expired
 *   422 — payload references creatives, campaigns or landing pages that no
 *         longer exist, or a landing page whose code or product changed
 *         (post-validate edit)
 *   500 — unexpected
 */
export async function POST(request: NextRequest) {
  let user;
  try {
    user = await requirePermission("upload.import");
  } catch (err) {
    // 401 signed out · 403 signed in without the permission (W1-13).
    const status = authFailureStatus(err);
    return NextResponse.json(
      { error: status === 403 ? "Forbidden" : "Unauthorized" },
      { status },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON body" }, { status: 400 });
  }
  const parsed = uploadCommitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Body must be { token: <uuid> }" },
      { status: 400 },
    );
  }
  const { token } = parsed.data;

  try {
  // Lazy cleanup of expired sessions (small sweep, cheap with the expires_at index).
  await db
    .delete(uploadValidationSessions)
    .where(lt(uploadValidationSessions.expiresAt, new Date()));

  const [session] = await db
    .select({
      token: uploadValidationSessions.token,
      accountId: uploadValidationSessions.accountId,
      platform: uploadValidationSessions.platform,
      fileName: uploadValidationSessions.fileName,
      payload: uploadValidationSessions.payload,
      expiresAt: uploadValidationSessions.expiresAt,
    })
    .from(uploadValidationSessions)
    .where(eq(uploadValidationSessions.token, token))
    .limit(1);

  if (!session) {
    return NextResponse.json(
      { error: "Token not found or expired", code: "410" },
      { status: 410 },
    );
  }
  if (session.expiresAt.getTime() < Date.now()) {
    await db
      .delete(uploadValidationSessions)
      .where(eq(uploadValidationSessions.token, token));
    return NextResponse.json(
      { error: "Token expired", code: "410" },
      { status: 410 },
    );
  }

  const payload = session.payload as StoredPayload;
  if (!payload?.rows || payload.rows.length === 0) {
    return NextResponse.json(
      { error: "Payload has no rows to commit." },
      { status: 422 },
    );
  }

  // The session pins the account it was validated under, but a caller could
  // POST someone else's session token: the id is a bearer secret and nothing
  // downstream re-checks WHO is committing. Re-verify membership here, so a
  // restricted user can never write into a brand they don't belong to.
  const allowed = await allowedAccountsForUser(user);
  if (!allowed.some((a) => a.id === session.accountId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Scope every write to the account the session was validated under — NOT the
  // current cookie — so a brand switch between validate and commit can't write
  // this file's rows into a different brand.
  const acct = session.accountId;

  // Transactional commit. The platform vocabulary is derived, never re-listed.
  const platform = session.platform as (typeof platformEnum)[number];

  // Re-resolve creative IDs by name in case the registry shifted between
  // validate and commit. Names that vanished → 422 with a clear pointer.
  const names = [...new Set(payload.rows.map((r) => r.creativeName))];
  const found = await db
    .select({
      id: creatives.id,
      name: creatives.name,
      type: creatives.type,
      productId: creatives.productId,
    })
    .from(creatives)
    .where(and(eq(creatives.accountId, acct), inArray(creatives.name, names)));
  const idByName = new Map(found.map((c) => [c.name, c.id]));
  const typeByName = new Map(found.map((c) => [c.name, c.type]));
  const productByName = new Map(found.map((c) => [c.name, c.productId]));
  const missing = names.filter((n) => !idByName.has(n));
  if (missing.length > 0) {
    return NextResponse.json(
      {
        error: "Some creatives were removed since validation.",
        missing,
      },
      { status: 422 },
    );
  }

  // Resolve campaign_id from the registry (account-scoped). The names were
  // validated as registered at validate-time (E061); re-resolve here in case the
  // registry shifted. A vanished campaign → 422, like the creative case.
  const campaignNames = [...new Set(payload.rows.map((r) => r.campaignName))];
  const campRows = await db
    .select({ id: campaigns.id, name: campaigns.name })
    .from(campaigns)
    .where(
      and(eq(campaigns.accountId, acct), inArray(campaigns.name, campaignNames)),
    );
  const campaignIdByName = new Map(campRows.map((c) => [c.name, c.id]));
  const missingCampaigns = campaignNames.filter(
    (n) => !campaignIdByName.has(n),
  );
  if (missingCampaigns.length > 0) {
    return NextResponse.json(
      {
        error: "Some ad sets were removed since validation.",
        missing: missingCampaigns,
      },
      { status: 422 },
    );
  }

  // Resolve landing_page_id from the registry (account-scoped), the same way.
  // Codes were validated as registered at validate-time (E023); a landing page
  // deleted since (only possible while unused) → 422.
  const landingCodes = [
    ...new Set(
      payload.rows.flatMap((r) => (r.landingCode == null ? [] : [r.landingCode])),
    ),
  ];
  const landingRows = landingCodes.length
    ? await db
        .select({ id: landingPages.id, code: landingPages.code })
        .from(landingPages)
        .where(
          and(
            eq(landingPages.accountId, acct),
            inArray(landingPages.code, landingCodes),
          ),
        )
    : [];
  const landingIdByCode = new Map(landingRows.map((l) => [l.code, l.id]));
  const missingLanding = landingCodes.filter((c) => !landingIdByCode.has(c));
  if (missingLanding.length > 0) {
    return NextResponse.json(
      {
        error: "Some landing pages were removed since validation.",
        missing: missingLanding.map((c) => `@${c}`),
      },
      { status: 422 },
    );
  }

  // Column values for one performance_records row. Identity columns
  // (creative/platform/campaign/date) are added separately for inserts;
  // updates only overwrite these metric columns. Video-funnel metrics apply
  // to video creatives only — NULL for image/slides so they're excluded from
  // hook/hold/complete rates (the metrics filter on `video_views_2s IS NOT NULL`).
  const metricValues = (r: ParsedRow) => {
    const isVideo = typeByName.get(r.creativeName) === "video";
    return {
      spend: r.spend.toString(),
      impressions: r.impressions,
      clicks: r.clicks,
      conversions: r.conversions,
      conversionValue:
        r.conversionValue === null ? null : r.conversionValue.toString(),
      landingPageViews: r.landingPageViews,
      addToCart: r.addToCart,
      addPayment: r.addPayment,
      videoViews2s: isVideo ? r.videoViews2s : null,
      videoViews25: isVideo ? r.videoViews25 : null,
      videoViews50: isVideo ? r.videoViews50 : null,
      videoViews75: isVideo ? r.videoViews75 : null,
      videoViews100: isVideo ? r.videoViews100 : null,
      rawPayload: r.rawPayload,
    };
  };

  // Partition rows into inserts (new) and updates (overwrite existing by id).
  // For a plain import `existingIds` is absent → every row is an insert.
  const existingIds = payload.existingIds;
  const upsert = Array.isArray(existingIds);
  // Committing an upsert session overwrites existing rows — re-check the
  // stricter capability here (a client could POST a session id directly).
  if (upsert && !can(user, "upload.upsert")) {
    return NextResponse.json(
      { error: "You don't have permission to use upsert mode." },
      { status: 403 },
    );
  }
  const insertRows: ParsedRow[] = [];
  const updateRows: { id: number; row: ParsedRow }[] = [];
  if (upsert) {
    payload.rows.forEach((r, i) => {
      const recordId = existingIds![i] ?? null;
      if (recordId === null) insertRows.push(r);
      else updateRows.push({ id: recordId, row: r });
    });
  } else {
    insertRows.push(...payload.rows);
  }

  const result = await db.transaction(async (tx) => {
    // Claim the session token FIRST, atomically: a concurrent double-submit
    // blocks on this row and then finds it already deleted (→ 410) instead of
    // committing the same payload twice. Any failure below rolls the claim
    // back too, so a failed commit stays retryable.
    const claimed = await tx
      .delete(uploadValidationSessions)
      .where(eq(uploadValidationSessions.token, token))
      .returning({ token: uploadValidationSessions.token });
    if (claimed.length === 0) return null;

    // Re-read the landing pages under FOR KEY SHARE before filing rows under
    // them. A code may change only while unused, and the edit action holds
    // FOR UPDATE on the row while it checks — which conflicts with this lock,
    // so the two can't interleave: either the edit lands first and the codes
    // no longer match (throw → the claim rolls back, 422), or this import
    // lands first and the edit then sees the records and refuses.
    // The same lock covers a page's PRODUCT, which may change only while the
    // page is unused: every row's creative must still sell its page's product
    // (E024, checked at validate time against what the page said THEN).
    if (landingIdByCode.size > 0) {
      const live = await tx
        .select({
          id: landingPages.id,
          code: landingPages.code,
          productId: landingPages.productId,
        })
        .from(landingPages)
        .where(
          and(
            eq(landingPages.accountId, acct),
            inArray(landingPages.id, [...landingIdByCode.values()]),
          ),
        )
        .for("key share");
      const codeById = new Map(live.map((l) => [l.id, l.code]));
      for (const [code, id] of landingIdByCode) {
        if (codeById.get(id) !== code) throw new LandingPagesChangedError();
      }
      const pageProductByCode = new Map(live.map((l) => [l.code, l.productId]));
      for (const r of payload.rows) {
        if (r.landingCode == null) continue;
        const pageProduct = pageProductByCode.get(r.landingCode) ?? null;
        if (pageProduct !== null && pageProduct !== productByName.get(r.creativeName)) {
          throw new LandingPagesChangedError();
        }
      }
    }

    // Only open a batch when there are new rows to insert. A pure-update
    // upsert (every row already exists) creates no batch.
    let batchId: string | null = null;
    let inserted = 0;

    if (insertRows.length > 0) {
      const [batch] = await tx
        .insert(uploadBatches)
        .values({
          accountId: acct,
          platform,
          fileName: session.fileName,
          uploadedByUserId: user.id,
          rowsImported: insertRows.length,
        })
        .returning({ id: uploadBatches.id });

      if (!batch) throw new Error("Failed to create upload batch");
      batchId = batch.id;

      const inserts = insertRows.map((r) => ({
        accountId: acct,
        creativeId: idByName.get(r.creativeName)!,
        platform,
        campaignId: campaignIdByName.get(r.campaignName)!,
        // `== null` also covers a session validated before landing codes
        // existed (its rows carry no `landingCode` key at all).
        landingPageId:
          r.landingCode == null ? null : landingIdByCode.get(r.landingCode)!,
        date: r.date,
        ...metricValues(r),
        uploadBatchId: batch.id,
      }));

      for (let i = 0; i < inserts.length; i += CHUNK_SIZE) {
        const chunk = inserts.slice(i, i + CHUNK_SIZE);
        const ret = await tx
          .insert(performanceRecords)
          .values(chunk)
          .returning({ id: performanceRecords.id });
        inserted += ret.length;
      }

      // Exclusion rules: stamp the freshly-inserted rows against every ACTIVE
      // rule, inside this transaction, so covered records land already
      // excluded (source='rule' + rule id). Already-excluded rows are skipped
      // by the engine, and manual exclusions are never overwritten.
      await stampAgainstActiveRules(tx, acct, [
        eq(performanceRecords.uploadBatchId, batch.id),
      ]);
    }

    // Batched in-place update of existing records (full last-value-wins
    // overwrite of the metric columns) — one UPDATE ... FROM (VALUES) per
    // chunk instead of one statement per row. Identity, batch ownership and
    // exclusion flags are left untouched.
    let updated = 0;
    if (updateRows.length > 0) {
      const metricUpdates: PerformanceMetricUpdate[] = updateRows.map(
        ({ id, row }) => ({ id, ...metricValues(row) }),
      );
      for (let i = 0; i < metricUpdates.length; i += CHUNK_SIZE) {
        updated += await bulkUpdateMetricValues(
          tx,
          acct,
          metricUpdates.slice(i, i + CHUNK_SIZE),
        );
      }
      // Every matched record must still be there to update (W1-8).
      if (updated !== metricUpdates.length) throw new RecordsChangedError();

      // Re-stamp the updated rows against active rules too. A row's identity
      // (creative/platform/campaign/date/landing page) can't change on upsert, so this is a
      // safety net rather than a correction path — but it keeps a record that
      // somehow sits inside an active rule's scope from surviving un-excluded.
      const updatedIds = updateRows.map((u) => u.id);
      for (let i = 0; i < updatedIds.length; i += CHUNK_SIZE) {
        await stampAgainstActiveRules(tx, acct, [
          inArray(performanceRecords.id, updatedIds.slice(i, i + CHUNK_SIZE)),
        ]);
      }
    }

    // The file's budgets (2026-12) — in this transaction, through `tx`, tied
    // to the batch so a rollback removes them. A pure-update upsert opens no
    // batch: its budgets are recorded without one. A session validated before
    // budgets existed carries none.
    const budgetsRecorded = await insertBudgetObservations(
      tx,
      acct,
      user.id,
      batchId,
      payload.budgets ?? [],
    );

    // Tell whoever is routed for this event — inside the SAME transaction, so
    // a notification can never describe an import that rolled back.
    if (batchId) {
      await notifyRoutes(tx, acct, "upload.committed", {
        title: `Ads upload: ${int(inserted + updated)} ${
          inserted + updated === 1 ? "row" : "rows"
        } for ${PLATFORM_LABEL[platform]}`,
        body: session.fileName,
        href: "/uploads",
        actorUserId: user.id,
        entity: { type: "upload", id: batchId },
      });
    }

    return { batchId, rowsImported: inserted, rowsUpdated: updated, upsert, budgetsRecorded };
  });

  // The claim found no session row — a concurrent commit already consumed the
  // token (or it never existed). Nothing was written by THIS request.
  if (result === null) {
    return NextResponse.json(
      { error: "Token not found or expired", code: "410" },
      { status: 410 },
    );
  }

  // Refresh dashboard caches. Wrapped in try/catch so a revalidate failure
  // doesn't mask the successful commit.
  try {
    revalidatePath("/");
    revalidatePath("/library");
    revalidatePath("/uploads");
  } catch (err) {
    console.warn("revalidatePath after commit failed:", err);
  }

  await logAudit({
    action: AUDIT_ACTIONS.UPLOAD_COMMIT,
    entityType: "upload",
    entityId: result.batchId,
    entityLabel: session.fileName,
    actorUserId: user.id,
    accountId: acct,
    meta: {
      platform,
      rowsImported: result.rowsImported,
      rowsUpdated: result.rowsUpdated,
      upsert: result.upsert,
      dateRange: payload.summary?.dateRange ?? null,
      creatives: payload.summary?.creatives ?? null,
      budgetsRecorded: result.budgetsRecorded,
      // A past upload keeps the rate it used: the audit names it.
      currency: payload.summary?.converted ?? null,
    },
    // Every row this commit wrote — inserted and updated alike — names its
    // creative, campaign and month (a record's identity can't change on an
    // upsert, so the payload's names ARE the stored ones).
    touches: touchesFromRecords(
      [...insertRows, ...updateRows.map((u) => u.row)].map((r) => ({
        creativeId: idByName.get(r.creativeName)!,
        campaignId: campaignIdByName.get(r.campaignName)!,
        date: r.date,
      })),
      { months: true },
    ),
  });

  return NextResponse.json(result);
  } catch (err) {
    if (err instanceof LandingPagesChangedError) {
      return NextResponse.json(
        { error: "Some landing pages changed since validation. Validate the file again." },
        { status: 422 },
      );
    }
    if (err instanceof RecordsChangedError) {
      return NextResponse.json(
        { error: "Some records changed since validation. Validate the file again." },
        { status: 409 },
      );
    }
    console.error("upload commit failed:", err);
    return NextResponse.json(
      { error: "Something went wrong while importing. No data was committed." },
      { status: 500 },
    );
  }
}
