import {
  check,
  type AnyPgColumn,
  pgTable,
  uuid,
  text,
  varchar,
  timestamp,
  date,
  boolean,
  integer,
  smallint,
  bigint,
  numeric,
  jsonb,
  primaryKey,
  index,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { BUDGET_OBJECTIVES, PLAN_MODES } from "@/lib/budget";
import { COST_CURRENCIES, COST_FUNDINGS } from "@/lib/budget-costs";
import {
  adNetworkEnum,
  auditTouchEntityEnum,
  adShareModeEnum,
  brandColorEnum,
  budgetLevelEnum,
  budgetTypeEnum,
  campaignObjectiveEnum,
  creativeTypeEnum,
  exclusionRuleKindEnum,
  platformEnum,
  roleEnum,
  storeFieldTypeEnum,
} from "@/lib/enums";
import { JOB_TITLE_MAX_LENGTH } from "@/lib/team-member";

// The platform, creative-type and objective vocabularies live in lib/enums
// (client-safe — W2-6), derived from lib/palette and lib/campaign, and are
// re-exported here so the DB and the UI share one list each. Client code
// imports them from lib/enums: importing ANYTHING from this module ships the
// whole schema to the browser.
export {
  adNetworkEnum,
  auditTouchEntityEnum,
  brandColorEnum,
  budgetLevelEnum,
  budgetTypeEnum,
  campaignObjectiveEnum,
  creativeTypeEnum,
  exclusionRuleKindEnum,
  platformEnum,
  roleEnum,
  storeFieldTypeEnum,
};
export type { ExclusionRuleKind } from "@/lib/enums";

export const creativeStatusEnum = ["draft", "active", "paused", "archived"] as const;
export const productStatusEnum = ["active", "archived"] as const;

/**
 * The fixed UUID of the original brand ("Urjwan"). It's the DEFAULT for every
 * tenant table's `account_id` column so (a) the additive migration backfills
 * existing rows to it and (b) any write that forgets to set an account still
 * lands on the primary brand rather than failing. New code always sets the
 * account explicitly; this is a transition/safety net.
 */
export const DEFAULT_ACCOUNT_ID = "00000000-0000-0000-0000-000000000001";

export const users = pgTable(
  "users",
  {
  id: uuid("id").primaryKey().defaultRandom(),
  /**
   * Unique among CURRENT members only (`users_email_active_uq`, migration
   * 0067): a removed person's row keeps its email for attribution and the
   * audit trail, and the same address can be invited again as a new row.
   */
  email: varchar("email", { length: 255 }).notNull(),
  name: varchar("name", { length: 255 }).notNull(),
  /** What they do here ("Content creator"), set on the Team page. A label only:
   *  no permission reads it. NULL = none. */
  jobTitle: varchar("job_title", { length: JOB_TITLE_MAX_LENGTH }),
  /** bcrypt hash. Nullable so existing rows can be migrated lazily; sign-in
   *  rejects users with no hash and points them to ask an admin to set one. */
  passwordHash: text("password_hash"),
  /**
   * Coarse tier: `admin` bypasses every permission check; `editor` / `viewer`
   * are the fallback presets used when `permissions IS NULL`. See lib/permissions.ts.
   */
  role: varchar("role", { length: 16, enum: roleEnum }).notNull().default("editor"),
  /**
   * Explicit per-user permission set (a list of `lib/permissions.ts` keys).
   * NULL → derive from `role` (the preset), which keeps existing users behaving
   * identically after deploy; a non-null array → that exact "Custom" set.
   * Admins ignore this (they always have everything).
   */
  permissions: text("permissions").array(),
  /**
   * Brand membership scope. `true` (default/legacy) → member of EVERY brand,
   * including brands created later; `false` → only the brands listed in
   * `user_accounts`. Admins are ALWAYS effectively `true` (enforced in code,
   * like the permission bypass). Combined with permissions: permissions say
   * WHAT a user can do, membership says WHERE. See lib/tenant.ts.
   */
  allAccounts: boolean("all_accounts").notNull().default(true),
  /**
   * The user's remembered default date range, applied on any page that has no
   * explicit from/to in its URL. A preset key (e.g. "30", "lifetime" — kept
   * rolling) or `custom:FROM..TO`. Null until they pick a range. Per-user
   * (global, across brands).
   */
  preferredDateRange: text("preferred_date_range"),
  /**
   * The user's remembered Excluded-toggle state (`includeExcluded`), applied on
   * any page whose URL doesn't carry an explicit `includeExcluded` param.
   * NULL = never chose → hidden (the safe default). Mirrors
   * `preferredDateRange`; resolution: URL param → this → hidden.
   */
  includeExcluded: boolean("include_excluded"),
  /**
   * Explanation mode (2026-12-28): when on, the important numbers open a
   * panel that says how they were worked out; when off, no number carries an
   * explanation. ONE choice per person, across every brand and device. The
   * column default is off (so everyone who was here before starts off); a
   * NEW member is created with it on, by the two places that create a person.
   */
  explanationMode: boolean("explanation_mode").notNull().default(false),
  /**
   * Shortcut mode (2026-12-28): whether the letter shortcuts work, and are
   * shown, for this person. ONE choice, across every brand and device. Off for
   * everyone until they turn it on, a new member included.
   */
  shortcutMode: boolean("shortcut_mode").notNull().default(false),
  /**
   * The person's profile photo — a public Vercel Blob URL of a square WebP
   * the browser downscaled before upload (`POST /api/uploads/avatar`).
   * NULL = none: every surface falls back to coloured initials
   * (`lib/avatar.ts`). Set by the person themself (avatar menu) or by
   * someone holding `users.manage` (Team page). Migration 0055 (2026-10-20).
   */
  avatarUrl: text("avatar_url"),
  /**
   * Which arriving notifications pop a TOAST while the app is open (migration
   * 0050): `personal` (mentions, replies and events addressed to you — the
   * default), `all`, or `off`. App-side enum, no DB enum — the vocabulary
   * lives in `lib/notifications.ts` with the predicate that decides what
   * "personal" means. Per-user and global, like the range and Excluded prefs.
   * The badge, the tab title and the bell are NOT affected by `off`: this
   * setting is about interruption, not about knowing.
   */
  toastScope: varchar("toast_scope", { length: 8 }).notNull().default("personal"),
  /**
   * Every session cookie issued BEFORE this instant is signed out (D3,
   * 2026-10-23). The cookie is stateless (`<userId>.<issuedAtMs>.<hmac>`), so
   * ending a person's sessions is one stamp here, compared in `auth()` against
   * the cookie's own issued-at — no cookie-format change, so nobody is forced
   * to sign in again. Set by sign-out (everywhere), a password change (the
   * current device is re-issued a cookie) and an admin password reset. NULL =
   * never revoked. The Edge middleware stays DB-free and lets such a cookie
   * through; every page, action and route behind it calls `auth()`.
   */
  sessionsRevokedAt: timestamp("sessions_revoked_at", { withTimezone: true }),
  /**
   * The member lifecycle (D4, 2026-11-06). Three states, derived from two
   * stamps — `memberStatus()` in lib/team-lifecycle.ts is the one reader:
   *  · active        — both NULL;
   *  · deactivated   — `deactivated_at` set: can't sign in, every session and
   *                    token refuses them (`auth()` reads the row as gone),
   *                    still listed on the Team page, REVERSIBLE (reactivate);
   *  · removed       — `removed_at` set: gone from the Team page for good,
   *                    memberships / tokens / grants / prefs / notifications
   *                    purged, password cleared, email freed for a new invite.
   *                    The row itself stays so every `created_by`, comment and
   *                    audit actor keeps its name — removal never rewrites
   *                    history. Not reversible from the UI.
   */
  deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  /** Stamped by a successful password sign-in — the Team page's "last sign-in". */
  lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Partial: only members who have not been removed hold their address.
    emailActiveUq: uniqueIndex("users_email_active_uq")
      .on(t.email)
      .where(sql`${t.removedAt} IS NULL`),
  }),
);

/**
 * Personal access tokens — a user links their OWN LLM to the read-only MCP
 * server (`/api/mcp`) with a bearer token that ACTS AS THEM (brand membership +
 * viewer-level read apply exactly as in the web app). Global table, like
 * `users` — no `account_id`. The raw secret is NEVER stored: only its SHA-256
 * (`token_hash`, unique) and a short display `prefix`. See lib/api-token.ts.
 */
