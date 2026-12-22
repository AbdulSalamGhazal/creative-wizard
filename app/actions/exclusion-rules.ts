"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { campaigns, creatives, exclusionRules, parentCampaigns } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { notifyRoutes } from "@/db/queries/notifications";
import { CAMPAIGN_OBJECTIVES } from "@/lib/campaign";
import {
  ruleDescriptor,
  ruleTitleDescriptor,
  validateRuleTarget,
  type ExclusionRuleTarget,
} from "@/lib/exclusion-rules";
import {
  applyRule,
  unapplyRule,
  resweepActiveRules,
  previewRuleApply,
  previewRuleUnapply,
  getRule,
  ruleExcludedCount,
  type RuleImpactPreview,
} from "@/db/queries/exclusion-rules";
import { actionError, isUniqueViolation } from "@/lib/action-error";
import { TouchCollector, mergeTouches, type AuditTouches } from "@/lib/audit-touches";
import {
  exclusionRuleCreateSchema,
  exclusionRuleTargetSchema,
  exclusionRuleToggleSchema,
  exclusionRuleUpdateSchema,
} from "@/validators/exclusion";
import { uuidSchema } from "@/validators/shared";

/**
 * Exclusion-rule mutations. Reuses `record.exclude` (a rule is bulk exclusion),
 * with guardrails: every mutation is preview-then-confirm in the UI, all
 * transactional, all audited with the counts the engine ACTUALLY flipped.
 */

export interface RulePreviewResult {
  ok: boolean;
  error?: string;
  preview?: RuleImpactPreview;
}

export interface RuleMutationResult {
  ok: boolean;
  error?: string;
  /** Rows the engine actually flipped (excluded or restored). */
  affected?: number;
}

/** Resolve + ownership-check the target's display name (account-scoped). */
async function resolveTargetLabel(
  t: ExclusionRuleTarget,
  acct: string,
): Promise<{ ok: true; label: string | null } | { ok: false; error: string }> {
  if (t.kind === "campaign" && t.campaignId) {
    const [c] = await db
      .select({ name: campaigns.name })
      .from(campaigns)
      .where(and(eq(campaigns.accountId, acct), eq(campaigns.id, t.campaignId)))
      .limit(1);
    return c ? { ok: true, label: c.name } : { ok: false, error: "Ad set not found." };
  }
  // A whole CAMPAIGN — the same ownership check: an id from another brand is
  // simply not found.
  if (t.kind === "parent_campaign" && t.parentCampaignId) {
    const [c] = await db
      .select({ name: parentCampaigns.name })
      .from(parentCampaigns)
      .where(and(eq(parentCampaigns.accountId, acct), eq(parentCampaigns.id, t.parentCampaignId)))
      .limit(1);
    return c ? { ok: true, label: c.name } : { ok: false, error: "Campaign not found." };
  }
  if (t.kind === "creative" && t.creativeId) {
    const [c] = await db
      .select({ name: creatives.name })
      .from(creatives)
      .where(and(eq(creatives.accountId, acct), eq(creatives.id, t.creativeId)))
      .limit(1);
    return c ? { ok: true, label: c.name } : { ok: false, error: "Creative not found." };
  }
  return { ok: true, label: null };
}

/** Server-computed impact for the create/activate confirm dialog. Read-only. */
export async function previewExclusionRule(input: unknown): Promise<RulePreviewResult> {
  try {
    await requirePermission("record.exclude");
    const parsed = exclusionRuleTargetSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid rule target." };
    const targetErr = validateRuleTarget(parsed.data);
    if (targetErr) return { ok: false, error: targetErr };
    return { ok: true, preview: await previewRuleApply(parsed.data) };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function createExclusionRule(input: unknown): Promise<RuleMutationResult> {
  try {
    const user = await requirePermission("record.exclude");
    const parsed = exclusionRuleCreateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid rule." };
    const { target, note } = parsed.data;
    const targetErr = validateRuleTarget(target);
    if (targetErr) return { ok: false, error: targetErr };
    const acct = await getActiveAccountId();

    const resolved = await resolveTargetLabel(target, acct);
    if (!resolved.ok) return { ok: false, error: resolved.error };

    // The records the sweep flips, collected inside the transaction — their
    // creatives and campaigns are what this rule touched (the audit's links).
    const touched = new TouchCollector();
    const { ruleId, affected } = await db.transaction(async (tx) => {
      const [rule] = await tx
        .insert(exclusionRules)
        .values({
          accountId: acct,
          kind: target.kind,
          // Narrow back to the enum — the zod schema already validated it.
          objective: target.objective as (typeof CAMPAIGN_OBJECTIVES)[number] | null,
          campaignId: target.campaignId,
          creativeId: target.creativeId,
          parentCampaignId: target.parentCampaignId ?? null,
          note: note || null,
          createdByUserId: user.id,
        })
        .returning({ id: exclusionRules.id });
      const flipped = await applyRule(tx, { ...target, id: rule!.id }, acct, [], touched);
      // Same transaction as the rule and its first sweep.
      await notifyRoutes(tx, acct, "exclusion.rule_created", {
        title: `Exclusion rule added: ${ruleTitleDescriptor(target, resolved.label)}`,
        body: `${flipped} ${flipped === 1 ? "record" : "records"} excluded from aggregates.`,
        href: "/ads-settings?tab=exclusions",
        actorUserId: user.id,
        entity: { type: "exclusion", id: rule!.id },
      });
      return { ruleId: rule!.id, affected: flipped };
    });

    revalidateEverything();
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_RULE_CREATE,
      entityType: "exclusion",
      entityId: ruleId,
      entityLabel: ruleDescriptor(target, resolved.label),
      actorUserId: user.id,
      meta: { ...target, note: note || null, excluded: affected },
      touches: mergeTouches(targetTouches(target), touched.touches()),
    });
    return { ok: true, affected };
  } catch (err) {
    // Test the RAW error: `errMsg` generalizes driver text, so matching its
    // output never found the unique violation and the friendly message was
    // dead code ("Something went wrong" instead — W1-13).
    if (isUniqueViolation(err)) {
      return { ok: false, error: "A rule for that target already exists." };
    }
    return { ok: false, error: errMsg(err) };
  }
}

