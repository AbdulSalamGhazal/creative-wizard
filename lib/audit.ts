import { db } from "@/lib/db";
import { auditEventEntities, auditEvents } from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import {
  mergeTouches,
  selfTouches,
  touchRows,
  type AuditTouches,
} from "@/lib/audit-touches";

/**
 * Append-only audit trail.
 *
 * Every mutation in the system calls `logAudit(...)`. Failures are logged
 * but never thrown — a write to `audit_events` going wrong must not block
 * the user's primary action, and the actor already saw the result of the
 * action they took.
 *
 * Action constants live here so the set is finite, greppable, and easy to
 * extend. The audit feed in /admin/audit pretty-prints these via
 * AUDIT_LABELS below.
 */

export const AUDIT_ACTIONS = {
  // Creatives
  CREATIVE_CREATE: "creative.create",
  CREATIVE_BULK_CREATE: "creative.bulk_create",
  CREATIVE_UPDATE: "creative.update",
  CREATIVE_NOTES_UPDATE: "creative.notes_update",
  CREATIVE_SOURCE_UPDATE: "creative.source_update",
  CREATIVE_DELETE: "creative.delete",

  // AD SETS — the stored action keeps its old name (lib/campaign.ts, "TWO
  // LEVELS"): `campaign.*` is about a `campaigns` row, which the UI calls an
  // ad set.
  CAMPAIGN_CREATE: "campaign.create",
  CAMPAIGN_UPDATE: "campaign.update",
  CAMPAIGN_DELETE: "campaign.delete",

  // CAMPAIGNS (2026-11) — the level above: a `parent_campaigns` row.
  PARENT_CAMPAIGN_CREATE: "parent_campaign.create",
  PARENT_CAMPAIGN_UPDATE: "parent_campaign.update",
  PARENT_CAMPAIGN_DELETE: "parent_campaign.delete",
  // Its budget setup (2026-12): level, type and a lifetime end date.
  PARENT_CAMPAIGN_BUDGET: "parent_campaign.budget",

  // Exclusions
  EXCLUSION_EXCLUDE: "exclusion.exclude",
  EXCLUSION_INCLUDE: "exclusion.include",
  EXCLUSION_RULE_CREATE: "exclusion.rule_create",
  EXCLUSION_RULE_TOGGLE: "exclusion.rule_toggle",
  EXCLUSION_RULE_UPDATE: "exclusion.rule_update",
  EXCLUSION_RULE_DELETE: "exclusion.rule_delete",

  // Uploads
  UPLOAD_COMMIT: "upload.commit",
  UPLOAD_ROLLBACK: "upload.rollback",
  RECORDS_BULK_DELETE: "upload.bulk_delete",

  // Products
  PRODUCT_CREATE: "product.create",
  PRODUCT_ARCHIVE: "product.archive",
  PRODUCT_RESTORE: "product.restore",
  PRODUCT_RENAME: "product.rename",
  PRODUCT_DELETE: "product.delete",

  // Landing pages (the ` @code` registry)
  LANDING_PAGE_CREATE: "landing_page.create",
  LANDING_PAGE_UPDATE: "landing_page.update",
  LANDING_PAGE_DELETE: "landing_page.delete",

  // Reports (2026-12-30). Every event names the REPORT; a version or a link
  // is in the meta. Autosaved edits are not events.
  REPORT_CREATE: "report.create",
  REPORT_RENAME: "report.rename",
  REPORT_DELETE: "report.delete",
  REPORT_VERSION_SAVE: "report.version_save",
  REPORT_VERSION_DELETE: "report.version_delete",
  REPORT_LINK_CREATE: "report.link_create",
  REPORT_LINK_UPDATE: "report.link_update",
  REPORT_LINK_DELETE: "report.link_delete",

  // Users
  USER_INVITE: "user.invite",
  USER_ROLE_CHANGE: "user.role_change",
  /** The member drawer's one save: name, job title, access, brands. */
  USER_UPDATE: "user.update",
  USER_PASSWORD_RESET: "user.password_reset",
  // The member lifecycle (D4, 2026-11-06).
  USER_DEACTIVATE: "user.deactivate",
  USER_REACTIVATE: "user.reactivate",
  USER_REMOVE: "user.remove",
  USER_SESSIONS_END: "user.sessions_end",
  /** A profile photo set or removed — by the person, or by `users.manage`. */
  USER_AVATAR_UPDATE: "user.avatar_update",

  // Personal API access tokens (MCP)
  TOKEN_CREATE: "token.create",
  TOKEN_REVOKE: "token.revoke",
  // OAuth connections (a browser sign-in from Claude, instead of a pasted key)
  OAUTH_GRANT: "oauth.grant",
  OAUTH_REVOKE: "oauth.revoke",

  // Store module (Salla orders)
  STORE_FIELDS_UPDATE: "store.fields_update",
  STORE_UPLOAD_COMMIT: "store.upload_commit",
  STORE_UPLOAD_ROLLBACK: "store.upload_rollback",
  STORE_BULK_DELETE: "store.bulk_delete",
  STORE_SOURCE_MAPPING_UPDATE: "store.source_mapping_update",
  STORE_COST_SET: "store.cost_set",
  STORE_COST_DELETE: "store.cost_delete",
  STORE_PRODUCTS_UPDATE: "store.products_update",

  // Platform header mappings
  MAPPING_ADD: "mapping.add",
  MAPPING_REMOVE: "mapping.remove",
  /** Column names another brand had and this one didn't. */
  MAPPING_COPY: "mapping.copy",

  // Auth
  AUTH_SIGNIN: "auth.signin",
  AUTH_SIGNIN_FAILED: "auth.signin_failed",
  AUTH_SIGNIN_THROTTLED: "auth.signin_throttled",
  AUTH_SIGNOUT: "auth.signout",
  /** Every session of the person ended at once (F2) — distinct from one device. */
  AUTH_SIGNOUT_EVERYWHERE: "auth.signout_everywhere",
  AUTH_PASSWORD_CHANGE: "auth.password_change",

  // Saved views
  VIEW_CREATE: "view.create",
  VIEW_DELETE: "view.delete",
  VIEW_SET_DEFAULT: "view.set_default",

  // Angles (vocabulary)
  ANGLE_CREATE: "angle.create",
  ANGLE_RENAME: "angle.rename",
  ANGLE_DELETE: "angle.delete",

  // Rating rules (Summary rate config)
  RATING_UPDATE: "rating.update",

  // Budget module
  BUDGET_UPDATE: "budget.update",
  // Extra costs (2026-12-24): add / edit / paid · cancel / bring back · delete.
  BUDGET_COST_SAVE: "budget.cost_save",
  BUDGET_COST_CANCEL: "budget.cost_cancel",
  BUDGET_COST_DELETE: "budget.cost_delete",

  // Comments (notifications phase 2). CREATION is not audited — the comment
  // is its own visible record; edits and deletes remove evidence, so they are.
  COMMENT_UPDATE: "comment.update",
  COMMENT_DELETE: "comment.delete",
  COMMENT_RESTORE: "comment.restore",

  // Notification routing. Individual notifications are deliberately NOT
  // audited: they are a fan-out OF audited events, and logging them would
  // duplicate this table row for row.
  NOTIFY_ROUTES_UPDATE: "notify.routes_update",

  // Price Structure versions (2026-11). Autosaves are NOT audited — a
  // keystroke every 500 ms is churn, like a preference write; the events
  // that create, import or remove a whole version are.
  PS_VERSION_CREATE: "price_structure.version_create",
  PS_VERSION_IMPORT: "price_structure.version_import",
  PS_VERSION_DELETE: "price_structure.version_delete",
  // An edit to a version's document, name or notes — ONE row per person per
  // section per sitting (`newEditSections`, lib/price-structure-edits.ts),
  // never one per autosave (2026-11-07).
  PS_VERSION_EDIT: "price_structure.version_edit",
  // The live setup (2026-12-25): another setup made live, or changes applied
  // to the live one. `meta.changes` = how many things changed.
  PS_LIVE_SET: "price_structure.live_set",
  PS_LIVE_APPLY: "price_structure.live_apply",
  /** A setup's plan became Budget's targets (2026-12-25). */
  PS_COMMIT: "price_structure.commit",
  // Pricing · Actual (2026-11-27): a SKU, SKU-quantity or Library product
  // mapped to (or cleared from) a Pricing product or offer. Per brand.
  PS_MAPPING_UPDATE: "price_structure.mapping_update",
  // Pricing · Results (2026-12-25): how the brand shares ad spend between products.
  PS_AD_SHARE_UPDATE: "price_structure.ad_share_update",

  // Brands (accounts)
  ACCOUNT_CREATE: "account.create",
  ACCOUNT_RENAME: "account.rename",
  ACCOUNT_DELETE: "account.delete",
  ACCOUNT_WINDOW_UPDATE: "account.window_update",
  // The brand's one USD→SAR rate (2026-12-05, db/queries/fx.ts).
  ACCOUNT_RATE_UPDATE: "account.rate_update",
  // The brand's one delivery rate (2026-12-05, db/queries/delivery-rate.ts).
  ACCOUNT_DELIVERY_RATE_UPDATE: "account.delivery_rate_update",
  ACCOUNT_STYLE_UPDATE: "account.style_update",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export type AuditEntityType =
  | "creative"
  | "product"
  | "landing_page"
  | "user"
  | "upload"
  | "exclusion"
  | "mapping"
  | "auth"
  | "view"
  | "angle"
  // Legacy: rows written before the 2026-09 tag → angle rename carry this.
  | "tag"
  | "rating"
  | "account"
  | "campaign"
  | "parent_campaign"
  | "store"
  | "budget"
  | "audience"
  | "notification"
  | "comment"
  | "price_structure"
  | "report";

export interface AuditEventInput {
  action: AuditAction;
  entityType: AuditEntityType;
  /** Entity primary key as a string. Null when not applicable (e.g. bulk ops, auth attempts). */
  entityId?: string | null;
  /** Human-readable label captured at write time — survives entity deletion. */
  entityLabel?: string | null;
  /** Acting user id. Null for anonymous events (failed sign-in attempts). */
  actorUserId?: string | null;
  /** Action-specific extras. Keep small; large blobs belong elsewhere. */
  meta?: Record<string, unknown> | null;
  /**
   * Account (brand) this event belongs to. Defaults to the request's active
   * account. The upload pipeline passes the session's account explicitly so a
   * mid-flow brand switch can't mis-file the commit/rollback audit.
   */
  accountId?: string;
  /**
   * The creatives, campaigns and budget months this event TOUCHED, for their
   * per-entity Activity history (`audit_event_entities`, 2026-11). The writer
   * resolves them INSIDE its own transaction, BEFORE any delete — a rollback
   * names the records' creatives as it removes them, not after. Deduped; an
   * event on a creative/campaign/budget month links ITSELF automatically
   * (`selfTouches`), so this carries only the OTHER side.
   */
  touches?: AuditTouches;
}

/** db or a transaction handle. */
type AuditExec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Write one audit row and its entity links on ONE executor. Throws — the
 * caller decides whether an audit failure matters. `accountId` is required
 * here: inside a transaction, resolving the active brand would be a query on
 * `db`, which deadlocks at production pool size.
 */
export async function writeAudit(
  exec: AuditExec,
  input: AuditEventInput & { accountId: string },
): Promise<number> {
  const [row] = await exec
    .insert(auditEvents)
    .values({
      accountId: input.accountId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      entityLabel: input.entityLabel ?? null,
      actorUserId: input.actorUserId ?? null,
      meta: input.meta ?? null,
    })
    .returning({ id: auditEvents.id });
  if (!row) throw new Error("audit insert returned no row");
  const links = auditLinks(input);
  if (links.length > 0) {
    await exec
      .insert(auditEventEntities)
      .values(
        links.map((l) => ({
          auditEventId: row.id,
          accountId: input.accountId,
          entityType: l.entityType,
          entityId: l.entityId,
        })),
      )
      .onConflictDoNothing();
  }
  return row.id;
}

/** Every entity an event links to: itself, plus what its writer touched. */
export function auditLinks(input: AuditEventInput) {
  return touchRows(mergeTouches(selfTouches(input), input.touches));
}

/**
 * Fire-and-forget audit write. Never throws.
 *
 * Returns the new row id when the insert succeeded, or null if it failed.
 * Callers don't usually care — the return is there for tests. The row and
 * its entity links land together (one transaction when there are links), so
 * a history never shows half an event.
 */
export async function logAudit(input: AuditEventInput): Promise<number | null> {
  try {
    const accountId = input.accountId ?? (await getActiveAccountId());
    const full = { ...input, accountId };
    if (auditLinks(full).length === 0) return await writeAudit(db, full);
    return await db.transaction((tx) => writeAudit(tx, full));
  } catch (err) {
    console.warn("logAudit failed (suppressed):", err);
    return null;
  }
}

/** Pretty labels for the feed UI. Keep in sync with AUDIT_ACTIONS. */
/**
 * Actions retired by a RENAME. `audit_events` is append-only — historical rows
 * keep the exact string they were written with, and are shown with their
 * ORIGINAL wording so the log stays a faithful record of what happened at the
 * time. 2026-09: the "tag" concept became "angle" (`tag.*` → `angle.*`); these
 * entries are read-only history and nothing new is ever written with them.
 */
export const LEGACY_AUDIT_LABELS: Record<string, string> = {
  "tag.create": "Created tag",
  "tag.rename": "Renamed tag",
  "tag.delete": "Deleted tag",
  // Retired 2026-06 (bb54732): bulk status went with the stored status — the
  // writer was removed and nothing has written it since. Old rows keep it.
  "creative.bulk_status": "Bulk status change",
  // Retired 2026-11-14: the Audience page was deleted with its table. Old
  // rows keep their wording; nothing writes these any more.
  "audience.record": "Recorded audience sizes",
  "audience.update": "Corrected an audience size",
  "audience.delete": "Deleted an audience snapshot",
  // Retired 2026-12-27: one save covers access and brands (`user.update`).
  "user.permissions_update": "Updated user access",
  "user.brands_update": "Updated brand access",
};

export const AUDIT_LABELS: Record<AuditAction, string> = {
  "creative.create": "Created creative",
  "creative.bulk_create": "Bulk-created creatives",
  "creative.update": "Updated creative",
  "creative.notes_update": "Edited notes",
  "creative.source_update": "Edited source link",
  "creative.delete": "Deleted creative",
  "campaign.create": "Registered ad set",
  "campaign.update": "Edited ad set",
  "campaign.delete": "Deleted ad set",
  "parent_campaign.create": "Registered campaign",
  "parent_campaign.update": "Renamed campaign",
  "parent_campaign.delete": "Deleted campaign",
  "parent_campaign.budget": "Set campaign budget",
  "exclusion.exclude": "Excluded record",
  "exclusion.include": "Re-included record",
  "exclusion.rule_create": "Created exclusion rule",
  "exclusion.rule_toggle": "Toggled exclusion rule",
  "exclusion.rule_update": "Edited exclusion rule",
  "exclusion.rule_delete": "Deleted exclusion rule",
  "upload.commit": "Committed upload",
  "upload.rollback": "Rolled back upload",
  "upload.bulk_delete": "Bulk-deleted records",
  "product.create": "Created product",
  "product.archive": "Archived product",
  "product.restore": "Restored product",
  "product.rename": "Renamed product",
  "product.delete": "Deleted product",
  "landing_page.create": "Created landing page",
  "landing_page.update": "Edited landing page",
  "landing_page.delete": "Deleted landing page",
  "report.create": "Created report",
  "report.rename": "Renamed report",
  "report.delete": "Deleted report",
  "report.version_save": "Saved report version",
  "report.version_delete": "Deleted report version",
  "report.link_create": "Created public link",
  "report.link_update": "Changed public link",
  "report.link_delete": "Deleted public link",
  "user.invite": "Invited user",
  "user.role_change": "Changed user role",
  "user.update": "Updated member",
  "user.password_reset": "Reset user password",
  "user.deactivate": "Deactivated user",
  "user.reactivate": "Reactivated user",
  "user.remove": "Removed user from the team",
  "user.sessions_end": "Ended user's sessions",
  "user.avatar_update": "Changed profile photo",
  "token.create": "Created API token",
  "token.revoke": "Revoked API token",
  "oauth.grant": "Connected an app",
  "oauth.revoke": "Disconnected an app",
  "store.fields_update": "Updated store fields",
  "store.upload_commit": "Committed store upload",
  "store.upload_rollback": "Rolled back store upload",
  "store.bulk_delete": "Bulk-deleted store orders",
  "store.source_mapping_update": "Updated store source mapping",
  "store.cost_set": "Set a product cost",
  "store.cost_delete": "Removed a product cost",
  "store.products_update": "Changed the products list",
  "mapping.add": "Added CSV mapping",
  "mapping.remove": "Removed CSV mapping",
  "mapping.copy": "Copied column names",
  "auth.signin": "Signed in",
  "auth.signin_failed": "Failed sign-in",
  "auth.signin_throttled": "Sign-in throttled",
  "auth.signout": "Signed out",
  "auth.signout_everywhere": "Signed out everywhere",
  "auth.password_change": "Changed password",
  "view.create": "Saved a view",
  "view.delete": "Deleted a view",
  "view.set_default": "Changed default view",
  "angle.create": "Created angle",
  "angle.rename": "Renamed angle",
  "angle.delete": "Deleted angle",
  "rating.update": "Updated rate rules",
  "budget.update": "Updated budget plan",
  "budget.cost_save": "Saved an extra cost",
  "budget.cost_cancel": "Cancelled an extra cost",
  "budget.cost_delete": "Deleted an extra cost",
  "comment.update": "Edited a comment",
  "comment.delete": "Deleted a comment",
  "comment.restore": "Restored a comment",
  "notify.routes_update": "Updated notification routing",
  "price_structure.version_create": "Saved a pricing scenario",
  "price_structure.version_import": "Imported a pricing setup",
  "price_structure.version_delete": "Deleted a pricing scenario",
  "price_structure.version_edit": "Edited the pricing setup",
  "price_structure.live_set": "Made a pricing setup live",
  "price_structure.live_apply": "Changed the live pricing setup",
  "price_structure.commit": "Committed a pricing plan to Budget",
  "price_structure.mapping_update": "Changed the Pricing mapping",
  "price_structure.ad_share_update": "Changed how ad spend is shared between products",
  "account.create": "Created brand",
  "account.rename": "Renamed brand",
  "account.delete": "Deleted brand",
  "account.window_update": "Changed status window",
  "account.rate_update": "Changed USD → SAR rate",
  "account.delivery_rate_update": "Changed delivery rate",
  "account.style_update": "Restyled brand",
};

/** Human label for an audit action, including retired (renamed) ones. */
export function auditLabel(action: string): string {
  return (
    AUDIT_LABELS[action as AuditAction] ?? LEGACY_AUDIT_LABELS[action] ?? action
  );
}