export const apiTokens = pgTable(
  "api_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** User-given label so they can tell tokens apart ("Claude Desktop"). */
    name: varchar("name", { length: 64 }).notNull(),
    /** SHA-256 hex of the raw secret. Unique so lookup is a single indexed hit. */
    tokenHash: text("token_hash").notNull().unique(),
    /** Display-only: `cwz_` + first 8 chars of the secret. NOT sensitive. */
    prefix: varchar("prefix", { length: 12 }).notNull(),
    /** Stamped on use (throttled to ≤ once/min) so the list can show recency. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Set on revoke; a non-null value rejects the token at verify time. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => ({
    userIdx: index("api_tokens_user_idx").on(t.userId),
  }),
);

/**
 * OAuth 2.1 — the three tables behind the browser sign-in flow for MCP
 * (`/api/oauth/*`, see lib/oauth.ts). Global like `users` and `api_tokens`: a
 * grant belongs to a USER, and brand scope follows that user's memberships at
 * call time, exactly as a personal token does.
 *
 * NOTHING SECRET IS STORED IN THE CLEAR anywhere below: client secrets,
 * authorization codes, access tokens and refresh tokens are all kept as their
 * SHA-256 (`*_hash`), so a database dump cannot be replayed against the API.
 */
export const oauthClients = pgTable("oauth_clients", {
  /** The public `client_id` handed to the client at registration. */
  id: uuid("id").primaryKey().defaultRandom(),
  /** What the client called itself (RFC 7591 `client_name`) — shown on consent. */
  clientName: varchar("client_name", { length: 120 }).notNull(),
  /**
   * The EXACT redirect URIs this client may use. Matching is string-exact and
   * https-only (see `isAllowedRedirectUri`): no wildcards, no prefix matching,
   * no scheme coercion — the open-redirect hole in every half-built OAuth
   * server. Stored as a text[] in registration order.
   */
  redirectUris: text("redirect_uris").array().notNull(),
  /** "none" (public + PKCE, what claude.ai uses) or "client_secret_post". */
  tokenEndpointAuthMethod: varchar("token_endpoint_auth_method", { length: 32 })
    .notNull()
    .default("none"),
  /** SHA-256 of the client secret — only for `client_secret_post` clients. */
  clientSecretHash: text("client_secret_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Authorization codes — single-use, 10 minutes, bound to the client, the exact
 * redirect_uri, the PKCE challenge and the user who consented. `consumed_at` is
 * set by an atomic `UPDATE … WHERE consumed_at IS NULL RETURNING`, which is what
 * makes a replay lose the race instead of minting a second token pair.
 */
export const oauthCodes = pgTable(
  "oauth_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** SHA-256 of the code. The raw value exists only in the redirect URL. */
    codeHash: text("code_hash").notNull().unique(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The redirect_uri this code was issued for — the token call must match it. */
    redirectUri: text("redirect_uri").notNull(),
    /** The S256 code_challenge; the verifier presented at /token must hash to it. */
    codeChallenge: text("code_challenge").notNull(),
    scope: text("scope"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Non-null = already redeemed. A second redemption is a replay (RFC 6749 §10.5). */
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userIdx: index("oauth_codes_user_idx").on(t.userId),
    expiresIdx: index("oauth_codes_expires_idx").on(t.expiresAt),
  }),
);

/**
 * Access + refresh tokens, one row each, tied together by `family_id` — the
 * lineage that starts at one authorization code and continues through every
 * refresh rotation. OAuth 2.1 reuse detection works on the family: presenting
 * an already-rotated refresh token revokes the WHOLE family, because either the
 * client or an attacker has a stale copy and we cannot tell which.
 */
export const oauthTokens = pgTable(
  "oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** "access" | "refresh" — app-side vocabulary (lib/oauth.ts), no DB enum. */
    kind: varchar("kind", { length: 8 }).notNull(),
    /** SHA-256 of the raw token. Raw values are returned once and never stored. */
    tokenHash: text("token_hash").notNull().unique(),
    /** The grant lineage. Shared by every access/refresh token descended from one code. */
    familyId: uuid("family_id").notNull(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when a refresh token is rotated OUT — a later use of it is reuse. */
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    /** Set by revoke (user action) or by family revocation on reuse detection. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /** Stamped on MCP calls (throttled), so the grants list can show recency. */
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    familyIdx: index("oauth_tokens_family_idx").on(t.familyId),
    userIdx: index("oauth_tokens_user_idx").on(t.userId),
  }),
);

/**
 * Brands / tenants. Global (shared across the app); every tenant-scoped table
 * carries an `account_id` FK to this table. Users are global too — any user can
 * switch to any account via the brand switcher.
 */
export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 120 }).notNull(),
  slug: varchar("slug", { length: 120 }).notNull().unique(),
  /**
   * "Active" window for the dynamic creative status: a creative counts as Active
   * on a platform if it spent within this many hours of THAT platform's latest
   * data day. Data is daily-grain, so this rounds to whole days (24h = the
   * latest day only, 48h = last two days, …). Per-brand, default 24h.
   */
  statusWindowHours: integer("status_window_hours").notNull().default(24),
  /**
   * Which custom store field (`store_order_fields.key`) holds an order's traffic
   * SOURCE, for the Store → Reconciliation page. NULL = not configured (the
   * by-platform reconciliation can't attribute orders to platforms yet). The raw
   * values found in that field's `attributes` are mapped to ad platforms via
   * `store_source_mappings`.
   */
  storeSourceFieldKey: varchar("store_source_field_key", { length: 48 }),
  /**
   * The brand's ONE USD→SAR rate (2026-12-05): Budget's display toggle and
   * ROAS-through-rate math, SAR ad uploads (W005), and every Pricing version's
   * settings all read it. Edited on Configuration → Brands. Default 3.77 (the peg).
   */
  usdToSarRate: numeric("usd_to_sar_rate", { precision: 8, scale: 4 })
    .notNull()
    .default("3.77"),
  /**
   * The brand's ONE delivery rate (2026-12-05, user rule): the share of placed
   * orders that end delivered, 0.01–1. Pricing's plan model and Pricing · Results
   * read it (`db/queries/delivery-rate.ts`): CML holds each order day's open
   * orders to it. Set only on Configuration → Brands; no version stores one.
   */
  deliveryRate: numeric("delivery_rate", { precision: 5, scale: 4 })
    .notNull()
    .default("0.85"),
  /** How Pricing · Results shares ad spend over the products (2026-12-25), set there. */
  adShareMode: varchar("ad_share_mode", { length: 16, enum: adShareModeEnum }).notNull().default("revenue"),
  /**
   * The brand's identity colour — a `brandColorEnum` swatch key (2026-11).
   * NULL = never chosen; the UI derives a stable default from the id.
   */
  color: varchar("color", { length: 16, enum: brandColorEnum }),
  /**
   * The brand's logo — a square WebP WE stored (Vercel Blob `brand-logos/`,
   * or `public/dev-uploads/brand-logos/` in local dev). NULL = none; the UI
   * shows the brand's initial on its colour. One writer: `writeBrandLogo`.
   */
  logoUrl: varchar("logo_url", { length: 500 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Brand membership — which brands a RESTRICTED user (`users.all_accounts =
 * false`) may see. Consulted ONLY when `all_accounts = false`; all-accounts
 * users and admins ignore it. Global (non-tenant) table, like `users` itself —
 * no `account_id` default trick. Both FKs cascade so deleting a user or a brand
 * cleans up its memberships.
 */
export const userAccounts = pgTable(
  "user_accounts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.userId, t.accountId] }),
  }),
);

/** Shared `account_id` column definition for tenant-scoped tables. */
const accountId = () =>
  uuid("account_id")
    .notNull()
    .references(() => accounts.id)
    .default(DEFAULT_ACCOUNT_ID);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 255 }).notNull(),
    slug: varchar("slug", { length: 255 }).notNull(),
    status: varchar("status", { length: 16, enum: productStatusEnum })
      .notNull()
      .default("active"),
    /**
     * The Store product it was picked from (2026-12-24): products are created
     * and named on Store → Products, and a Library product carries that name.
     * NULL = from before, not picked yet; it keeps its own name.
     */
    storeProductId: uuid("store_product_id").references((): AnyPgColumn => storeProducts.id, { onDelete: "set null" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    statusIdx: index("products_status_idx").on(t.status),
    accountNameIdx: uniqueIndex("products_account_name_idx").on(t.accountId, t.name),
    accountSlugIdx: uniqueIndex("products_account_slug_idx").on(t.accountId, t.slug),
    storeProductIdx: uniqueIndex("products_store_product_idx").on(t.storeProductId),
  }),
);

export const creatives = pgTable(
  "creatives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 255 }).notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id),
    type: varchar("type", { length: 16, enum: creativeTypeEnum }).notNull(),
    thumbnailUrl: text("thumbnail_url"),
    status: varchar("status", { length: 16, enum: creativeStatusEnum })
      .notNull()
      .default("draft"),
    launchDate: date("launch_date"),
    /**
     * Manual PRIORITY — the team's own judgment of importance, independent of
     * performance. 1..3 (3 = highest), shown as a 1..3 icon control on the
     * detail page. NULL = unrated (the default; never a numeric 0, never
     * auto-set). Distinct from the computed performance "Rate" concept
     * (rating_rules / lib/rating.ts) — never conflate the two. Filtered and
     * sorted on the Library and Ads since 2026-09, so indexed with the
     * account (`creatives_account_priority_idx`, W3-8).
     */
    priority: smallint("priority"),
    /**
     * Manual STAGE(S) — the team's declaration of where this creative sits in
     * the funnel: any 1..3 of Awareness · Activation · Retargeting
     * (`FUNNEL_STAGES`). NEVER auto-derived (not from campaign objectives, not
     * from spend), and a DIFFERENT axis from the campaign objective and the
     * budget buckets: a creative declared Retargeting can spend inside an
     * Awareness campaign, and that mismatch is information, not an error.
     * Empty = unassigned, a real default state. Values are code-validated
     * (zod), like every other varchar "enum" here — no DB enum.
     */
    stages: text("stages").array().notNull().default(sql`'{}'::text[]`),
    /**
     * DEAD COLUMN as of 2026-09-20 — kept, never read.
     *
     * It marked the app-owned "Google Ads" creative of the original google
     * design. That design was reversed by a user decision: google uploads now
     * carry a creative column like every other platform, so there is no
     * system-owned creative and nothing writes or reads this. No prod row ever
     * had it set (the count was 0 when the machinery was removed).
     *
     * Kept unread rather than dropped, like `creatives.status` and
     * `store_order_fields.show_in_table` — a later cleanup migration can drop
     * the set together. Do NOT reintroduce reads. Migration 0047 added it.
     */
    isSystem: boolean("is_system").notNull().default(false),
    notes: text("notes"),
    // The creative's source link (e.g. the live post/ad or asset URL).
    // Display-only metadata; not used in aggregation.
    sourceLink: text("source_link"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    productIdx: index("creatives_product_idx").on(t.productId),
    // `creatives_status_idx` was DROPPED (W3-8, migration 0061): `status` is
    // a dead column (creative-status.md) — nothing filters or sorts on it.
    typeIdx: index("creatives_type_idx").on(t.type),
    // The Library/Ads priority filter + sort, and the Launches date filter
    // (CLAUDE.md: every filtered/sorted column is indexed; W3-8).
    accountPriorityIdx: index("creatives_account_priority_idx").on(t.accountId, t.priority),
    accountLaunchIdx: index("creatives_account_launch_date_idx").on(t.accountId, t.launchDate),
    accountNameIdx: uniqueIndex("creatives_account_name_idx").on(t.accountId, t.name),
    // Filtered by OVERLAP (`&&`), which a b-tree can't serve.
    stagesIdx: index("creatives_stages_idx").using("gin", t.stages),
  }),
);

/**
 * CAMPAIGNS (2026-11) — the level the UI calls "Campaign": a name on one ad
 * NETWORK (meta = Instagram + Facebook together · tiktok · snapchat ·
 * google). Its ad sets are the `campaigns` rows below. Registered by hand,
 * like its ad sets; unique per (account, network, name), so the same name may
 * be a Meta campaign and a TikTok one. The name never contains " ➤ ".
 * Named `parent_campaigns` because `campaigns` was already the ad-set table —
 * see "TWO LEVELS" in lib/campaign.ts.
 */
export const parentCampaigns = pgTable(
  "parent_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: text("name").notNull(),
    network: varchar("network", { length: 16, enum: adNetworkEnum }).notNull(),
    /**
     * BUDGETS (2026-12, docs/decisions/campaigns.md "Budgets"): where this
     * campaign's budget lives (`campaign` = CBO, `adset` = per ad set) and its
     * kind (`daily` · `lifetime`, which also carries an end date). Required by
     * every app path that creates a campaign; NULL only on campaigns registered
     * before budgets existed — "Budget setup needed", and an upload carrying
     * one is refused (E070).
     */
    budgetLevel: varchar("budget_level", { length: 16, enum: budgetLevelEnum }),
    budgetType: varchar("budget_type", { length: 16, enum: budgetTypeEnum }),
    budgetEndDate: date("budget_end_date"),
    /**
     * When `budget_level` last CHANGED (NULL = never since setup): a level
     * change starts a new history, so reads take only observations recorded
     * from here on — switching back must not revive the old level's rows,
     * which stay stored (audit, 2026-12-05). Filtered in JS, never in SQL.
     */
    budgetLevelSince: timestamp("budget_level_since", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountNetworkNameIdx: uniqueIndex("parent_campaigns_account_network_name_idx").on(
      t.accountId,
      t.network,
      t.name,
    ),
    // The Campaigns list's "Budget setup needed" filter.
    accountBudgetLevelIdx: index("parent_campaigns_account_budget_level_idx").on(
      t.accountId,
      t.budgetLevel,
    ),
  }),
);

/**
 * A campaign's budget as an upload recorded it (2026-12) — one row per
 * observation, never updated: the history IS these rows. Keyed inside a
 * campaign by `adset_name` (NULL = the campaign's own budget, level
 * `campaign`), so Meta's IG and FB rows of one ad set share one budget. A
 * file records ONE date — its last — because an export carries the budget
 * as of the moment it was exported. Two observations of one (owner, date):
 * the latest `created_at` wins. Rolling back the batch deletes its rows
 * (app/actions/rollback.ts); a pure-update upsert opens no batch, so its
 * observations carry NULL. Deleting the campaign cascades.
 */
