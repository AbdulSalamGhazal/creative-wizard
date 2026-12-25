"use server";

import { getActiveAccountId } from "@/lib/tenant";
import { AUDIT_ACTIONS, logAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { EDIT_REFUSED, LIVE_REFUSED, requirePriceStructureAccess } from "@/lib/price-structure-access";
import {
  applyToLive as applyToLiveRow,
  bootstrapVersion as bootstrapVersionRow,
  brandSettings,
  deleteTrial,
  deleteVersion as deleteVersionRow,
  getVersion,
  insertVersion,
  listVersions,
  makeVersionLive,
  pollVersions as pollVersionRows,
  sittingEditSections,
  storeFacts,
  touchVersionOpened,
  updateVersionIfRevision,
  upsertTrial,
  withBrandSettings,
  withStoreFacts,
  type VersionRow,
  type VersionSummary,
} from "@/db/queries/price-structure";
import { db } from "@/lib/db";
import {
  applyLiveSchema,
  createVersionSchema,
  makeLiveSchema,
  pollVersionsSchema,
  saveTrialSchema,
  saveVersionSchema,
  versionIdSchema,
} from "@/validators/price-structure";
import { VERSION_NAME_MAX } from "@/price-structure/limits";
import { describeChanges } from "@/price-structure/changes";
import { blankVersionData } from "@/price-structure/engine/sample";
import type { VersionData } from "@/price-structure/engine/types";
import {
  LIVE_DELETE_MESSAGE,
  LIVE_MOVED_MESSAGE,
  NOW_LIVE_MESSAGE,
  SAVE_CONFLICT_MESSAGE,
  VERSION_GONE_MESSAGE,
} from "@/price-structure/messages";
import { EDIT_SITTING_MS, changedSections, newEditSections } from "@/price-structure/edit-sections";

/**
 * Pricing setups — the server actions. One setup is LIVE per brand, the rest
 * are scenarios (2026-12-25). Every action needs a grant that opens the
 * module and works inside the active brand; a write also needs the capability
 * it touches (`edit` for scenarios and private trials, `live` for anything
 * that changes the live setup — see lib/price-structure-access.ts). NONE
 * revalidates a path: the client holds the open setup and applies the result
 * itself (the autosave would otherwise re-render the page every 500 ms).
 */
export type SaveVersionResult =
  | { ok: true; revision: number; updatedAt: string; updatedByName: string }
  /** Someone else saved first: here is the stored row to merge against. */
  | { ok: false; error: string; conflict: VersionRow }
  /** It was made live meanwhile: its document only changes through "Apply to live". */
  | { ok: false; error: string; nowLive: VersionRow }
  /** The setup no longer exists. */
  | { ok: false; error: string; gone: true }
  | { ok: false; error: string; conflict?: undefined; nowLive?: undefined; gone?: undefined };

/** Autosave a scenario, or rename the live setup. */
export async function saveVersion(input: unknown): Promise<SaveVersionResult> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    const parsed = saveVersionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const acct = await getActiveAccountId();
    const { id, revision, name, notes } = parsed.data;
    const before = await getVersion(acct, id);
    if (!before) return { ok: false, error: VERSION_GONE_MESSAGE, gone: true };
    // The brand's rates are the brand's: what this tab loaded is not an edit.
    // So are the Store's names and costs: a tab opened before a change there is no edit either.
    const data = withStoreFacts(withBrandSettings(parsed.data.data, before.data.settings), await storeFacts(acct));
    const live = before.liveSince !== null;
    if (live) {
      if (JSON.stringify(before.data) !== JSON.stringify(data)) return { ok: false, error: NOW_LIVE_MESSAGE, nowLive: before };
      if (!access.live) return { ok: false, error: LIVE_REFUSED };
    } else if (!access.edit) {
      return { ok: false, error: EDIT_REFUSED };
    }
    const saved = await updateVersionIfRevision(acct, id, revision, { name, notes, data }, me.id, { documentToo: !live });
    if (saved) {
      await recordEdit(acct, me.id, { id, name }, changedSections(before, { name, notes, data }));
      return { ok: true, revision: saved.revision, updatedAt: saved.updatedAt, updatedByName: me.name };
    }
    const stored = await getVersion(acct, id);
    if (!stored) return { ok: false, error: VERSION_GONE_MESSAGE, gone: true };
    if (stored.liveSince && !live) return { ok: false, error: NOW_LIVE_MESSAGE, nowLive: stored };
    return { ok: false, error: SAVE_CONFLICT_MESSAGE, conflict: stored };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.saveVersion") };
  }
}