export async function toggleExclusionRule(input: unknown): Promise<RuleMutationResult> {
  try {
    const user = await requirePermission("record.exclude");
    const parsed = exclusionRuleToggleSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input." };
    const { id, active } = parsed.data;
    const acct = await getActiveAccountId();
    const rule = await getRule(id);
    if (!rule) return { ok: false, error: "Rule not found." };
    if (rule.active === active) return { ok: true, affected: 0 };

    // Resolved ONCE, before the transaction: the notification and the audit
    // row want the same label, and it is a read the transaction doesn't need.
    const resolved = await resolveTargetLabel(rule, acct);
    const descriptor = ruleDescriptor(rule, resolved.ok ? resolved.label : null);

    const touched = new TouchCollector();
    const affected = await db.transaction(async (tx) => {
      await tx
        .update(exclusionRules)
        .set({ active })
        .where(and(eq(exclusionRules.accountId, acct), eq(exclusionRules.id, id)));
      if (active) return applyRule(tx, rule, acct, [], touched);
      const restored = await unapplyRule(tx, id, acct, touched);
      // Rows also covered by another active rule get re-stamped, not released.
      const restamped = await resweepActiveRules(tx, acct, touched);
      const released = restored - restamped;
      // Only DEACTIVATION is an event: switching a rule back on is the
      // ordinary state, switching it off silently changes every aggregate.
      await notifyRoutes(tx, acct, "exclusion.rule_deactivated", {
        title: `Exclusion rule switched off: ${ruleTitleDescriptor(
          rule,
          resolved.ok ? resolved.label : null,
        )}`,
        body: `${released} ${released === 1 ? "record is" : "records are"} back in aggregates.`,
        href: "/ads-settings?tab=exclusions",
        actorUserId: user.id,
        entity: { type: "exclusion", id },
      });
      return released;
    });

    revalidateEverything();
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_RULE_TOGGLE,
      entityType: "exclusion",
      entityId: id,
      entityLabel: descriptor,
      actorUserId: user.id,
      meta: { active, affected },
      touches: mergeTouches(targetTouches(rule), touched.touches()),
    });
    return { ok: true, affected };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

export async function deleteExclusionRule(input: unknown): Promise<RuleMutationResult> {
  try {
    const user = await requirePermission("record.exclude");
    const parsed = uuidSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid rule id." };
    const acct = await getActiveAccountId();
    const rule = await getRule(parsed.data);
    if (!rule) return { ok: false, error: "Rule not found." };

    // Collected BEFORE the rule row goes: the un-apply names the records it
    // releases, so the deletion still says which creatives it changed.
    const touched = new TouchCollector();
    const affected = await db.transaction(async (tx) => {
      const restored = await unapplyRule(tx, rule.id, acct, touched);
      await tx
        .delete(exclusionRules)
        .where(and(eq(exclusionRules.accountId, acct), eq(exclusionRules.id, rule.id)));
      // Rows also covered by another active rule get re-stamped, not released.
      const restamped = await resweepActiveRules(tx, acct, touched);
      return restored - restamped;
    });

    revalidateEverything();
    const resolved = await resolveTargetLabel(rule, acct);
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_RULE_DELETE,
      entityType: "exclusion",
      entityId: rule.id,
      entityLabel: ruleDescriptor(rule, resolved.ok ? resolved.label : null),
      actorUserId: user.id,
      // The rule's TARGET, which the deleted row no longer holds (2026-11).
      meta: {
        restored: affected,
        kind: rule.kind,
        objective: rule.objective,
        campaignId: rule.campaignId,
        creativeId: rule.creativeId,
        parentCampaignId: rule.parentCampaignId,
      },
      touches: mergeTouches(targetTouches(rule), touched.touches()),
    });
    return { ok: true, affected };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/** True when two targets cover the same thing. */