export const campaignBudgetObservations = pgTable(
  "campaign_budget_observations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    parentId: uuid("parent_id")
      .notNull()
      .references(() => parentCampaigns.id, { onDelete: "cascade" }),
    adsetName: text("adset_name"),
    level: varchar("level", { length: 16, enum: budgetLevelEnum }).notNull(),
    date: date("date").notNull(),
    amount: numeric("amount", { precision: 14, scale: 4 }).notNull(),
    uploadBatchId: uuid("upload_batch_id").references((): AnyPgColumn => uploadBatches.id),
    recordedByUserId: uuid("recorded_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // A campaign's history (its page, the lists' latest budget).
    accountParentDateIdx: index("cbo_account_parent_date_idx").on(
      t.accountId,
      t.parentId,
      t.date,
    ),
    // Rollback deletes a batch's observations.
    batchIdx: index("cbo_batch_idx").on(t.uploadBatchId),
  }),
);

/**
 * AD SETS — the table is still named `campaigns` (see "TWO LEVELS" in
 * lib/campaign.ts). Like creatives, an ad set must exist here before any
 * upload can reference it — otherwise renaming it at the source would
 * silently spawn a new one. `name` is the FULL stored name produced by
 * lib/campaign.buildCampaignName ("Campaign ➤ Ad Set" + " (IG)"/" (FB)" for
 * Instagram/Facebook), so upload validation matches it byte-for-byte. Unique
 * per account; one name lives on exactly one platform (see the E060 guard).
 */
export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: text("name").notNull(),
    /**
     * The campaign this ad set belongs to, and the ad set's own name (the part
     * of `name` after the first " ➤ ", without the platform tag). REQUIRED
     * since the contract migration (`campaigns_parent_not_null`, 2026-11-24):
     * an ad set without a campaign cannot exist. Backfilled by
     * `parent_campaigns_reconcile`, written by every app path since. NO
     * cascade — a campaign is deleted through `deleteParentCampaign`, records
     * first.
     */
    parentId: uuid("parent_id")
      .notNull()
      .references(() => parentCampaigns.id),
    adsetName: text("adset_name").notNull(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    objective: varchar("objective", { length: 16, enum: campaignObjectiveEnum })
      .notNull()
      .default("Sales"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountNameIdx: uniqueIndex("campaigns_account_name_idx").on(t.accountId, t.name),
    accountPlatformIdx: index("campaigns_account_platform_idx").on(
      t.accountId,
      t.platform,
    ),
    // The Campaigns objective filter and the objective exclusion rules (W3-8).
    accountObjectiveIdx: index("campaigns_account_objective_idx").on(
      t.accountId,
      t.objective,
    ),
    // A campaign's ad sets: its page, its roll-ups, its delete.
    accountParentIdx: index("campaigns_account_parent_idx").on(t.accountId, t.parentId),
  }),
);

/**
 * Landing pages (2026-10) — the registry behind the `@code` suffix an ad name
 * carries when its traffic goes somewhere other than the product's own page
 * (see lib/landing-code.ts). Like campaigns, a code must be registered before
 * an upload may reference it (E023). `code` is stored WITHOUT the `@`, unique
 * per account (the action also refuses a case-only variant, so `LP2` and
 * `lp2` can never both exist); once a record points here the code is locked
 * and the row can't be deleted — the FK on performance_records has no cascade.
 */
export const landingPages = pgTable(
  "landing_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 255 }).notNull(),
    code: varchar("code", { length: 64 }).notNull(),
    description: varchar("description", { length: 200 }),
    url: text("url").notNull(),
    /**
     * The product this page sells (2026-10-29). REQUIRED by the registry on
     * every create and edit; NULLABLE in the column only for pages that
     * predate it and that the backfill (migration 0065) could not settle —
     * the registry marks those "Needs a product" until someone picks one.
     * Uploads refuse an ad whose creative's product differs (E024), so the
     * product page and its landing pages compare like with like on Trends →
     * LPs.
     */
    productId: uuid("product_id").references(() => products.id),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountCodeIdx: uniqueIndex("landing_pages_account_code_idx").on(t.accountId, t.code),
    productIdx: index("landing_pages_product_idx").on(t.productId),
  }),
);

export const creativeAngles = pgTable(
  "creative_angles",
  {
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id, { onDelete: "cascade" }),
    angle: varchar("angle", { length: 64 }).notNull(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.creativeId, t.angle] }),
    angleIdx: index("creative_angles_angle_idx").on(t.angle),
  }),
);

/**
 * Manual per-(creative, platform) TERMINATION — the only manual lever in the
 * dynamic creative-status model. A row means "this creative is Terminated on
 * this platform": sticky, and it overrides the spend-derived Active/Pause logic
 * until removed. No row = automatic status. Reactivating deletes the row.
 * account_id is carried (and scoped) even though creative_id already implies
 * the account, so termination reads/writes stay first-class account-scoped.
 */
export const creativePlatformOverrides = pgTable(
  "creative_platform_overrides",
  {
    accountId: accountId(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id, { onDelete: "cascade" }),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    terminatedAt: timestamp("terminated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    terminatedByUserId: uuid("terminated_by_user_id").references(() => users.id),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.creativeId, t.platform] }),
    accountIdx: index("cpo_account_idx").on(t.accountId),
  }),
);

/**
 * Angle vocabulary — the managed set of angles, like products. Creatives still
 * store their assignments in `creative_angles` (by string); this table is the
 * canonical list admins curate. Renaming an angle here cascades to
 * `creative_angles`; deleting removes the assignments too.
 */
export const angles = pgTable(
  "angles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 64 }).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    accountNameIdx: uniqueIndex("angles_account_name_idx").on(t.accountId, t.name),
  }),
);

/**
 * Singleton config for the creative rating shown on /summary. One global row
 * (id = 1). A creative's rating is derived live from its ROAS, gated by a
 * minimum spend:
 *   spend < minSpend            → N/A   (not enough spend to judge)
 *   ROAS >= goodRoas            → Good
 *   ROAS >= decentRoas          → Decent
 *   otherwise (has spend)       → Bad
 * Applied identically to each platform's own values and the blended total.
 * Edited from /admin/catalog?tab=rating (admin only).
 */
export const ratingRules = pgTable(
  "rating_rules",
  {
    // One default-rating row per brand (was a global id=1 singleton).
    accountId: accountId(),
    minSpend: numeric("min_spend", { precision: 14, scale: 2 }).notNull().default("300"),
    goodRoas: numeric("good_roas", { precision: 10, scale: 2 }).notNull().default("4"),
    decentRoas: numeric("decent_roas", { precision: 10, scale: 2 }).notNull().default("2"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.accountId] }),
  }),
);

/**
 * Per-platform overrides for the rating cutoffs. The `rating_rules` row above
 * is the DEFAULT (used for the blended total and any platform without a row
 * here); a row in this table customizes one platform's thresholds. One row per
 * (brand, platform).
 */
export const platformRatingRules = pgTable(
  "platform_rating_rules",
  {
    accountId: accountId(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    minSpend: numeric("min_spend", { precision: 14, scale: 2 }).notNull().default("300"),
    goodRoas: numeric("good_roas", { precision: 10, scale: 2 }).notNull().default("4"),
    decentRoas: numeric("decent_roas", { precision: 10, scale: 2 }).notNull().default("2"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.accountId, t.platform] }),
  }),
);

export const uploadBatches = pgTable(
  "upload_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id")
      .notNull()
      .references(() => users.id),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    rowsImported: integer("rows_imported").notNull(),
    /**
     * Rows this upload UPDATED in place (an upsert matching records already
     * there). Since 2026-12 (Ads list 15.20) every upload opens a batch, so an
     * update-only file leaves a line in the history too; its rows stay owned
     * by the batches that inserted them, and it has nothing of its own to
     * roll back. NULL on a batch from before then: its updates were never
     * recorded, and a 0 would read as a fact.
     */
    rowsUpdated: integer("rows_updated"),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackByUserId: uuid("rolled_back_by_user_id").references(() => users.id),
  },
  (t) => ({
    // The uploads page filters by account and sorts newest-first on every visit.
    accountUploadedIdx: index("upload_batches_account_uploaded_idx").on(
      t.accountId,
      t.uploadedAt.desc(),
    ),
  }),
);

/**
 * Per-platform CSV header → internal-field mappings. Admin-editable from
 * /admin/platforms so the team can tune the mapping when a real export
 * shows up without touching the codebase.
 *
 * Each row is one candidate header string for one (platform, internal_field).
 * The validation pipeline iterates the rows in priority order and picks the
 * first that case-insensitively matches a header in the uploaded CSV.
 */
export const platformFieldMappings = pgTable(
  "platform_field_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    internalField: varchar("internal_field", { length: 32 }).notNull(),
    headerName: varchar("header_name", { length: 255 }).notNull(),
    priority: integer("priority").notNull().default(0),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    uniq: uniqueIndex("pfm_unique_idx").on(
      t.accountId,
      t.platform,
      t.internalField,
      t.headerName,
    ),
    platformIdx: index("pfm_platform_idx").on(t.platform),
  }),
);

/**
 * Holds the validated rows between the validate→commit two-step. TTL is
 * enforced lazily at lookup time; expired rows linger until a sweep runs.
 *
 * In production this can move to Vercel KV. The schema column shape stays.
 */
export const uploadValidationSessions = pgTable(
  "upload_validation_sessions",
  {
    token: uuid("token").primaryKey().defaultRandom(),
    accountId: accountId(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id")
      .notNull()
      .references(() => users.id),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => ({
    expiresIdx: index("uvs_expires_idx").on(t.expiresAt),
  }),
);

/**
 * Remembered FILTER preferences — the date range's behaviour, generalized
 * (migration 0049). One row per (user, brand, filter key); `values` is the
 * param's comma-separated parts, so the resolver can hand a page exactly the
 * string the URL would have carried.
 *
 * PER BRAND BY DESIGN: switching brands shows that brand's remembered filters,
 * and a brand you have never filtered starts at the page defaults. Sharing
 * across pages is by KEY — `platforms`/`productIds`/`stages` are the same
 * question everywhere they appear, while `objectives` exists only where a page
 * declares it. A cleared filter DELETES its row, which is what stops a filter
 * resurrecting on the next bare navigation.
 *
 * Deliberately NOT audited: preference churn is noise, the same reasoning as
 * notification reads. Tenant table (§4.1).
 */
export const userFilterPrefs = pgTable(
  "user_filter_prefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    /** The URL param name — `platforms`, `stages`, `productIds`… */
    filterKey: varchar("filter_key", { length: 32 }).notNull(),
    /** The param's parts; an empty set is never stored (the row is deleted). */
    values: text("values").array().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Also the read's index: one lookup per (user, brand) serves every key.
    userAccountKeyUnique: uniqueIndex("user_filter_prefs_user_account_key_idx").on(
      t.userId,
      t.accountId,
      t.filterKey,
    ),
  }),
);

