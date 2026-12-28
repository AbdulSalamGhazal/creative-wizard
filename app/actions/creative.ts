"use server";

import { revalidatePath } from "next/cache";
import { and, count, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import {
  creatives,
  creativePlatformOverrides,
  creativeAngles,
  performanceRecords,
  products,
} from "@/db/schema";
import {
  creativeCreateSchema,
  creativePatchSchema,
  creativeTerminationSchema,
} from "@/validators/creative";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { addedValues, sameMembers, touchesFromRecords } from "@/lib/audit-touches";
import { deleteRulesTargeting } from "@/db/queries/exclusion-rules";
import { getActiveAccountId } from "@/lib/tenant";
import { addToVocabulary } from "@/db/queries/angles";
import { actionError } from "@/lib/action-error";
import { uuidSchema } from "@/validators/shared";

export interface CreativeMutationResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  name?: string;
}

/** Does this product exist AND belong to the given account? */
async function productInAccount(
  productId: string,
  acct: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.accountId, acct), eq(products.id, productId)))
    .limit(1);
  return Boolean(row);
}

export async function createCreative(
  input: unknown,
): Promise<CreativeMutationResult> {
  try {
    const user = await requirePermission("creative.create");
    const parsed = creativeCreateSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? "_";
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return { ok: false, error: "Invalid input", fieldErrors };
    }
    const data = parsed.data;
    const acct = await getActiveAccountId();

    // Name uniqueness pre-check (DB will enforce, but a clean message helps).
    // Names are unique per account, so scope the check.
    const existing = await db
      .select({ id: creatives.id })
      .from(creatives)
      .where(and(eq(creatives.accountId, acct), eq(creatives.name, data.name)))
      .limit(1);
    if (existing.length > 0) {
      return {
        ok: false,
        error: "A creative with that name already exists.",
        fieldErrors: { name: "Already in use" },
      };
    }

    // The product must belong to the active brand — the FK only enforces that
    // the product exists globally, so without this a forged payload (or a stale
    // id) could bind this creative to another brand's product.
    if (!(await productInAccount(data.productId, acct))) {
      return {
        ok: false,
        error: "Unknown product.",
        fieldErrors: { productId: "Invalid product" },
      };
    }

    // One transaction for creative + angles — an angle-insert failure must not
    // leave an orphaned creative behind (same pattern as patchCreative).
    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(creatives)
        .values({
          // `status` is intentionally omitted — the DB column keeps its
          // NOT NULL DEFAULT 'draft', which is now ignored. Status is derived
          // dynamically (see lib/creative-status.ts); new creatives read as "New".
          accountId: acct,
          name: data.name,
          productId: data.productId,
          type: data.type,
          thumbnailUrl: data.thumbnailUrl,
          launchDate: data.launchDate,
          notes: data.notes,
          sourceLink: data.sourceLink ?? null,
          stages: data.stages,
          priority: data.priority ?? null,
          createdByUserId: user.id,
        })
        .returning({ id: creatives.id, name: creatives.name });
      if (!row) throw new Error("Insert failed.");

      let vocabularyAdded: string[] = [];
      if (data.angles.length > 0) {
        await tx
          .insert(creativeAngles)
          .values(data.angles.map((angle) => ({ creativeId: row.id, angle })))
          .onConflictDoNothing();
        // Every assignment is a vocabulary entry (Angles tab, rename/delete
        // cascades) — written in the same transaction, one writer.
        vocabularyAdded = await addToVocabulary(tx, {
          accountId: acct,
          names: data.angles,
          createdByUserId: user.id,
        });
      }
      return { ...row, vocabularyAdded };
    });

    // The caller navigates to the new creative's page, so by W2-1 this action
    // would not revalidate — but the page being left stays in history, and
    // Back returns to it from the router cache, which only a revalidation
    // purges. Without this, Back brought the form back with the suggestion
    // list from BEFORE the create (an angle typed here was missing on the
    // next creative — Mesbah, 2026-10-26) and the Library grid without the
    // new creative. The cost is one extra render of this small form page in
    // the action's response; the documented exception (ui-system.md).
    try {
      revalidatePath("/library/new");
    } catch (err) {
      console.warn("revalidatePath after create failed:", err);
    }

    await logAudit({
      action: AUDIT_ACTIONS.CREATIVE_CREATE,
      entityType: "creative",
      entityId: inserted.id,
      entityLabel: inserted.name,
      actorUserId: user.id,
      meta: {
        productId: data.productId,
        type: data.type,
        angles: data.angles,
        ...(inserted.vocabularyAdded.length > 0
          ? { vocabularyAdded: inserted.vocabularyAdded }
          : {}),
      },
    });

    return { ok: true, name: inserted.name };
  } catch (err) {
    return { ok: false, error: actionError(err, "creative") };
  }
}