/**
 * The history line for an autosave (2026-11-07): ONE per person per section
 * per sitting — a save that changes only sections this person's sitting
 * already names writes nothing. Best-effort, like every audit write: a
 * failure here never fails the save that already landed.
 */
async function recordEdit(
  acct: string,
  userId: string,
  version: { id: string; name: string },
  changed: ReturnType<typeof changedSections>,
): Promise<void> {
  if (changed.length === 0) return;
  try {
    const since = new Date(Date.now() - EDIT_SITTING_MS);
    const fresh = newEditSections(changed, await sittingEditSections(acct, version.id, userId, since));
    if (fresh.length === 0) return;
    await logAudit({
      action: AUDIT_ACTIONS.PS_VERSION_EDIT,
      entityType: "price_structure",
      entityId: version.id,
      entityLabel: version.name,
      actorUserId: userId,
      accountId: acct,
      meta: { sections: fresh },
    });
  } catch (err) {
    console.error("ps.recordEdit", err);
  }
}

export type LiveResult =
  | { ok: true; version: VersionRow }
  /** What the preview compared has changed: here are the brand's setups as they are. */
  | { ok: false; error: string; moved: VersionRow[] }
  | { ok: false; error: string; moved?: undefined };

/** "Apply to live": the member's trial becomes the live setup's document. */
export async function applyToLive(input: unknown): Promise<LiveResult> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    if (!access.live) return { ok: false, error: LIVE_REFUSED };
    const parsed = applyLiveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { id, revision } = parsed.data;
    const before = await getVersion(acct, id);
    if (!before) return { ok: false, error: LIVE_MOVED_MESSAGE, moved: await listVersions(acct) };
    const data = withStoreFacts(withBrandSettings(parsed.data.data, before.data.settings), await storeFacts(acct));
    const version = await applyToLiveRow(acct, me.id, id, revision, data);
    if (!version) return { ok: false, error: LIVE_MOVED_MESSAGE, moved: await listVersions(acct) };
    await logAudit({
      action: AUDIT_ACTIONS.PS_LIVE_APPLY,
      entityType: "price_structure",
      entityId: version.id,
      entityLabel: version.name,
      actorUserId: me.id,
      accountId: acct,
      meta: { changes: describeChanges(before.data, version.data).length },
    });
    return { ok: true, version };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.applyToLive") };
  }
}

/** "Make live": a scenario becomes the live setup; the one it replaces becomes a scenario. */
export async function makeLive(input: unknown): Promise<LiveResult> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    if (!access.live) return { ok: false, error: LIVE_REFUSED };
    const parsed = makeLiveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const out = await makeVersionLive(acct, me.id, parsed.data);
    if (out === null) return { ok: false, error: VERSION_GONE_MESSAGE, moved: await listVersions(acct) };
    if (out === "moved") return { ok: false, error: LIVE_MOVED_MESSAGE, moved: await listVersions(acct) };
    if (out.was) {
      await logAudit({
        action: AUDIT_ACTIONS.PS_LIVE_SET,
        entityType: "price_structure",
        entityId: out.version.id,
        entityLabel: out.version.name,
        actorUserId: me.id,
        accountId: acct,
        meta: { was: out.was.name, changes: describeChanges(out.was.data, out.version.data).length },
      });
    }
    return { ok: true, version: out.version };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.makeLive") };
  }
}

/** Keep the member's own trial between visits. Private: no history line, nobody else reads it. */
export async function saveTrial(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    if (!access.edit) return { ok: false, error: EDIT_REFUSED };
    const parsed = saveTrialSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const { versionId, base, data } = parsed.data;
    const kept = await upsertTrial(await getActiveAccountId(), me.id, versionId, base, data);
    return kept ? { ok: true } : { ok: false, error: VERSION_GONE_MESSAGE };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.saveTrial") };
  }
}

/** "Undo all", or a trial saved as a scenario: the member's own trial is dropped. */
export async function clearTrial(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const { user: me } = await requirePriceStructureAccess();
    const parsed = versionIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    await deleteTrial(await getActiveAccountId(), me.id, parsed.data.id);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.clearTrial") };
  }
}

export type CreateVersionResult = { ok: true; version: VersionRow } | { ok: false; error: string };