/**
 * Remembered TABLE COLUMNS (2026-10, phase 1) — which columns a user hides and
 * in what order, per table, per brand. The filters' architecture applied to the
 * other half of a table's state (`user_filter_prefs` is the sibling).
 *
 * HIDDEN-KEY SEMANTICS, like the per-browser menu this replaces: `hidden` lists
 * what is OFF, so a column added later is visible to everyone rather than
 * missing for anyone who had ever touched the menu. `col_order` holds only the
 * non-pinned keys and is MERGED against today's config on read
 * (`mergeColumnOrder`), so a stale order neither drops a new column nor
 * resurrects a deleted one. Reset DELETES the row — the filters' rule, and what
 * stops a preference resurrecting itself.
 *
 * `table_key` is validated against the `TABLE_KEYS` registry in
 * `lib/table-columns.ts` before any write, so the table cannot fill with junk.
 * Deliberately NOT audited: preference churn, like filters and notification
 * reads. Tenant table (§4.1).
 */
/**
 * A person's own Canvas (2026-12, Ads list 8.18–8.21): where they moved the
 * network layout's boxes — one map per level, node id → [x, y] — and which
 * numbers a box shows. One row per (person, brand). Personal arrangement, not
 * data: the graph itself stays facts, never edited.
 */
export const userCanvasPrefs = pgTable(
  "user_canvas_prefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    /** Ad sets level (`c:` and `k:` node ids). */
    adsetPositions: jsonb("adset_positions").notNull().default(sql`'{}'::jsonb`),
    /** Campaigns level (`p:` and `k:` node ids). */
    campaignPositions: jsonb("campaign_positions").notNull().default(sql`'{}'::jsonb`),
    /** The ticked box numbers; NULL = never chosen (the default). */
    boxFields: text("box_fields").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Also the read's index: the page reads one row per (person, brand).
    userAccountUnique: uniqueIndex("user_canvas_prefs_user_account_idx").on(t.userId, t.accountId),
  }),
);

export const userTablePrefs = pgTable(
  "user_table_prefs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    /** A key from the TABLE_KEYS registry — "campaigns", "store-orders"… */
    tableKey: varchar("table_key", { length: 48 }).notNull(),
    /** Column keys that are OFF. Absent = visible. */
    hidden: text("hidden").array().notNull(),
    /** The non-pinned column order. Empty = the config's own order. */
    colOrder: text("col_order").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Also the read's index: one lookup per (user, brand) serves every table.
    userAccountTableUnique: uniqueIndex("user_table_prefs_user_account_table_idx").on(
      t.userId,
      t.accountId,
      t.tableKey,
    ),
  }),
);

/**
 * Saved "Views" — named snapshots of a page's full filter/column/sort
 * configuration, stored as the raw URL query string. Team-visible (this is
 * an internal tool, so a teammate's "High-ROAS" view is useful to everyone);
 * deletable by the owner or an admin.
 *
 * `page` lets the table be reused beyond Summary later (Trends, Library…).
 * `query` is the searchParams string sans leading "?", e.g.
 * "platforms=meta,tiktok&metricFilters=total:roas:gte:2".
 */
export const summaryViews = pgTable(
  "summary_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    page: varchar("page", { length: 32 }).notNull().default("summary"),
    name: varchar("name", { length: 120 }).notNull(),
    query: text("query").notNull(),
    /** At most one default per (user, page) — each user has their own default
     *  landing config. Enforced by the partial unique index below. */
    isDefault: boolean("is_default").notNull().default(false),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pageIdx: index("summary_views_page_idx").on(t.page),
    ownerIdx: index("summary_views_owner_idx").on(t.ownerUserId),
    uniqOwnerName: uniqueIndex("summary_views_owner_name_idx").on(
      t.accountId,
      t.ownerUserId,
      t.page,
      t.name,
    ),
    // One default per (account, user, page) — partial unique index over
    // is_default. Per-user so each teammate keeps their own default view.
    oneDefaultPerUserPage: uniqueIndex("summary_views_default_idx")
      .on(t.accountId, t.ownerUserId, t.page)
      .where(sql`${t.isDefault}`),
  }),
);

/**
 * Append-only audit trail. Every mutation in the system writes one row.
 *
 * Design notes:
 * - `actor_user_id` is nullable: a few events (failed sign-ins, system tasks)
 *   have no authenticated actor. We capture the attempted email in `meta`.
 * - `entity_id` is nullable + untyped (text rather than uuid) because audit
 *   targets aren't always uuids — e.g. upload batches use uuid but a sign-in
 *   event references a user by email string before we know who they are.
 * - `entity_label` is denormalized at write time so the feed renders even
 *   after the entity is deleted (e.g. a rolled-back batch, a renamed creative).
 * - `meta` jsonb holds action-specific extras (from/to status, row counts,
 *   reasons, etc.). Shape is per-action — see lib/audit.ts AUDIT_ACTIONS.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    accountId: accountId(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorUserId: uuid("actor_user_id").references(() => users.id),
    action: varchar("action", { length: 64 }).notNull(),
    entityType: varchar("entity_type", { length: 32 }).notNull(),
    entityId: text("entity_id"),
    entityLabel: varchar("entity_label", { length: 255 }),
    meta: jsonb("meta"),
  },
  (t) => ({
    // The audit feed filters by account and pages by id DESC; the table is
    // append-only and grows forever, so the account-leading index matters.
    accountIdIdx: index("audit_account_id_idx").on(t.accountId, t.id.desc()),
    atIdx: index("audit_at_idx").on(t.at),
    actorIdx: index("audit_actor_idx").on(t.actorUserId),
    entityIdx: index("audit_entity_idx").on(t.entityType, t.entityId),
    actionIdx: index("audit_action_idx").on(t.action),
    // The sign-in throttle (D2, 2026-10-23) counts one email's FAILED
    // sign-ins inside a 15-minute window on every sign-in attempt — partial,
    // so it stays as small as the failures themselves.
    signinFailedIdx: index("audit_signin_failed_idx")
      .on(t.entityLabel, t.at)
      .where(sql`${t.action} = 'auth.signin_failed'`),
    // …and since F1 (2026-10-24) it counts them per (email, network address),
    // the address read from `meta->>'ip'`. The email-only index above still
    // serves the no-address fallback, which counts across every address.
    signinFailedIpIdx: index("audit_signin_failed_ip_idx")
      .on(t.entityLabel, sql`(${t.meta} ->> 'ip')`, t.at)
      .where(sql`${t.action} = 'auth.signin_failed'`),
  }),
);

/**
 * What each audit event TOUCHED (2026-11) — the link from the brand's audit
 * trail to the per-entity Activity history of a creative, a campaign or a
 * budget month. One row per (event, entity); an event touching 40 creatives
 * writes 40 rows. Written ONLY by `writeAudit` (lib/audit.ts), in the same
 * transaction as its audit row; the writer resolves what it touched INSIDE its
 * own transaction, before any delete, so a rollback or a delete still names
 * what it removed.
 *
 * `entity_id` is text, not a FK: a creative or campaign is a uuid that may
 * since have been deleted (its history must outlive it), a budget month is
 * `YYYY-MM`. The read index leads with the account and the entity and pages
 * by event id DESC — the history panel's exact shape.
 */
export const auditEventEntities = pgTable(
  "audit_event_entities",
  {
    auditEventId: bigint("audit_event_id", { mode: "number" })
      .notNull()
      .references(() => auditEvents.id, { onDelete: "cascade" }),
    accountId: accountId(),
    entityType: varchar("entity_type", { length: 16, enum: auditTouchEntityEnum }).notNull(),
    entityId: text("entity_id").notNull(),
  },
  (t) => ({
    eventEntityUq: uniqueIndex("audit_event_entities_uq").on(
      t.auditEventId,
      t.entityType,
      t.entityId,
    ),
    entityReadIdx: index("audit_event_entities_entity_idx").on(
      t.accountId,
      t.entityType,
      t.entityId,
      t.auditEventId.desc(),
    ),
  }),
);

export const performanceRecords = pgTable(
  "performance_records",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    accountId: accountId(),
    creativeId: uuid("creative_id")
      .notNull()
      .references(() => creatives.id),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    date: date("date").notNull(),
    /**
     * The campaign identity — FK to the registered campaigns row. Part of the
     * dedup key (creative, platform, campaign, date). The campaign's display
     * name comes from the joined campaigns.name (the old denormalized
     * campaign_name text column was dropped in migration 0024).
     */
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id),
    /**
     * The landing page this row's ad sent traffic to — the `@code` suffix on
     * the ad name (lib/landing-code.ts). NULL = the product's own page. Part
     * of the record identity: the same creative may run to two pages in one
     * ad set on one day. NO cascade — a landing page in use can't be deleted.
     */
    landingPageId: uuid("landing_page_id").references(() => landingPages.id),
    spend: numeric("spend", { precision: 14, scale: 4 }).notNull(),
    impressions: integer("impressions").notNull(),
    clicks: integer("clicks").notNull(),
    conversions: integer("conversions"),
    conversionValue: numeric("conversion_value", { precision: 14, scale: 4 }),
    landingPageViews: integer("landing_page_views"),
    // Mid-funnel commerce events — populated where the platform reports them;
    // null otherwise. Plain event counts, aggregated via SUM like conversions.
    // Presentation in the UI is intentionally deferred — schema only for now.
    addToCart: integer("add_to_cart"),
    addPayment: integer("add_payment"),
    // Video view funnel — populated for video creatives only; null for
    // image/slides so they're excluded from video-rate math.
    videoViews2s: integer("video_views_2s"),
    videoViews25: integer("video_views_25"),
    videoViews50: integer("video_views_50"),
    videoViews75: integer("video_views_75"),
    videoViews100: integer("video_views_100"),
    rawPayload: jsonb("raw_payload").notNull(),
    uploadBatchId: uuid("upload_batch_id")
      .notNull()
      .references(() => uploadBatches.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),

    excludedFromAggregates: boolean("excluded_from_aggregates").notNull().default(false),
    excludedReason: text("excluded_reason"),
    excludedByUserId: uuid("excluded_by_user_id").references(() => users.id),
    excludedAt: timestamp("excluded_at", { withTimezone: true }),
    /**
     * Exclusion provenance (2026-09). Who flipped `excluded_from_aggregates`:
     * 'manual' (the per-record action) or 'rule' (the exclusion-rules engine,
     * `excluded_rule_id` says which). NULL only when not excluded. The two
     * writers never overwrite each other: a rule skips already-excluded rows,
     * and manual un-exclude refuses rows with source='rule'. FK has NO cascade
     * on purpose — rule deactivation/deletion un-applies its rows in code first.
     */
    excludedSource: varchar("excluded_source", {
      length: 8,
      enum: ["manual", "rule"],
    }),
    excludedRuleId: uuid("excluded_rule_id").references(() => exclusionRules.id),
    /**
     * Set ONLY by the upsert UPDATE path (`bulkUpdateMetricValues`). NULL means
     * "never overwritten since import", so a rollback can tell which of a
     * batch's rows a LATER upload has since revised — deleting those throws
     * away the newer values too, which the confirm dialog warns about.
     */
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (t) => ({
    // Unique on the FULL identity. The same creative can run on the same
    // platform/date across different campaigns (allowed), and within one
    // campaign to different landing pages (2026-10), but not the same pair
    // twice. NULLS NOT DISTINCT: two main-page rows (landing_page_id NULL)
    // for one (creative, platform, campaign, date) are still a duplicate.
    // A constraint, not an index, because only drizzle's unique() builder
    // can say NULLS NOT DISTINCT; Postgres backs it with the same btree.
    identityUq: unique("perf_identity_uq")
      .on(t.creativeId, t.platform, t.campaignId, t.date, t.landingPageId)
      .nullsNotDistinct(),
    // The landing-page lock and delete guard ask "does any record use it?".
    landingPageIdx: index("perf_landing_page_idx").on(t.landingPageId),
    accountDateIdx: index("perf_account_date_idx").on(t.accountId, t.date),
    // Speeds the per-campaign queries (campaign detail + the campaigns table),
    // which filter by (account_id, campaign_id, date).
    accountCampaignIdDateIdx: index("perf_account_campaign_id_date_idx").on(
      t.accountId,
      t.campaignId,
      t.date,
    ),
    // (No `(platform, date)` index: every read is account-scoped, and
    // `perf_account_platform_date_idx` below leads with the account — the
    // brand-less one only slowed every write. Dropped by the audit, 2026-12-05.)
    // The per-platform freshness reads (W2-9, 2026-10): `platformHorizons()`
    // and the first-day reads ask MAX/MIN(date) PER PLATFORM for one brand,
    // with no `spend > 0` predicate, so the partial indexes below can't serve
    // them and a GROUP BY scanned every row of the brand. One index probe per
    // platform instead (the queries iterate the platform list).
    accountPlatformDateIdx: index("perf_account_platform_date_idx").on(
      t.accountId,
      t.platform,
      t.date,
    ),
    batchIdx: index("perf_upload_batch_idx").on(t.uploadBatchId),
    excludedRuleIdx: index("perf_excluded_rule_idx").on(t.excludedRuleId),
    // PARTIAL indexes matching the shape nearly every read has: account-scoped,
    // non-excluded, real spend. The predicate is the aggregate default (see the
    // Aggregation rules) and the status scans' `spend > 0`, so the index holds
    // only rows those queries can return — much smaller than the full table,
    // and it covers the ORDER BY without a sort.
    accountPlatformDateActiveIdx: index("perf_account_platform_date_active_idx")
      .on(t.accountId, t.platform, t.date.desc())
      .where(sql`${t.spend} > 0 AND ${t.excludedFromAggregates} = false`),
    accountCreativePlatformDateActiveIdx: index(
      "perf_account_creative_platform_date_active_idx",
    )
      .on(t.accountId, t.creativeId, t.platform, t.date)
      .where(sql`${t.spend} > 0 AND ${t.excludedFromAggregates} = false`),
  }),
);