/**
 * Set (or clear) the manual per-platform TERMINATION on a creative — the only
 * manual status lever now that the rest of the status is derived. A row in
 * `creative_platform_overrides` marks the creative as Terminated on that
 * platform; deleting it reactivates (the platform falls back to its derived
 * active/pause status). Editor-or-admin only; account-scoped both ways.
 */
export async function setCreativeTermination(
  input: unknown,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const user = await requirePermission("creative.edit");
    const parsed = creativeTerminationSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
      };
    }
    const { creativeId, changes } = parsed.data;
    const acct = await getActiveAccountId();

    // The creative must belong to the active brand (the override FK only
    // enforces global existence — re-validate against the account before write).
    const [target] = await db
      .select({ id: creatives.id, name: creatives.name })
      .from(creatives)
      .where(and(eq(creatives.accountId, acct), eq(creatives.id, creativeId)))
      .limit(1);
    if (!target) return { ok: false, error: "Creative not found." };

    // Every platform the dialog changed, in ONE transaction — all or nothing —
    // and so ONE revalidation and one page render per user action (W2-1 rule).
    await db.transaction(async (tx) => {
      for (const { platform, terminated } of changes) {
        if (terminated) {
          await tx
            .insert(creativePlatformOverrides)
            .values({ accountId: acct, creativeId, platform, terminatedByUserId: user.id })
            .onConflictDoNothing();
        } else {
          await tx
            .delete(creativePlatformOverrides)
            .where(
              and(
                eq(creativePlatformOverrides.accountId, acct),
                eq(creativePlatformOverrides.creativeId, creativeId),
                eq(creativePlatformOverrides.platform, platform),
              ),
            );
        }
      }
    });

    try {
      revalidatePath("/library");
      revalidatePath(`/library/${encodeURIComponent(target.name)}`);
    } catch (err) {
      console.warn("revalidatePath after termination change failed:", err);
    }

    // One audit row per platform, as before — the feed reads them one by one.
    for (const termination of changes) {
      await logAudit({
        action: AUDIT_ACTIONS.CREATIVE_UPDATE,
        entityType: "creative",
        entityId: target.id,
        entityLabel: target.name,
        actorUserId: user.id,
        meta: { termination },
      });
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: actionError(err, "creative"),
    };
  }
}

/**
 * Inline edit from the creative detail page — the single save path for every
 * editable field (name / product / type / thumbnail / launch date / priority /
 * stage / angles / notes / source link).
 * Status is NOT here — it's derived dynamically, with per-platform termination
 * as the only manual lever (see setCreativeTermination). Every field is
 * optional; only the fields actually present in the payload are written. Angles, when provided, replace the whole set (wipe +
 * reinsert in one transaction). Renaming is validated for uniqueness, exactly
 * like the old full-edit form — the detail page now edits everything in place,
 * so there is no separate `/edit` route.
 *
 * Notes and the source link ride this save too (2026-12-28, manual save):
 * the page has ONE Save, so it is one action and one write. Absent = untouched.
 */