/** A new scenario: empty, a copy of a setup, or the document on screen ("Save as scenario"). */
export async function createVersion(input: unknown): Promise<CreateVersionResult> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    if (!access.edit) return { ok: false, error: EDIT_REFUSED };
    const parsed = createVersionSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    const acct = await getActiveAccountId();
    const { from, notes } = parsed.data;
    let name = parsed.data.name;
    let data: VersionData;

    switch (from.kind) {
      case "blank":
        data = blankVersionData();
        name ||= "Empty";
        break;
      case "copy": {
        // Re-validated against the active brand before it is read (tenancy rule 4).
        const source = await getVersion(acct, from.id);
        if (!source) return { ok: false, error: VERSION_GONE_MESSAGE };
        data = structuredClone(source.data);
        name ||= `${source.name} (copy)`.slice(0, VERSION_NAME_MAX);
        break;
      }
      case "document":
        data = withStoreFacts(withBrandSettings(from.data, await brandSettings(acct)), await storeFacts(acct));
        name ||= "Scenario";
        break;
    }

    const version = await insertVersion(db, acct, me.id, { name, notes, data });
    await logAudit({
      action: AUDIT_ACTIONS.PS_VERSION_CREATE,
      entityType: "price_structure",
      entityId: version.id,
      entityLabel: version.name,
      actorUserId: me.id,
      meta: { from: from.kind, products: data.products.length },
    });
    return { ok: true, version };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.createVersion") };
  }
}

export type BootstrapResult = { ok: true; version: VersionRow; created: boolean } | { ok: false; error: string };

/**
 * A brand's first setup: "Main", empty and live. Idempotent — a brand that
 * already has a live setup gets it back.
 */
export async function bootstrapVersion(): Promise<BootstrapResult> {
  try {
    // Any grant: a brand's first empty "Main" is the module's floor, not a
    // member's authored content, so a viewer's first visit creates it too.
    const { user: me } = await requirePriceStructureAccess();
    const acct = await getActiveAccountId();
    const { version, created } = await bootstrapVersionRow(acct, me.id, () => ({
      name: "Main",
      notes: "",
      data: blankVersionData(),
    }));
    if (created) {
      await logAudit({
        action: AUDIT_ACTIONS.PS_VERSION_CREATE,
        entityType: "price_structure",
        entityId: version.id,
        entityLabel: version.name,
        actorUserId: me.id,
        meta: { from: "bootstrap" },
      });
    }
    return { ok: true, version, created };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.bootstrapVersion") };
  }
}

/** Delete a scenario. The live setup is refused: another one goes live first. */
export async function deleteVersion(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const { user: me, access } = await requirePriceStructureAccess();
    if (!access.edit) return { ok: false, error: EDIT_REFUSED };
    const parsed = versionIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const existing = await getVersion(acct, parsed.data.id);
    if (!existing) return { ok: false, error: VERSION_GONE_MESSAGE };
    if (existing.liveSince || !(await deleteVersionRow(acct, existing.id))) {
      return { ok: false, error: LIVE_DELETE_MESSAGE };
    }
    await logAudit({
      action: AUDIT_ACTIONS.PS_VERSION_DELETE,
      entityType: "price_structure",
      entityId: existing.id,
      entityLabel: existing.name,
      actorUserId: me.id,
      meta: { products: existing.data.products.length, revision: existing.revision },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.deleteVersion") };
  }
}

/**
 * "Opened": stamps the setup's `opened_at` and remembers it as this user's
 * last for the brand. Best-effort, like a preference write — a failure must
 * not break opening the page.
 */
export async function openVersion(input: unknown): Promise<{ ok: boolean }> {
  try {
    const { user: me } = await requirePriceStructureAccess();
    const parsed = versionIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false };
    const acct = await getActiveAccountId();
    return { ok: await touchVersionOpened(acct, me.id, parsed.data.id) };
  } catch {
    return { ok: false };
  }
}

export type PollVersionsResult =
  | { ok: true; summaries: VersionSummary[]; changed: VersionRow[]; deleted: string[] }
  | { ok: false; error: string };

/** What changed since the client last looked (every ~10 s while visible, and on focus). */
export async function pollVersions(input: unknown): Promise<PollVersionsResult> {
  try {
    await requirePriceStructureAccess();
    const parsed = pollVersionsSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const out = await pollVersionRows(acct, parsed.data.known);
    return { ok: true, ...out };
  } catch (err) {
    return { ok: false, error: actionError(err, "ps.pollVersions") };
  }
}