/**
 * Rule-based exclusions (2026-09) — account-global config rows that flip
 * `performance_records.excluded_from_aggregates` for everything matching the
 * rule ("materialized with provenance": the engine in lib/exclusion-rules.ts
 * stamps `excluded_source='rule'` + `excluded_rule_id`; aggregate queries stay
 * untouched). Exactly ONE target column is set, matching `kind` (validated in
 * code; enforced-ish by the per-kind partial unique indexes). `active` is a
 * GLOBAL switch — deactivating un-applies the rule for every user. Newly
 * imported records are stamped against active rules inside the commit
 * transaction. Deleting a targeted campaign/creative deletes its rules.
 */
export const exclusionRules = pgTable(
  "exclusion_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    kind: varchar("kind", { length: 24, enum: exclusionRuleKindEnum }).notNull(),
    /** kind='campaign_objective' → which objective. */
    objective: varchar("objective", { length: 16, enum: campaignObjectiveEnum }),
    /** kind='campaign' → which AD SET (a `campaigns` row). */
    campaignId: uuid("campaign_id").references(() => campaigns.id),
    /** kind='creative' → which creative. */
    creativeId: uuid("creative_id").references(() => creatives.id),
    /**
     * kind='parent_campaign' → which CAMPAIGN (2026-11): the rule covers every
     * ad set under it, the ones added later included. No cascade, like its
     * siblings — `deleteParentCampaignRows` drops the rule in its transaction.
     */
    parentCampaignId: uuid("parent_campaign_id").references(() => parentCampaigns.id),
    active: boolean("active").notNull().default(true),
    note: varchar("note", { length: 200 }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Exactly the kind-matching target column is set (also validated in code
    // by validateRuleTarget — this is the DB backstop).
    oneTargetCheck: check(
      "exclusion_rules_one_target_check",
      sql`(
        (${t.kind} = 'campaign_objective' AND ${t.objective} IS NOT NULL AND ${t.campaignId} IS NULL AND ${t.creativeId} IS NULL AND ${t.parentCampaignId} IS NULL) OR
        (${t.kind} = 'campaign' AND ${t.campaignId} IS NOT NULL AND ${t.objective} IS NULL AND ${t.creativeId} IS NULL AND ${t.parentCampaignId} IS NULL) OR
        (${t.kind} = 'creative' AND ${t.creativeId} IS NOT NULL AND ${t.objective} IS NULL AND ${t.campaignId} IS NULL AND ${t.parentCampaignId} IS NULL) OR
        (${t.kind} = 'parent_campaign' AND ${t.parentCampaignId} IS NOT NULL AND ${t.objective} IS NULL AND ${t.campaignId} IS NULL AND ${t.creativeId} IS NULL)
      )`,
    ),
    // One rule per target per account (partial per kind, since the target
    // column differs by kind).
    accountObjectiveUnique: uniqueIndex("exclusion_rules_account_objective_idx")
      .on(t.accountId, t.objective)
      .where(sql`${t.kind} = 'campaign_objective'`),
    accountCampaignUnique: uniqueIndex("exclusion_rules_account_campaign_idx")
      .on(t.accountId, t.campaignId)
      .where(sql`${t.kind} = 'campaign'`),
    accountCreativeUnique: uniqueIndex("exclusion_rules_account_creative_idx")
      .on(t.accountId, t.creativeId)
      .where(sql`${t.kind} = 'creative'`),
    accountParentCampaignUnique: uniqueIndex("exclusion_rules_account_parent_campaign_idx")
      .on(t.accountId, t.parentCampaignId)
      .where(sql`${t.kind} = 'parent_campaign'`),
  }),
);

/**
 * Budget module (2026-09) — monthly spend plan per platform → objective, in
 * USD. `month` is always the FIRST of the month. Actuals come straight from
 * `performance_records` for the month WITHOUT any exclusion filtering (raw
 * totals — a standing product decision; see tech-spec §Budget). Tenant table
 * (§4.1 invariants).
 */
export const budgetAllocations = pgTable(
  "budget_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** First day of the planned month (e.g. 2026-09-01). */
    month: date("month").notNull(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    /**
     * Budget's OWN objective axis (`BUDGET_OBJECTIVES`) — coarser than the
     * campaign vocabulary, so a campaign-objective rename can never strand a
     * budget row again. Still a plain varchar; migration 0041 remapped the
     * legacy campaign values into these buckets.
     */
    objective: varchar("objective", { length: 16, enum: BUDGET_OBJECTIVES }).notNull(),
    /** Planned spend for the month, USD. */
    plannedSpend: numeric("planned_spend", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountMonthComboUnique: uniqueIndex("budget_allocations_account_month_combo_idx").on(
      t.accountId,
      t.month,
      t.platform,
      t.objective,
    ),
  }),
);

/**
 * Month-level budget targets — today just the planned revenue (SAR, matching
 * the store's currency; never converted). A separate month-grain table so
 * future month-level targets (e.g. planned orders) slot in without remodeling.
 */
export const budgetTargets = pgTable(
  "budget_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** First day of the target month. */
    month: date("month").notNull(),
    plannedRevenueSar: numeric("planned_revenue_sar", { precision: 14, scale: 2 }).notNull(),
    /**
     * The month's reserve (USD) — part of the TOTAL budget, carved out and
     * not yet allocated to a platform/objective. Tracked against the month's
     * UNPLANNED actual spend; deliberately OUTSIDE the day-weight curve and
     * pacing, which pace the ALLOCATED plan only.
     */
    reserveSpendUsd: numeric("reserve_spend_usd", { precision: 12, scale: 2 })
      .notNull()
      .default("0"),
    /**
     * How the month is planned (`PLAN_MODES`, migration 0048): `curve` (the
     * editor + day-weight curve) or `daily` (explicit day cells in
     * `budget_plan_days`, uploaded from a sheet). No row = curve.
     */
    planMode: varchar("plan_mode", { length: 8, enum: PLAN_MODES })
      .notNull()
      .default("curve"),
    /**
     * The daily-mode revenue link: SAR revenue per SAR of spend — the brand's
     * ROAS convention (`roasThroughRate`), so revenue on day d = spend_d (USD)
     * × target_roas × usd_to_sar_rate. NULL in curve mode, and in a daily month
     * with no revenue target.
     */
    // 8 dp so a TYPED revenue target survives the round trip: at 4 dp,
    // SAR 100,000 over $11k of spend read back as SAR 100,000.99.
    targetRoas: numeric("target_roas", { precision: 14, scale: 8 }),
    /**
     * SAR per day (index 0 = day 1) of a day-by-day month edited in the planner
     * (2026-12-24): days kept from before the edit keep their own target, so
     * one ROAS can't express the month. Wins over `target_roas`. NULL in curve
     * mode and on a month straight from a sheet.
     */
    dayRevenueSar: jsonb("day_revenue_sar"),
    /**
     * Day numbers left for later (2026-12-25): not a day off, so what is spent
     * there gets no verdict. Only days that carry no money (`keptUnplanned`).
     * NULL = every day is planned.
     */
    unplannedDays: jsonb("unplanned_days"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountMonthUnique: uniqueIndex("budget_targets_account_month_idx").on(
      t.accountId,
      t.month,
    ),
  }),
);

/**
 * Day-weight overrides for the Budget plan curve. Only NON-1 weights are
 * stored — an absent day means weight 1, so a month with no rows is exactly
 * the linear v1 curve. Weights (code-validated 0..1000, 0 = a day off) normalize into a
 * fraction-of-month curve that drives BOTH spend and revenue pacing/projection
 * (one curve — user decision). Tenant table (§4.1).
 */
export const budgetDayWeights = pgTable(
  "budget_day_weights",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** First day of the month the weight belongs to. */
    month: date("month").notNull(),
    /** Day of month, 1..31 (code-validated ≤ the month's real length). */
    day: smallint("day").notNull(),
    /** 0 = a day off … 1000; six decimals so a typed amount lands to the cent
     *  (`WEIGHT_DECIMALS` in lib/budget.ts — keep the two in step). */
    weight: numeric("weight", { precision: 12, scale: 6 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountMonthDayUnique: uniqueIndex("budget_day_weights_account_month_day_idx").on(
      t.accountId,
      t.month,
      t.day,
    ),
  }),
);

/**
 * Day-grain plan cells (migration 0048) — the truth of a `daily`-mode month:
 * planned spend (USD) per day × platform × budget bucket. Values land ONLY via
 * the sheet upload (and copy / restore of a daily plan); the month's
 * `budget_allocations` are kept as their derived SUMS by the one plan writer,
 * so every monthly-total consumer keeps working. A curve-mode write clears the
 * month's rows (the revision keeps them). Sparse: a zero cell is not stored.
 * Tenant table (§4.1).
 */
