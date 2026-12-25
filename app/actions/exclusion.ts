"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, ne, or } from "drizzle-orm";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { creatives, performanceRecords } from "@/db/schema";
import { excludeSchema, recordIdSchema } from "@/validators/exclusion";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { getActiveAccountId } from "@/lib/tenant";
import { ruleDescriptor } from "@/lib/exclusion-rules";
import { actionError } from "@/lib/action-error";
import { touchesFromRecords } from "@/lib/audit-touches";
import { ruleExcludingRecord, stampAgainstActiveRules } from "@/db/queries/exclusion-rules";


export interface ActionResult {
  ok: boolean;
  error?: string;
  /**
   * Re-include only: an active rule also covers the record, so it stays
   * excluded under that rule (audit, 2026-12-05) — the rule, worded.
   */
  stillExcludedBy?: string;
}

/**
 * Flag a performance record as excluded from aggregates.
 * PRD §5.5: reason required, max 200 chars. Admin or Editor only.
 */
export async function excludeRecord(
  recordId: number,
  reason: string,
): Promise<ActionResult> {
  try {
    const user = await requirePermission("record.exclude");
    const id = recordIdSchema.parse(recordId);
    const parsed = excludeSchema.parse({ reason });
    const acct = await getActiveAccountId();

    // Guard the already-excluded case (manual re-exclude would silently
    // overwrite provenance — a rule row would flip to 'manual' and detach
    // from its rule, breaking unapply).
    const [current] = await db
      .select({ excluded: performanceRecords.excludedFromAggregates })
      .from(performanceRecords)
      .where(
        and(
          eq(performanceRecords.accountId, acct),
          eq(performanceRecords.id, id),
        ),
      )
      .limit(1);
    if (!current) return { ok: false, error: "Record not found" };
    if (current.excluded) return { ok: false, error: "Already excluded." };

    const [updated] = await db
      .update(performanceRecords)
      .set({
        excludedFromAggregates: true,
        excludedSource: "manual",
        excludedRuleId: null,
        excludedReason: parsed.reason,
        excludedByUserId: user.id,
        excludedAt: new Date(),
      })
      .where(
        and(
          eq(performanceRecords.accountId, acct),
          eq(performanceRecords.id, id),
          // The check above ran outside this statement: a rule stamping the
          // row in between must keep it — a manual write would flip it to
          // 'manual' and detach it from its rule (2026-10-31).
          eq(performanceRecords.excludedFromAggregates, false),
        ),
      )
      .returning({
        creativeId: performanceRecords.creativeId,
        campaignId: performanceRecords.campaignId,
        date: performanceRecords.date,
        platform: performanceRecords.platform,
      });

    if (!updated) {
      return { ok: false, error: "Already excluded." };
    }

    const creativeName = await revalidateAffectedPaths(updated.creativeId);
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_EXCLUDE,
      entityType: "exclusion",
      entityId: String(id),
      entityLabel: creativeName ?? null,
      actorUserId: user.id,
      meta: {
        creativeId: updated.creativeId,
        campaignId: updated.campaignId,
        date: updated.date,
        platform: updated.platform,
        reason: parsed.reason,
      },
      // Exclusions don't move Budget's actuals — no month (lib/audit-touches).
      touches: touchesFromRecords([updated], { months: false }),
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/** Clear the exclusion flag on a record. Preserves no history in v1. */
export async function includeRecord(recordId: number): Promise<ActionResult> {
  try {
    const user = await requirePermission("record.exclude");
    const id = recordIdSchema.parse(recordId);
    const acct = await getActiveAccountId();

    // A rule-excluded record can't be manually un-excluded — the rule would
    // just be out of sync with its rows. Point at the rule instead.
    const blockingRule = await ruleExcludingRecord(id);
    if (blockingRule) {
      const label = ruleDescriptor(
        {
          kind: blockingRule.kind,
          objective: blockingRule.objective,
          campaignId: null,
          creativeId: null,
        },
        blockingRule.targetLabel,
      );
      return {
        ok: false,
        error: `Excluded by rule «${label}» — deactivate the rule in Ads settings → Exclusions.`,
      };
    }

    // Clearing the manual flag, then handing the row to any ACTIVE rule that
    // covers it (the first, as a sweep would) — in one transaction, so the
    // record never sits in totals until some later sweep silently takes it
    // back (audit, 2026-12-05). `acct` was resolved before: nothing here
    // reads through `db`.
    const result = await db.transaction(async (tx) => {
      const [cleared] = await tx
        .update(performanceRecords)
        .set({
          excludedFromAggregates: false,
          excludedSource: null,
          excludedRuleId: null,
          excludedReason: null,
          excludedByUserId: null,
          excludedAt: null,
        })
        .where(
          and(
            eq(performanceRecords.accountId, acct),
            eq(performanceRecords.id, id),
            // Never a rule's row, even one a rule stamped after the check above.
            or(
              isNull(performanceRecords.excludedSource),
              ne(performanceRecords.excludedSource, "rule"),
            ),
          ),
        )
        .returning({
          creativeId: performanceRecords.creativeId,
          campaignId: performanceRecords.campaignId,
          date: performanceRecords.date,
          platform: performanceRecords.platform,
        });
      if (!cleared) return null;
      const handedOver = await stampAgainstActiveRules(tx, acct, [eq(performanceRecords.id, id)]);
      return { cleared, handedOver: handedOver > 0 };
    });

    if (!result) {
      return { ok: false, error: "Record not found" };
    }
    const updated = result.cleared;
    const rule = result.handedOver ? await ruleExcludingRecord(id) : null;
    const stillExcludedBy = rule
      ? ruleDescriptor(
          { kind: rule.kind, objective: rule.objective, campaignId: null, creativeId: null },
          rule.targetLabel,
        )
      : undefined;

    const creativeName = await revalidateAffectedPaths(updated.creativeId);
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_INCLUDE,
      entityType: "exclusion",
      entityId: String(id),
      entityLabel: creativeName ?? null,
      actorUserId: user.id,
      meta: {
        creativeId: updated.creativeId,
        campaignId: updated.campaignId,
        date: updated.date,
        platform: updated.platform,
        ...(rule ? { handedToRuleId: rule.id } : {}),
      },
      touches: touchesFromRecords([updated], { months: false }),
    });
    return stillExcludedBy ? { ok: true, stillExcludedBy } : { ok: true };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

async function revalidateAffectedPaths(creativeId: string): Promise<string | null> {
  // Bump every page whose KPIs include this record. Swallow errors so a
  // revalidate failure (e.g. test harness without a request context) doesn't
  // mask a successful DB write. Returns the creative name so the caller can
  // use it as the audit entity label without re-querying.
  try {
    revalidatePath("/");
    revalidatePath("/overview");
    revalidatePath("/library");
    const [c] = await db
      .select({ name: creatives.name })
      .from(creatives)
      .where(eq(creatives.id, creativeId))
      .limit(1);
    if (c) {
      revalidatePath(`/library/${encodeURIComponent(c.name)}`);
      return c.name;
    }
    return null;
  } catch (err) {
    console.warn("revalidatePath failed; DB write already succeeded:", err);
    return null;
  }
}

/**
 * The house sanitizer (lib/action-error.ts): a permission denial passes
 * through, everything else is generalized and logged. This used to forward
 * `err.message` — raw Postgres text — to the user (W1-13).
 */
function errMsg(err: unknown): string {
  return actionError(err, "exclusion");
}