function sameTarget(a: ExclusionRuleTarget, b: ExclusionRuleTarget): boolean {
  return (
    a.kind === b.kind &&
    (a.objective ?? null) === (b.objective ?? null) &&
    (a.campaignId ?? null) === (b.campaignId ?? null) &&
    (a.creativeId ?? null) === (b.creativeId ?? null) &&
    (a.parentCampaignId ?? null) === (b.parentCampaignId ?? null)
  );
}

/**
 * Edit a rule (Ads list 16.11): its note, or what it covers. A new target is
 * the old one un-applied and the new one swept, in ONE transaction — through
 * the same engine as create, deactivate and delete, so a manual exclusion is
 * never touched and a row another rule covers is re-stamped, not released.
 * An inactive rule just takes the new target; it applies when switched on.
 * Returns `affected` = the records the rule excludes afterwards.
 */
export async function updateExclusionRule(input: unknown): Promise<RuleMutationResult> {
  try {
    const user = await requirePermission("record.exclude");
    const parsed = exclusionRuleUpdateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid rule." };
    const { id, target, note } = parsed.data;
    const targetErr = validateRuleTarget(target);
    if (targetErr) return { ok: false, error: targetErr };
    const acct = await getActiveAccountId();
    const rule = await getRule(id);
    if (!rule) return { ok: false, error: "Rule not found." };

    const resolved = await resolveTargetLabel(target, acct);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const targetChanged = !sameTarget(rule, target);

    const touched = new TouchCollector();
    const affected = await db.transaction(async (tx) => {
      if (targetChanged && rule.active) await unapplyRule(tx, id, acct, touched);
      await tx
        .update(exclusionRules)
        .set({
          kind: target.kind,
          objective: target.objective as (typeof CAMPAIGN_OBJECTIVES)[number] | null,
          campaignId: target.campaignId,
          creativeId: target.creativeId,
          parentCampaignId: target.parentCampaignId ?? null,
          note: note || null,
        })
        .where(and(eq(exclusionRules.accountId, acct), eq(exclusionRules.id, id)));
      // Every active rule, this one with its new target, sweeps what it
      // covers: the new target's rows land here, and the old target's rows
      // another rule still covers go back to that rule.
      if (targetChanged && rule.active) await resweepActiveRules(tx, acct, touched);
      return ruleExcludedCount(tx, id, acct);
    });

    revalidateEverything();
    await logAudit({
      action: AUDIT_ACTIONS.EXCLUSION_RULE_UPDATE,
      entityType: "exclusion",
      entityId: id,
      entityLabel: ruleDescriptor(target, resolved.label),
      actorUserId: user.id,
      meta: { ...target, note: note || null, targetChanged, excluded: affected },
      touches: mergeTouches(targetTouches(rule), targetTouches(target), touched.touches()),
    });
    return { ok: true, affected };
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { ok: false, error: "A rule for that target already exists." };
    }
    return { ok: false, error: errMsg(err) };
  }
}

/** Server-computed impact for the deactivate/delete confirm dialog. */
export async function previewExclusionRuleRemoval(
  input: unknown,
): Promise<RulePreviewResult> {
  try {
    await requirePermission("record.exclude");
    const parsed = uuidSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid rule id." };
    const rule = await getRule(parsed.data);
    if (!rule) return { ok: false, error: "Rule not found." };
    return { ok: true, preview: await previewRuleUnapply(rule.id) };
  } catch (err) {
    return { ok: false, error: errMsg(err) };
  }
}

/**
 * A creative, ad set or campaign rule is ABOUT its target, even when no record
 * moved (a rule on a creative with no data yet) — so the target is always
 * linked. A whole-campaign rule links the CAMPAIGN; the ad sets its sweep
 * actually flipped come from the collector.
 */
function targetTouches(t: ExclusionRuleTarget): AuditTouches {
  return {
    creative: t.kind === "creative" && t.creativeId ? [t.creativeId] : [],
    campaign: t.kind === "campaign" && t.campaignId ? [t.campaignId] : [],
    parent_campaign:
      t.kind === "parent_campaign" && t.parentCampaignId ? [t.parentCampaignId] : [],
  };
}

/** Rules change aggregates on every analytics page — bump the whole layout. */
function revalidateEverything() {
  try {
    revalidatePath("/", "layout");
  } catch (err) {
    console.warn("revalidatePath after rule change failed:", err);
  }
}

function errMsg(err: unknown): string {
  return actionError(err, "exclusion_rules");
}