export const budgetPlanDays = pgTable(
  "budget_plan_days",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** First day of the month (the module's monthStartIso convention). */
    month: date("month").notNull(),
    /** Day of month, 1..31 (code-validated ≤ the month's real length). */
    day: smallint("day").notNull(),
    platform: varchar("platform", { length: 16, enum: platformEnum }).notNull(),
    objective: varchar("objective", { length: 16, enum: BUDGET_OBJECTIVES }).notNull(),
    plannedSpend: numeric("planned_spend", { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Also the month read's index: (account_id, month) is its leading prefix.
    accountMonthDayComboUnique: uniqueIndex("budget_plan_days_account_month_day_combo_idx").on(
      t.accountId,
      t.month,
      t.day,
      t.platform,
      t.objective,
    ),
  }),
);

/**
 * Extra costs (2026-12-24) — marketing money no platform upload reports: an
 * influencer deal, a partnership ad. A record of its own beside the plan, never
 * a rewrite of it (see lib/budget-costs.ts for the rules). `days`, `platforms`
 * and `sources` are validated on write and on read (`extraCostPartsSchema`);
 * amounts are in `currency`, `revenue_sar` in SAR. `first_day` / `last_day`
 * mirror `days` so a range read never opens the jsonb. A cancelled cost keeps
 * its row; deleting one is for a mistake. Tenant table (§4.1).
 */
export const budgetExtraCosts = pgTable(
  "budget_extra_costs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: text("name").notNull(),
    note: text("note"),
    currency: varchar("currency", { length: 3, enum: COST_CURRENCIES }).notNull(),
    funding: varchar("funding", { length: 16, enum: COST_FUNDINGS }).notNull(),
    /** `[{ date, amount }]`, ascending — the sum is the planned amount. */
    days: jsonb("days").notNull(),
    firstDay: date("first_day").notNull(),
    lastDay: date("last_day").notNull(),
    /** `[{ key: platform, amount }]`; empty = no platform. */
    platforms: jsonb("platforms").notNull(),
    /** `[{ key: platform | "reserve", amount }]`; `from_plan` only. */
    sources: jsonb("sources").notNull(),
    /** First plan day the money may come off; null = the whole month. */
    takeFrom: date("take_from"),
    /** What an on-top cost adds to the revenue target, SAR. */
    revenueSar: numeric("revenue_sar", { precision: 14, scale: 2 }).notNull().default("0"),
    /** What was really paid, when it differs from the plan (in `currency`). */
    paidAmount: numeric("paid_amount", { precision: 14, scale: 2 }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // Every read is "the costs touching this range", newest days first.
    accountLastFirstIdx: index("budget_extra_costs_account_last_first_idx").on(
      t.accountId,
      t.lastDay,
      t.firstDay,
    ),
  }),
);

/**
 * Plan revisions — an append-only snapshot of a month's plan taken AFTER every
 * write that changes it (save, copy-from-month, restore). The Plan tab is a
 * pure planning surface with no locking, so this is the safety net: any past
 * state can be inspected, diffed against the current plan, and restored.
 *
 * `snapshot` holds the whole plan as it stood — allocations, revenue target,
 * reserve, and day weights — so a restore needs no other table. It is
 * re-validated through `planSchema` before being applied, so a snapshot written
 * before a future vocabulary change fails loudly instead of half-applying.
 * Tenant table (§4.1).
 */
export const budgetPlanRevisions = pgTable(
  "budget_plan_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** First day of the month this revision belongs to. */
    month: date("month").notNull(),
    /** The plan AFTER the save — see BudgetPlanSnapshot in validators/budget. */
    snapshot: jsonb("snapshot").notNull(),
    /** Optional one-line "what changed?" the author typed next to Save. */
    note: text("note"),
    /** Nullable + SET NULL: a revision outlives the person who saved it. */
    savedBy: uuid("saved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // The drawer reads one month, newest first — exactly this index.
    accountMonthCreatedIdx: index("budget_plan_revisions_account_month_created_idx").on(
      t.accountId,
      t.month,
      t.createdAt.desc(),
    ),
  }),
);

// =====================================================================
// Store module — manual Salla order uploads (NEW; parallel to the ads
// pipeline above, which it must NOT touch). Grain = one row per order.
// Currency is SAR throughout; never converted to USD in this module.
// =====================================================================

/**
 * Config for store-order fields — the THREE core fields (seeded per account,
 * keys locked by `CORE_KEYS` in store/fields.ts: order_id/order_date/
 * total_amount) plus admin-defined custom fields. `headers` are the accepted
 * file headers for EXPLICIT mapping (matched case-insensitively after trim — no
 * auto-detection). A custom field can be `required`; core fields are always
 * required. `type` and `key` of core rows are immutable (only label + headers
 * are editable). Upload validation derives its rules entirely from these rows.
 */
export const storeOrderFields = pgTable(
  "store_order_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** Stable slug — the key under which a value lands in `store_orders.attributes`. */
    key: varchar("key", { length: 48 }).notNull(),
    label: varchar("label", { length: 64 }).notNull(),
    type: varchar("type", { length: 8, enum: storeFieldTypeEnum }).notNull(),
    required: boolean("required").notNull().default(false),
    /**
     * RETIRED 2026-08 — no longer read anywhere. Every field is now offered in
     * the Orders table's Columns menu; visibility is each viewer's per-browser
     * choice. Kept as a dead column (additive-only rule; like `creatives.status`)
     * for a later cleanup migration. Do NOT reintroduce reads of it.
     */
    showInTable: boolean("show_in_table").notNull().default(true),
    /** Accepted file headers (case-insensitive, trimmed). Explicit mapping only. */
    headers: text("headers").array().notNull().default(sql`'{}'::text[]`),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountKeyUnique: uniqueIndex("store_order_fields_account_key_idx").on(
      t.accountId,
      t.key,
    ),
  }),
);

/**
 * One store-order upload. Separate from the ads `upload_batches` (different
 * domain — no platform). `rowsInserted` drives batch rollback (deletes only
 * this batch's INSERTED rows); `rowsUpdated` (upsert only) is NOT rollback-able,
 * same caveat as the ads upsert.
 */
export const storeUploadBatches = pgTable(
  "store_upload_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    fileName: varchar("file_name", { length: 255 }).notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id")
      .notNull()
      .references(() => users.id),
    rowsInserted: integer("rows_inserted").notNull().default(0),
    rowsUpdated: integer("rows_updated").notNull().default(0),
    upsert: boolean("upsert").notNull().default(false),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackByUserId: uuid("rolled_back_by_user_id").references(() => users.id),
  },
  (t) => ({
    accountUploadedIdx: index("store_upload_batches_account_uploaded_idx").on(
      t.accountId,
      t.uploadedAt.desc(),
    ),
  }),
);

/**
 * A store order. Core = exactly three columns (order_id / order_date /
 * total_amount, SAR); every other attribute lives in `attributes` jsonb keyed
 * by the custom field's `key`. Unique per `(account_id, order_id)`.
 * `upload_batch_id` records the batch that INSERTED the row and is NOT changed
 * on an upsert-update (so a rollback can delete inserts without touching rows
 * that merely got updated).
 */
export const storeOrders = pgTable(
  "store_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    orderId: varchar("order_id", { length: 64 }).notNull(),
    orderDate: date("order_date").notNull(),
    /**
     * The exact instant the order was placed — the Salla feed's `created_at`
     * (2026-11-28). NULL for an order only a file has written: a file carries
     * the day, never the time. Display and the within-day sort read it.
     */
    orderedAt: timestamp("ordered_at", { withTimezone: true }),
    totalAmount: numeric("total_amount", { precision: 12, scale: 2 }).notNull(),
    attributes: jsonb("attributes").notNull().default(sql`'{}'::jsonb`),
    /**
     * NULL = the order was first written by the Salla connector feed (no file,
     * no uploader). A batch id means an upload inserted it.
     */
    uploadBatchId: uuid("upload_batch_id").references(() => storeUploadBatches.id),
    /**
     * The connector's own `updated_at` for the newest version of this order it
     * has delivered. NULL = the connector has never written this order. Two
     * jobs: the ORDERING GUARD (an older event never overwrites newer data)
     * and the "the feed holds this order" marker uploads and rollback read.
     */
    connectorUpdatedAt: timestamp("connector_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountOrderUnique: uniqueIndex("store_orders_account_order_idx").on(
      t.accountId,
      t.orderId,
    ),
    // ordered_at orders a day's orders on the table's date sort (2026-11-28).
    accountDateIdx: index("store_orders_account_date_idx").on(
      t.accountId,
      t.orderDate,
      t.orderedAt,
    ),
    batchIdx: index("store_orders_batch_idx").on(t.uploadBatchId),
    // The Orders page searches order_id by SUBSTRING (ILIKE %…%), which no
    // b-tree can serve. A pg_trgm GIN index makes it an index scan.
    orderIdTrgmIdx: index("store_orders_order_id_trgm_idx").using(
      "gin",
      sql`${t.orderId} gin_trgm_ops`,
    ),
  }),
);

/**
 * The product lines of a store order, as the Salla feed last delivered them
 * (`order.items[]`). Written ONLY by the feed, and replaced as a set whenever
 * the ordering guard lets a newer version of the order through — an upload
 * never writes lines, so an uploaded-only order has none. `line_total_sar` is
 * the line incl. VAT in SAR (× the order's `exchange_rate`); NULL when a
 * foreign-currency order came without a rate — never a foreign figure filed
 * as riyals. Deleting the order (an upload rollback) deletes its lines.
 */
export const storeOrderItems = pgTable(
  "store_order_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    storeOrderId: uuid("store_order_id")
      .notNull()
      .references(() => storeOrders.id, { onDelete: "cascade" }),
    /** The line's index in the order's `items[]`. */
    position: integer("position").notNull(),
    sku: varchar("sku", { length: 128 }),
    name: text("name"),
    quantity: integer("quantity").notNull(),
    lineTotalSar: numeric("line_total_sar", { precision: 12, scale: 2 }),
    /**
     * Per unit, SAR, AS SALLA SENDS IT — VAT INCLUDED (read off real orders 2026-12-05; the 2026-11-23 note said excluded): what it sold at, and the product's
     * regular price before a Salla sale price (equal when not on sale). Null
     * when the connector sent none (lines received before 14:46 Riyadh that
     * day, until pulled again) or no rate converts it.
     */
    unitPriceSar: numeric("unit_price_sar", { precision: 12, scale: 2 }),
    originalUnitPriceSar: numeric("original_unit_price_sar", { precision: 12, scale: 2 }),
  },
  (t) => ({
    orderPositionUnique: uniqueIndex("store_order_items_order_position_idx").on(
      t.storeOrderId,
      t.position,
    ),
    accountSkuIdx: index("store_order_items_account_sku_idx").on(t.accountId, t.sku),
  }),
);

/**
 * The brand's PRODUCTS, owned by the user (2026-12-02, user decision: "a
 * table whose unique key is the SKU"). A product is a name the user chooses;
 * the Salla SKUs that sell it are attached in `store_product_skus`, each SKU
 * to exactly one product, so every colour shares the product's cost. Seeded
 * from the Salla names already ordered (migration `store_products`); a new
 * SKU joins the product its Salla name matches, flagged for review.
 */
export const storeProducts = pgTable(
  "store_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: text("name").notNull(),
    /**
     * The Pricing product this product counts toward in the plan (2026-12-04,
     * "Plan product" on Store → Products): a version document's product id,
     * which a copied version keeps. NULL = matched by name or SKU field.
     */
    planProductId: varchar("plan_product_id", { length: 200 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountNameUnique: uniqueIndex("store_products_account_name_idx").on(t.accountId, t.name),
  }),
);