export async function patchCreative(
  input: unknown,
): Promise<CreativeMutationResult> {
  try {
    const user = await requirePermission("creative.edit");
    const parsed = creativePatchSchema.safeParse(input);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0]?.toString() ?? "_";
        if (!fieldErrors[key]) fieldErrors[key] = issue.message;
      }
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid input",
        fieldErrors,
      };
    }
    const data = parsed.data;
    const acct = await getActiveAccountId();

    const [oldRow] = await db
      .select({
        name: creatives.name,
        productId: creatives.productId,
        type: creatives.type,
        thumbnailUrl: creatives.thumbnailUrl,
        launchDate: creatives.launchDate,
        priority: creatives.priority,
        stages: creatives.stages,
        notes: creatives.notes,
        sourceLink: creatives.sourceLink,
      })
      .from(creatives)
      .where(and(eq(creatives.accountId, acct), eq(creatives.id, data.id)))
      .limit(1);
    if (!oldRow) return { ok: false, error: "Creative not found." };

    // Name uniqueness — only when actually renaming (scoped to this account).
    if (data.name !== undefined && data.name !== oldRow.name) {
      const [collision] = await db
        .select({ id: creatives.id })
        .from(creatives)
        .where(
          and(
            eq(creatives.accountId, acct),
            eq(creatives.name, data.name),
            ne(creatives.id, data.id),
          ),
        )
        .limit(1);
      if (collision) {
        return {
          ok: false,
          error: "A creative with that name already exists.",
          fieldErrors: { name: "Already in use" },
        };
      }
    }

    // Re-parenting to a product? It must belong to the active brand (the FK is
    // global, so this is the only thing stopping a cross-tenant re-parent).
    if (
      data.productId !== undefined &&
      data.productId !== oldRow.productId &&
      !(await productInAccount(data.productId, acct))
    ) {
      return {
        ok: false,
        error: "Unknown product.",
        fieldErrors: { productId: "Invalid product" },
      };
    }

    // Build a set clause from only the provided scalar fields.
    const set: Partial<typeof creatives.$inferInsert> = { updatedAt: new Date() };
    if (data.name !== undefined) set.name = data.name;
    if (data.productId !== undefined) set.productId = data.productId;
    if (data.type !== undefined) set.type = data.type;
    if (data.thumbnailUrl !== undefined) set.thumbnailUrl = data.thumbnailUrl;
    if (data.launchDate !== undefined) set.launchDate = data.launchDate;
    if (data.priority !== undefined) set.priority = data.priority;
    if (data.stages !== undefined) set.stages = data.stages;
    if (data.notes !== undefined) set.notes = data.notes;
    if (data.sourceLink !== undefined) set.sourceLink = data.sourceLink;
    const hasScalarChange = Object.keys(set).length > 1; // more than updatedAt

    const { vocabularyAdded, anglesBefore } = await db.transaction(async (tx) => {
      // The set being replaced, read before the wipe — the audit names the
      // angles added and removed, not just the new count.
      const anglesBefore =
        data.angles === undefined
          ? []
          : (
              await tx
                .select({ angle: creativeAngles.angle })
                .from(creativeAngles)
                .where(eq(creativeAngles.creativeId, data.id))
            ).map((r) => r.angle);
      if (hasScalarChange) {
        await tx
          .update(creatives)
          .set(set)
          .where(and(eq(creatives.accountId, acct), eq(creatives.id, data.id)));
      }
      let added: string[] = [];
      if (data.angles !== undefined) {
        await tx.delete(creativeAngles).where(eq(creativeAngles.creativeId, data.id));
        if (data.angles.length > 0) {
          await tx
            .insert(creativeAngles)
            .values(data.angles.map((angle) => ({ creativeId: data.id, angle })))
            .onConflictDoNothing();
          // Every assignment is a vocabulary entry — same transaction, one
          // writer (db/queries/angles.ts).
          added = await addToVocabulary(tx, {
            accountId: acct,
            names: data.angles,
            createdByUserId: user.id,
          });
        }
      }
      return { vocabularyAdded: added, anglesBefore };
    });

    const newName = data.name ?? oldRow.name;
    // ONE render (W2-1). Unrenamed, the caller stays on the page and this
    // revalidation IS its re-render (it ships in the response — the caller
    // doesn't refresh). Renamed, the caller follows the new URL and that
    // navigation is the render: revalidating would re-render the OLD URL,
    // which now 404s.
    const renamed = newName !== oldRow.name;
    if (!renamed) {
      try {
        revalidatePath(`/library/${encodeURIComponent(oldRow.name)}`);
      } catch (err) {
        console.warn("revalidatePath after patch failed:", err);
      }
    }

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (data.name !== undefined && oldRow.name !== data.name) {
      changes.name = { from: oldRow.name, to: data.name };
    }
    if (data.productId !== undefined && oldRow.productId !== data.productId) {
      changes.productId = { from: oldRow.productId, to: data.productId };
    }
    if (data.type !== undefined && oldRow.type !== data.type) {
      changes.type = { from: oldRow.type, to: data.type };
    }
    if (data.thumbnailUrl !== undefined && oldRow.thumbnailUrl !== data.thumbnailUrl) {
      changes.thumbnailUrl = {
        from: Boolean(oldRow.thumbnailUrl),
        to: Boolean(data.thumbnailUrl),
      };
    }
    if (data.launchDate !== undefined && oldRow.launchDate !== data.launchDate) {
      changes.launchDate = { from: oldRow.launchDate, to: data.launchDate };
    }
    if (data.priority !== undefined && oldRow.priority !== data.priority) {
      changes.priority = { from: oldRow.priority, to: data.priority };
    }
    if (data.stages !== undefined && !sameMembers(oldRow.stages, data.stages)) {
      changes.stages = { from: oldRow.stages, to: data.stages };
    }
    // Notes and the link are logged by shape, never by content (as their own
    // audit actions did before they joined this save).
    if (data.notes !== undefined && (oldRow.notes ?? null) !== data.notes) {
      changes.notes = { from: oldRow.notes?.length ?? 0, to: data.notes?.length ?? 0 };
    }
    if (data.sourceLink !== undefined && (oldRow.sourceLink ?? null) !== data.sourceLink) {
      changes.sourceLink = { from: Boolean(oldRow.sourceLink), to: Boolean(data.sourceLink) };
    }
    const anglesAdded = data.angles === undefined ? [] : addedValues(anglesBefore, data.angles);
    const anglesRemoved = data.angles === undefined ? [] : addedValues(data.angles, anglesBefore);

    await logAudit({
      action: AUDIT_ACTIONS.CREATIVE_UPDATE,
      entityType: "creative",
      entityId: data.id,
      entityLabel: newName,
      actorUserId: user.id,
      meta: {
        changes,
        ...(data.angles !== undefined ? { anglesCount: data.angles.length } : {}),
        ...(anglesAdded.length > 0 ? { anglesAdded } : {}),
        ...(anglesRemoved.length > 0 ? { anglesRemoved } : {}),
        ...(vocabularyAdded.length > 0 ? { vocabularyAdded } : {}),
        inline: true,
      },
    });

    return { ok: true, name: newName };
  } catch (err) {
    return {
      ok: false,
      error: actionError(err, "creative"),
    };
  }
}