/**
 * Which product a SKU sells. `sku` is the Store's line key
 * (`COALESCE(sku, name)`, `lineProductKey`) — unique per brand, so a SKU is
 * in ONE product. `salla_name` is the Salla name the SKU carried when it was
 * attached (how a later SKU of the same name finds its product); `is_new`
 * marks a SKU attached automatically and not yet confirmed by the user.
 */
export const storeProductSkus = pgTable(
  "store_product_skus",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    sku: text("sku").notNull(),
    storeProductId: uuid("store_product_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    sallaName: text("salla_name"),
    isNew: boolean("is_new").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountSkuUnique: uniqueIndex("store_product_skus_account_sku_idx").on(t.accountId, t.sku),
    productIdx: index("store_product_skus_product_idx").on(t.storeProductId),
  }),
);

/**
 * Which LIBRARY product's ad spend belongs to which store product (2026-12-04,
 * user decision: "Ads from" on Store → Products). Ads are tagged with Library
 * products (a creative's `product_id`), sales with store products, so a link
 * says where the spend goes. A Library product linked to several store
 * products (a "Collection") splits its spend between them by their net
 * revenue in the range; one linked to none is "not tied" — it still counts in
 * the total CML.
 */
export const storeProductAdLinks = pgTable(
  "store_product_ad_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    storeProductId: uuid("store_product_id")
      .notNull()
      .references(() => storeProducts.id, { onDelete: "cascade" }),
    libraryProductId: uuid("library_product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /**
     * This product's typed share of the Library product's ad spend, in percent
     * (2026-12-24). A Library product's links are ALL typed, adding to 100, or
     * all NULL = shared by net revenue.
     */
    sharePct: numeric("share_pct", { precision: 5, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    linkUnique: uniqueIndex("store_product_ad_links_link_idx").on(t.accountId, t.storeProductId, t.libraryProductId),
    libraryIdx: index("store_product_ad_links_library_idx").on(t.libraryProductId),
  }),
);

/**
 * What a product COSTS the brand, per unit, in SAR — entered on Store →
 * Product costs (2026-11-23). A row is EITHER a product's cost
 * (`store_product_id`, every SKU of it, 2026-12-02) OR one SKU's own cost
 * (`product_key` = the line key), which wins over the product's. Costs keep
 * HISTORY: the cost of a line is the row with the latest `effective_from` on
 * or before the order's date — the SKU's own, else its product's — so
 * changing a cost from today never rewrites last month's COGS.
 */
export const storeProductCosts = pgTable(
  "store_product_costs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** A SKU's own cost: `store_order_items.sku`, or its `name` when the line has no SKU. NULL on a product's cost. */
    productKey: text("product_key"),
    /** A product's cost (every SKU of it). NULL on a SKU's own cost. */
    storeProductId: uuid("store_product_id").references(() => storeProducts.id, { onDelete: "cascade" }),
    unitCostSar: numeric("unit_cost_sar", { precision: 12, scale: 2 }).notNull(),
    effectiveFrom: date("effective_from").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountKeyFromUnique: uniqueIndex("store_product_costs_account_key_from_idx").on(
      t.accountId,
      t.productKey,
      t.effectiveFrom,
    ),
    accountProductFromUnique: uniqueIndex("store_product_costs_account_product_from_idx").on(
      t.accountId,
      t.storeProductId,
      t.effectiveFrom,
    ),
    oneTarget: check(
      "store_product_costs_one_target",
      sql`(${t.productKey} IS NULL) <> (${t.storeProductId} IS NULL)`,
    ),
  }),
);

/**
 * Maps a RAW channel value (as found in an order's `channel` attribute) to
 * WHERE the purchase happened: exactly 'website' or 'application' (app-side
 * enum, no DB enum — the house pattern). The SECOND mapping axis, parallel to
 * `store_source_mappings`.
 *
 * Mapping is EXPLICIT only: a raw value with no row here (or a blank cell)
 * falls into the Unmapped bucket, which Reconciliation shows as its own column
 * and never folds into either delta. Tenant-scoped (§4.1); unique per
 * `(account_id, raw_value)`.
 */
export const storeChannelMappings = pgTable(
  "store_channel_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** The raw value as it appears in the order's channel field (verbatim). */
    rawValue: varchar("raw_value", { length: 128 }).notNull(),
    /** 'website' | 'application' — code-validated (store/channels.ts). */
    destination: varchar("destination", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountRawUnique: uniqueIndex("store_channel_mappings_account_raw_idx").on(
      t.accountId,
      t.rawValue,
    ),
  }),
);

/**
 * Maps a RAW source value (as found in an order's configured source field, see
 * `accounts.store_source_field_key`) to one of the four ad platforms, or to NULL
 * = "not an ad platform" (e.g. organic/direct). Drives the Store →
 * Reconciliation page's by-platform attribution. Mapping is EXPLICIT only — a
 * raw value with no row here is treated as Unattributed (never auto-matched).
 * Tenant-scoped (§4.1); unique per `(account_id, raw_value)`.
 */
export const storeSourceMappings = pgTable(
  "store_source_mappings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** The raw value as it appears in the order's source field (verbatim). */
    rawValue: varchar("raw_value", { length: 128 }).notNull(),
    /** One of the 4 ad platforms, or NULL = "not an ad platform". */
    platform: varchar("platform", { length: 16, enum: platformEnum }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountRawUnique: uniqueIndex("store_source_mappings_account_raw_idx").on(
      t.accountId,
      t.rawValue,
    ),
  }),
);

/**
 * Links a brand to ONE store of the Urjwan Connector (the system in front of
 * Salla). A brand with no row here is "not connected": the feed ignores its
 * store and the Orders page shows nothing about a connection. `pull_cursor`
 * is the newest connector `updated_at` the catch-up pull has seen, sent back
 * verbatim as `updated_since`.
 */
export const storeConnections = pgTable(
  "store_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id),
    /** The connector's `store` value, e.g. `urjwan`. */
    storeKey: varchar("store_key", { length: 48 }).notNull(),
    /** When the newest order event (webhook or pull) was RECEIVED. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }),
    lastPullAt: timestamp("last_pull_at", { withTimezone: true }),
    /** NULL = the last catch-up pull succeeded (or none has run). */
    lastPullError: text("last_pull_error"),
    pullCursor: varchar("pull_cursor", { length: 40 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountUnique: uniqueIndex("store_connections_account_idx").on(t.accountId),
    storeKeyUnique: uniqueIndex("store_connections_store_key_idx").on(t.storeKey),
  }),
);

/**
 * The RAW log of everything the connector delivered — one row per event,
 * every version of every order, payload kept whole (items, coupons, amounts,
 * attribution…). `store_orders` holds only what the Store pages read today;
 * this is what later analysis reads. `event_id` is the connector's own id for
 * a webhook event and a synthesized `pull:<store>:<reference>:<updated_at>`
 * for a pulled order, so a redelivery or a re-pull is a no-op. `account_id`
 * is NULL for a store no brand is linked to (stored, never applied).
 */
export const storeConnectorEvents = pgTable(
  "store_connector_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: varchar("event_id", { length: 200 }).notNull(),
    accountId: uuid("account_id").references(() => accounts.id),
    storeKey: varchar("store_key", { length: 48 }).notNull(),
    type: varchar("type", { length: 48 }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }),
    /** 'webhook' | 'pull'. */
    via: varchar("via", { length: 8 }).notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    eventIdUnique: uniqueIndex("store_connector_events_event_id_idx").on(t.eventId),
    accountReceivedIdx: index("store_connector_events_account_received_idx").on(
      t.accountId,
      t.receivedAt.desc(),
    ),
    accountOccurredIdx: index("store_connector_events_account_occurred_idx").on(
      t.accountId,
      t.occurredAt,
    ),
  }),
);

// =====================================================================
// Notifications — the per-user in-app spine (phase 1). Producers write
// these INSIDE the transaction of the thing that caused them, so a
// notification can never describe a write that rolled back.
// =====================================================================

/**
 * One notification for one person in one brand.
 *
 * Recipient-scoped by construction: every read and every mutation filters on
 * `recipient_user_id = the session user` AND `account_id = the active brand`,
 * so a user can never see, mark or archive someone else's row (pinned by a DB
 * test). Nothing here is ever hard-deleted — "clear" sets `archived_at`, and an
 * archived notification stays searchable in its own tab.
 *
 * `category` and `type` come from `lib/notifications.ts`; both are stored as
 * plain varchars (like every other "enum" in this schema) so the catalog can
 * grow without a migration. Tenant table (§4.1).
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** Who this is for. CASCADE: a deleted user's notifications go with them. */
    recipientUserId: uuid("recipient_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** One of NOTIFICATION_CATEGORIES — drives the page's filter chips. */
    category: varchar("category", { length: 16 }).notNull(),
    /** The event that produced it (EVENT_TYPES or a direct event). */
    type: varchar("type", { length: 48 }).notNull(),
    title: text("title").notNull(),
    body: text("body"),
    /** In-app path to the thing that happened. Validated through `safeHref`. */
    href: text("href"),
    /** Who caused it. SET NULL: the notification outlives the actor's account. */
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    entityType: varchar("entity_type", { length: 32 }),
    entityId: text("entity_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** "Clear" — reversible, and the only way a notification leaves the list. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /**
     * "Once, ever" — unique per BRAND (the partial index below), NULL for
     * everything that may repeat. First user (2026-10-20): reactions,
     * `reaction:<comment>:<actor>:<kind>`, so a remove-then-re-add doesn't
     * notify the author again. Phase 3's recurring evaluator ("still 40% over
     * budget") will upsert on its own namespaced keys. The index is partial,
     * so the NULLs never collide.
     */
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // The page: one person's notifications in one brand, newest first.
    recipientCreatedIdx: index("notifications_recipient_account_created_idx").on(
      t.recipientUserId,
      t.accountId,
      t.createdAt.desc(),
    ),
    // The badge count, which runs on every poll — a PARTIAL index so it only
    // spans rows that are actually unread and unarchived.
    unreadIdx: index("notifications_unread_idx")
      .on(t.recipientUserId, t.accountId)
      .where(sql`${t.readAt} is null and ${t.archivedAt} is null`),
    // Opening a thread marks ITS comment notifications read (2026-10-20):
    // one person's UNREAD rows about one anchor. Partial, like the badge's.
    unreadEntityIdx: index("notifications_unread_entity_idx")
      .on(t.recipientUserId, t.accountId, t.entityType, t.entityId)
      .where(sql`${t.readAt} is null`),
    // "Once, ever" keys (reactions today, phase-3 alerts later). Partial, so
    // the all-NULL keys of everything else are exempt.
    dedupeUnique: uniqueIndex("notifications_account_dedupe_idx")
      .on(t.accountId, t.dedupeKey)
      .where(sql`${t.dedupeKey} is not null`),
  }),
);

/**
 * Who receives which event, per brand. One row = "this person receives this
 * event type in this brand".
 *
 * NO rows for an event = it notifies nobody. Silent by default is deliberate:
 * the team opts in to noise rather than opting out of it, and an unconfigured
 * system is quiet rather than unusable. Managed on Configuration →
 * Notifications (`notify.manage`), audited as `notify.routes_update`.
 */
export const notificationRoutes = pgTable(
  "notification_routes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** An EVENT_TYPES key. */
    eventType: varchar("event_type", { length: 48 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountEventUserUnique: uniqueIndex("notification_routes_account_event_user_idx").on(
      t.accountId,
      t.eventType,
      t.userId,
    ),
  }),
);

// =====================================================================
// Comments (notifications phase 2) — conversation attached to a thing,
// with the VIEW it was written in captured alongside it.
// =====================================================================

/**
 * One comment on an anchor: a creative, a campaign, a budget month, or an
 * aggregate page ("view").
 *
 * `anchor_id` holds the entity uuid, a `YYYY-MM` month, or — for `view` — the
 * page's pathname. It deliberately has NO foreign key (four different targets),
 * so the create action re-validates the anchor against the ACTIVE account
 * before writing, and `view` pathnames against an explicit allow-list
 * (`COMMENTABLE_VIEWS`). The house FK-revalidation rule, applied to a column
 * the database can't enforce for us.
 *
 * `view_query` is the query string the commenter had on screen (no leading
 * "?"), captured at post time so a deep link reproduces their view exactly.
 *
 * Threads are FLAT: `parent_id` always points at a top-level comment (replying
 * to a reply re-parents to its root). Deletion is SOFT — the row stays and
 * renders as "Comment deleted" so the thread under it keeps its shape; the only
 * hard deletes are the CASCADE paths that already exist (a deleted user, a
 * deleted parent). Tenant table (§4.1).
 */
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    /** SET NULL: a comment outlives its author's account ("Former member"). */
    authorUserId: uuid("author_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** One of COMMENT_ANCHOR_TYPES. */
    anchorType: varchar("anchor_type", { length: 16 }).notNull(),
    /** Entity uuid · `YYYY-MM` · or an allow-listed pathname for `view`. */
    anchorId: text("anchor_id").notNull(),
    /** The commenter's query string at post time. NULL = they had none. */
    viewQuery: text("view_query"),
    /** Always a TOP-LEVEL comment's id, or NULL for a top-level comment. */
    parentId: uuid("parent_id").references((): AnyPgColumn => comments.id, {
      onDelete: "cascade",
    }),
    body: text("body").notNull(),
    /** Set on edit — the "edited" marker, and the only trace of the old text. */
    editedAt: timestamp("edited_at", { withTimezone: true }),
    /** Soft delete: the row survives so replies under it still make sense. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    anchorIdx: index("comments_account_anchor_idx").on(
      t.accountId,
      t.anchorType,
      t.anchorId,
      t.createdAt,
    ),
    parentIdx: index("comments_parent_idx").on(t.parentId),
    // The Activity feed (2026-10): the brand's comments newest-first, LIVE
    // rows only — partial, like the badge's, because the feed never shows a
    // deleted comment (the thread, which must, keeps `anchorIdx`).
    accountCreatedIdx: index("comments_account_created_idx")
      .on(t.accountId, t.createdAt.desc())
      .where(sql`${t.deletedAt} is null`),
    // "Mine" — and the first index on author_user_id at all.
    accountAuthorCreatedIdx: index("comments_account_author_created_idx")
      .on(t.accountId, t.authorUserId, t.createdAt.desc())
      .where(sql`${t.deletedAt} is null`),
  }),
);

/**
 * WHERE EACH PERSON LEFT EACH THREAD (2026-10-20, migration 0055) — one row
 * per (user, brand, anchor): when they last had that anchor's thread on
 * screen. The panel snapshots it to draw the "New" divider above the first
 * comment by someone else posted since, then advances it — in the same
 * request that marks that anchor's comment notifications read. DB-backed, so
 * "new" means the same thing on every device. Self-scoped like notifications:
 * a person only ever reads and writes their own rows, in the active brand.
 * The unique index is also the read's index (one lookup per open).
 */
export const commentReads = pgTable(
  "comment_reads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    /** One of COMMENT_ANCHOR_TYPES — matches `comments.anchor_type`. */
    anchorType: varchar("anchor_type", { length: 16 }).notNull(),
    /** Matches `comments.anchor_id` (no FK — four kinds of thing). */
    anchorId: text("anchor_id").notNull(),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userAnchorUnique: uniqueIndex("comment_reads_user_account_anchor_idx").on(
      t.userId,
      t.accountId,
      t.anchorType,
      t.anchorId,
    ),
  }),
);

/**
 * Who a comment mentions. Written EXPLICITLY from the picker — never parsed out
 * of the body, so a typed "@someone" notifies nobody and the notification set
 * is exactly what the author chose. Mentioned users must be members of the
 * comment's brand (checked in the action).
 */
/**
 * REACTIONS on a comment (2026-10) — one row per (comment, user, kind), so the
 * unique index IS the toggle: a second click deletes the row it would have
 * duplicated. `kind` is a short key from `COMMENT_REACTIONS` (lib/comments.ts),
 * stored as text like every other app-side vocabulary here — adding a sixth
 * reaction is a code change, not a migration.
 *
 * `account_id` follows the house tenancy pattern even though the comment it
 * hangs off already carries one: every read is then scoped the same way as
 * everything else, with no join required to know whose row this is.
 */
export const commentReactions = pgTable(
  "comment_reactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    kind: varchar("kind", { length: 16 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    oneEach: uniqueIndex("comment_reactions_comment_user_kind_idx").on(
      t.commentId,
      t.userId,
      t.kind,
    ),
    commentIdx: index("comment_reactions_comment_idx").on(t.commentId),
  }),
);

export const commentMentions = pgTable(
  "comment_mentions",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    commentUserUnique: uniqueIndex("comment_mentions_comment_user_idx").on(
      t.commentId,
      t.userId,
    ),
  }),
);

// ── Price Structure module (2026-11) ────────────────────────────────────────

/**
 * A Price Structure VERSION: a complete, separate copy of everything the
 * module knows for a brand — products and offers, settings, targets, plans and
 * actual periods — stored as ONE jsonb document (`price-structure/schema.ts`
 * validates it on every read and write). The module versions, copies, exports
 * and imports whole documents, so the document is the storage unit too.
 *
 * `revision` is the optimistic-concurrency counter: a save carries the
 * revision it was based on and goes through only when it still matches
 * (`UPDATE … WHERE revision = $n`), +1 on success. Two tabs or two people on
 * the same version therefore never overwrite each other silently.
 * Tenant table (§4.1).
 */
export const psVersions = pgTable(
  "ps_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 120 }).notNull(),
    notes: text("notes").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    data: jsonb("data").notNull(),
    // Nullable + SET NULL: a version outlives the people who touched it.
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    /** When its plan was last committed to Budget (2026-12-25). From then on Budget's numbers win. */
    committedAt: timestamp("committed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** Last time any user opened it ("Last opened"). */
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountOpenedIdx: index("ps_versions_account_opened_idx").on(t.accountId, t.openedAt.desc()),
  }),
);

/**
 * Per user per brand: the Price Structure version a tab opens when its URL
 * names none. A pointer, not a preference — it follows the person between
 * devices, and a deleted version clears it (SET NULL) rather than dangling.
 */
export const psUserState = pgTable(
  "ps_user_state",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    lastVersionId: uuid("last_version_id").references(() => psVersions.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userAccountIdx: uniqueIndex("ps_user_state_user_account_idx").on(t.userId, t.accountId),
  }),
);

/**
 * Which setup was LIVE for a brand, and when (2026-12-25). The open row
 * (`ended_at` NULL, one per brand) IS the live setup; closing it and opening
 * another is "Make live". Applying changes to the live setup opens a new row
 * too, so a past day can be held against the prices it really had: `data` is
 * the document as it went live. A deleted scenario keeps its past
 * (`version_id` SET NULL, `name` kept); the live one can't be deleted.
 */
export const psLivePeriods = pgTable(
  "ps_live_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    versionId: uuid("version_id").references(() => psVersions.id, { onDelete: "set null" }),
    name: varchar("name", { length: 120 }).notNull(),
    data: jsonb("data").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    setBy: uuid("set_by").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => ({
    accountStartedIdx: index("ps_live_periods_account_started_idx").on(t.accountId, t.startedAt.desc()),
    oneOpenPerAccount: uniqueIndex("ps_live_periods_one_open_idx").on(t.accountId).where(sql`${t.endedAt} IS NULL`),
    versionIdx: index("ps_live_periods_version_idx").on(t.versionId),
  }),
);

/**
 * A member's private TRIAL on a setup (2026-12-25): changes to the live setup
 * stay here, seen by nobody else, until "Apply to live", "Save as scenario" or
 * "Undo all". `base` is the setup the trial started from, so changes others
 * put live meanwhile can be told from the member's own.
 */
export const psTrials = pgTable(
  "ps_trials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: accountId(),
    versionId: uuid("version_id")
      .notNull()
      .references(() => psVersions.id, { onDelete: "cascade" }),
    base: jsonb("base").notNull(),
    data: jsonb("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    userVersionIdx: uniqueIndex("ps_trials_user_version_idx").on(t.userId, t.versionId),
    accountUserIdx: index("ps_trials_account_user_idx").on(t.accountId, t.userId),
  }),
);

// Pricing · Actual's three mapping tables (ps_sku_mappings,
// ps_sku_offer_mappings, ps_ad_product_mappings, 2026-11-27) were dropped on
// 2026-12-02 (user decision): CML needs no mapping, and the sales mix is read
// off the order lines themselves — docs/decisions/price-structure.md.

/**
 * REPORTS (2026-12-30) — docs/decisions/reports.md. A report is a RECIPE: one
 * jsonb document (`ReportDoc`, validated on write AND read by
 * `validators/reports.ts`) holding a relative period and a list of blocks,
 * and no number. `revision` is the optimistic-concurrency counter, as on
 * `ps_versions`. Tenant table (§4.1).
 */
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    name: varchar("name", { length: 120 }).notNull(),
    revision: integer("revision").notNull().default(1),
    data: jsonb("data").notNull(),
    // Nullable + SET NULL: a report outlives the people who touched it.
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    accountUpdatedIdx: index("reports_account_updated_idx").on(t.accountId, t.updatedAt.desc()),
  }),
);

/**
 * A saved VERSION of a report: the recipe as it stood and every number it
 * produced (`ReportSnapshot`), frozen whole, words included. Never updated;
 * a typo is a new version. `number` counts up per report.
 */
export const reportVersions = pgTable(
  "report_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    label: varchar("label", { length: 80 }).notNull(),
    data: jsonb("data").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    reportNumberIdx: uniqueIndex("report_versions_report_number_idx").on(t.reportId, t.number),
    accountIdx: index("report_versions_account_idx").on(t.accountId),
  }),
);

/**
 * A PUBLIC LINK to ONE frozen version — the only thing in the app read
 * without signing in. `token` is unguessable (32 random bytes) and is the
 * whole credential; switching `enabled` off or passing `expiresAt` ends it.
 * Deleting the version or the report deletes the link (CASCADE).
 */
export const reportLinks = pgTable(
  "report_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: accountId(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => reports.id, { onDelete: "cascade" }),
    versionId: uuid("version_id")
      .notNull()
      .references(() => reportVersions.id, { onDelete: "cascade" }),
    token: varchar("token", { length: 64 }).notNull(),
    enabled: boolean("enabled").notNull().default(true),
    /** NULL = no end. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    hideCml: boolean("hide_cml").notNull().default(false),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    tokenIdx: uniqueIndex("report_links_token_idx").on(t.token),
    reportIdx: index("report_links_report_idx").on(t.reportId),
    versionIdx: index("report_links_version_idx").on(t.versionId),
    accountIdx: index("report_links_account_idx").on(t.accountId),
  }),
);