/**
 * Hard-delete a creative and everything attached to it. `performance_records`
 * is FK'd to exactly one creative with NO `ON DELETE CASCADE`, so those rows
 * are removed explicitly first (inside the transaction); `creative_angles`
 * cascades. The audit row survives (it stores a label, not an FK), so the
 * deletion stays visible in the activity feed.
 *
 * This is a sanctioned hard-delete exit path for `performance_records` (added
 * at the user's request), alongside batch-rollback and the cleanup tool. The
 * records belong solely to this creative, so removing it cannot affect any
 * other creative's data. Editor-or-admin only.
 */
export async function deleteCreative(
  creativeId: string,
): Promise<{ ok: boolean; error?: string; recordsDeleted?: number }> {
  try {
    const user = await requirePermission("creative.delete");
    if (!uuidSchema.safeParse(creativeId).success) {
      return { ok: false, error: "Invalid creative id." };
    }
    const acct = await getActiveAccountId();

    const [target] = await db
      .select({ id: creatives.id, name: creatives.name })
      .from(creatives)
      .where(and(eq(creatives.accountId, acct), eq(creatives.id, creativeId)))
      .limit(1);
    if (!target) return { ok: false, error: "Creative not found." };

    const recordsDeleted = await db.transaction(async (tx) => {
      const countRows = await tx
        .select({ value: count() })
        .from(performanceRecords)
        .where(eq(performanceRecords.creativeId, creativeId));
      const n = countRows[0]?.value ?? 0;
      // RETURNING names the campaigns that lost records and the months whose
      // actuals moved — the audit's links, captured as the rows go.
      const removed = await tx
        .delete(performanceRecords)
        .where(eq(performanceRecords.creativeId, creativeId))
        .returning({
          creativeId: performanceRecords.creativeId,
          campaignId: performanceRecords.campaignId,
          date: performanceRecords.date,
        });
      // Exclusion rules targeting this creative go with it (their flagged rows
      // were just deleted, so nothing references the rule anymore).
      await deleteRulesTargeting(tx, acct, { creativeId });
      // creative_angles cascade on this delete.
      await tx.delete(creatives).where(eq(creatives.id, creativeId));
      return { n, touches: touchesFromRecords(removed, { months: true }) };
    });

    // NO revalidatePath (W2-1): the caller navigates to /library, and that
    // navigation is the one render. A revalidation here would re-render the
    // page being left — here, a creative that no longer exists and ship it in this response, for nothing.

    await logAudit({
      action: AUDIT_ACTIONS.CREATIVE_DELETE,
      entityType: "creative",
      entityId: target.id,
      entityLabel: target.name,
      actorUserId: user.id,
      meta: { recordsDeleted: recordsDeleted.n },
      touches: recordsDeleted.touches,
    });

    return { ok: true, recordsDeleted: recordsDeleted.n };
  } catch (err) {
    return {
      ok: false,
      error: actionError(err, "creative"),
    };
  }
}
