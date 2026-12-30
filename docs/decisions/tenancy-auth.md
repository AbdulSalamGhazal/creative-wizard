# Tenancy, membership and permissions

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- Every tenant read injects `account_id`; every write stamps it.
- **The signed-in person's `users` row is read ONCE per request** (W2-5,
  2026-10): `auth()` selects the identity AND the raw preferences
  (`preferred_date_range`, `include_excluded`, `toast_scope`) in one query;
  `sessionPrefs()` hands them to the getters in `db/queries/user-prefs.ts`,
  which decode them and never read the row again. The prefs stay OFF
  `SessionUser`, which client components receive. A test that mocks `auth`
  must mock `sessionPrefs` too (tests/db/session-row.test.ts pins the wiring).
- **Membership says WHERE, permissions say WHAT.** Admins bypass both.
- **A FK target must be re-validated against the active account before a
  write** — the FK only enforces global existence.
- `creative_angles` has no `account_id`: angle rename/delete cascades MUST be
  bounded by a `creatives WHERE account_id` subquery.
- Zero allowed brands throws `NO_BRAND_ACCESS`, which the dashboard layout
  pre-empts before any tenant query runs.
- **Every page has its own "can open" (2026-12-25, user decision).** Each page
  of Advertisements, Budget, Store and Pricing is one `open.*` permission,
  listed under "Can open" beside the module's "Can change", with one tick for
  the whole module. `PAGE_PERMS` (lib/page-gates.ts) is the ONE map from page
  to permission: the page's guard (`refusePage`), the menu, ⌘K, comments and
  activity, notifications and the MCP (`TOOL_GATES`) all read it. The Editor
  and Viewer presets hold every page, so nobody lost one; a member whose
  permissions were hand-picked was given them all by the migration. Pages that
  only an action opens (Upload, Ads settings, Admin) stay behind that action's
  permission. `/` (Home) sends a member it is closed to
  to `firstOpenPage`.
- **A brand is deleted by an admin, from ANOTHER brand (2026-12-25).** The
  dialog counts what goes (`brandDeletionSummary`), asks for the tick and the
  name, and `deleteBrand` empties `BRAND_TABLES` children first in one
  transaction. Its audit log goes with it, so `account.delete` is written to
  the log of the brand the admin is standing in.
  `tests/db/brand-admin.test.ts` fails on a brand-owned table the list misses.
- **A new brand may start from another (2026-12-25).** Column names, rate
  rules, active window, dollar rate and delivery rate are copied; products,
  ads and orders never. Either way its admins are told about
  `DEFAULT_ROUTED_EVENTS`. What is still missing shows on Home
  (`BRAND_SETUP`), each line only to someone who can do it.
- **The audit log opens on the last 7 days, today included (user,
  2026-12-27)**: unlike the house "Last 7 days", which ends yesterday. "Whole
  log" beside the dates is one click. `lib/audit-range.ts` holds both.
- **It opens without plain sign-ins and sign-outs (2026-12-25)**;
  they are the "Sign-ins" category. A failed or throttled sign-in, a sign-out
  everywhere and a password change always show. Days are KSA days; three or
  more of the same thing in a row by one person are one line that opens
  (`groupAudit`). A member's "What they did" is `auditPersonHref`:
  that person over the whole log.
- **Each of the log's side cards ignores only the pick it makes
  (2026-12-27):** the totals follow the dates, search and person but not the
  category; By person follows the category but not the person. The first is titled after its dates ("These 7 days", "The whole log") and leaves
  sign-ins out, which have their own card. **CSV** (`exportAuditLog`, the
  page's own gate) sends exactly what the filters show, up to
  `AUDIT_EXPORT_CAP` rows. The category list lives in `lib/audit-categories.ts`.
- Permissions DERIVE from `PERMISSION_GROUPS`; every mutating action or route
  calls `requirePermission`. **UI gating is UX-only** — the server is the gate.
- **A gated PAGE refuses in words, not with a crash (R-011, 2026-11-07).** It
  runs the same check through `refusable(() => requirePermission(…))` (or
  `requirePriceStructureAccess()`), and a refusal renders `AccessRefused`
  (components/layout/access-refused.tsx) inside the app shell: "You don't
  have access to «Team»", the permission to ask for in the Team page's own
  words, and a way to a page they can open. Actions keep the bare throw — the failure toast is their channel.
- **Below admin, "Manage users & access" works WITHIN the manager's own
  access (D1, 2026-10-23).** ONE guard — `teamGuard` in `lib/team-guard.ts`
  — runs on every Team write: invite, access (role + permissions), brands,
  password reset and the avatar admin path (`removeUserAvatar` and
  `POST /api/uploads/avatar` with someone else's `userId`). A non-admin
  holder: never makes an admin and never changes an admin's access, brands,
  password or photo; switches on OR off only permissions they hold
  themselves (judged on EFFECTIVE sets, so a preset is judged by what it
  grants; anything else on the person stays exactly as it was); if
  restricted to some brands, grants or removes only those brands, never
  "every brand", and can't narrow an every-brand member; and sets a
  password only for someone whose whole access (permissions AND brands) is
  within theirs — a reset is a takeover. Admins pass every check; the
  self-edit and last-admin rules stay in the actions. Each refusal is a
  sentence from `TEAM_REFUSAL` / `grantRefusal` / `removeRefusal`. The Team
  page calls the SAME function to hide or grey out what the manager can't
  use (`managerScope` / `memberAccess` in `db/queries/team.ts` feed it), so
  the UI never offers what the server refuses — but the server stays the
  gate. Pinned by `tests/db/team-guard.test.ts` (every path, real actions,
  pool size 1) and `lib/team-guard.test.ts`.
- The upload commit uses the account pinned on the validation session at
  validate time, so a mid-flow brand switch cannot cross-write.
- **Ending sessions is one stamp, not a cookie change (D3).** A cookie
  issued before `users.sessions_revoked_at` is signed out by `auth()`.
  "Sign out" ends THIS device only and stamps nothing; "Sign out
  everywhere" ends EVERY session of the person (F2, user decision — two
  menu items, audited `auth.signout` / `auth.signout_everywhere`); a
  password change ends the others and re-issues the current cookie; an
  admin reset ends all of the target's. Middleware stays DB-free — never
  move this check there. **Ending sessions also ends every other way in
  (2026-12-05, user decision):** the person's personal API keys and OAuth
  grants are revoked and any unexchanged authorization code is spent, in
  ONE transaction with the stamp — `endSessions` (`lib/auth.ts`) is the one
  writer for sign-out-everywhere, a password change, an admin reset and an
  admin's "Sign out everywhere". Plain "Sign out" disconnects nothing.
  Pinned in `tests/db/sessions.test.ts`.
- **Every audit write names what it touched (2026-11).** An event that
  affects any `auditTouchEntityEnum` entity (creative, ad set, campaign,
  budget month, price version, landing page) passes them through
  `writeAudit({ touches })` / `logAudit({ touches })` (lib/audit.ts), which
  writes the `audit_event_entities` links on the SAME executor as the audit
  row (one transaction) — the per-entity Activity history reads nothing
  else. The writer resolves the ids INSIDE its own transaction and BEFORE any
  delete — a `DELETE … RETURNING creative_id, campaign_id, date`, a
  `TouchCollector` fed by the exclusion engine — never by re-reading after
  the rows are gone. An event ON one of those entities (a budget month:
  `budget.update` with a month) links itself (`selfTouches`); `touches`
  carries the other side. Paths that insert or delete records also touch the
  records' MONTHS (Budget's actuals move); exclusions never do (Budget
  ignores them by design). Links are brand-stamped with the event's account.
  Pinned by `tests/db/audit-touches.test.ts` (every writer, pool size 1) and
  `lib/audit-touches.test.ts`.
- **An event with no session passes its brand explicitly.** `logAudit`
  resolves the ACTIVE brand, which throws `NO_BRAND_ACCESS` for a visitor who
  isn't signed in — and the audit swallows its own errors, so the row simply
  vanishes. Anonymous auth events (`auth.signin_failed`,
  `auth.signin_throttled`) are filed under the OLDEST brand
  (`oldestAccountId()`); the sign-in throttle counts those rows (D2).
- **The sign-in throttle keys on (email, network address)** (F1, 2026-10-24):
  5 failures from one address in 15 minutes and that address waits, with
  "Too many attempts — try again in 15 minutes." Unknown emails are throttled
  the same way. The address is `clientIp()` (first `x-forwarded-for` hop,
  else `x-real-ip`) stored as `meta.ip`; with NO address the count is the
  email across every address — never relax that fallback into a fresh key.
- **Both sign-in redirects keep the way back (2026-11-01).** The middleware
  stamps the served path on the forwarded request (`x-ccms-path`, always
  overwritten) and the dashboard layout — which refuses a verified cookie
  whose user is gone or whose sessions ended — redirects through the same
  `signinHref` (lib/signin-redirect.ts). The sign-in page still constrains
  `next` with `safeInternalPath`.
- **A preview-then-commit write is pinned to the PREVIEW's brand (2026-11-01).**
  The ads commit pins it in its validation session; the Store upload, the bulk
  creative import and EVERY Budget plan-page writer (save · delete · upload,
  convert to the editor, copy from a month, restore a revision; the USD→SAR
  rate moved to Admin → Brands, which names its brand) resolve the cookie at commit, so their preview (or the page render)
  hands the client its brand and the write refuses a moved one through
  `brandChanged` (lib/action-failure.ts — the stale-tab failure, so the toast
  offers Reload), checked BEFORE any brand-scoped read. Without it, preview in
  brand A + a switch in another tab + Confirm wrote into brand B. The pin is
  optional server-side (a tab from before it behaves as before; the rate
  still takes a bare number).
- **The last admin is counted and demoted in ONE transaction (2026-10-31).**
  `updateMember` holds the admin rows `FOR UPDATE` while it counts them,
  so two admins demoting each other at once can't both see two admins and
  leave none (pinned in `tests/db/bug-sweep.test.ts`). Since D4 the count is
  of ACTIVE admins (`lockActiveAdminCount`, shared by demote, deactivate and
  remove): a deactivated admin can't get in, so they don't keep the team's
  door open.
- **A member has three states, read by ONE function (D4, 2026-11-06):**
  `memberStatus()` in `lib/team-lifecycle.ts` over two stamps on `users`.
  `deactivated_at` = on hold, REVERSIBLE: can't sign in (told so, but only
  after the right password — a stranger learns nothing), every session ended,
  still on the Team page, access/brands/photo untouched, notifications keep
  arriving for when they return, but not routable or mentionable
  (`brandMembers`). `removed_at` = gone for good: off every Team read,
  credentials cleared, memberships / API tokens / OAuth grants / prefs /
  notifications purged, and **the email is free again** — `users.email` is
  unique only among current members (`users_email_active_uq`, partial on
  `removed_at IS NULL`; the seed and `create-admin.ts` match that predicate).
  **The row stays**: every `created_by`, upload, comment and audit actor keeps
  its name, because removal never rewrites history (the comment thread's
  "Former member" made the same choice). `auth()` — and so every cookie, MCP
  token and OAuth grant — reads a deactivated or removed row as GONE, in one
  filter in `loadUserRow`; never add a second place that decides this.
- **A member is edited by ONE action, `updateMember` (2026-12-27).** The
  drawer's name, job title, role, permissions and brands are one form with one
  "Save changes": one transaction, one `user.update` audit entry whose
  `from`/`to` hold only the parts that changed, and nothing at all when nothing
  did. It asks `teamGuard` once per part it changes (`profile`, `access`,
  `brands`), so one refused part refuses the whole save. The old
  `user.permissions_update` / `user.brands_update` entries still read through
  `LEGACY_AUDIT_LABELS`. Security and the lifecycle act at once and are never
  part of the save. Leaving with unsaved edits is refused with a toast.
- **Name and job title are the `profile` kind:** yours, or anyone's below admin
  for a `users.manage` holder; only an admin renames an admin. `users.job_title`
  (varchar 80, migration `member_job_title`) is a label and grants nothing.
- **Removed people are listed, read-only (2026-12-27).** The Team page's Removed
  tab reads `listRemovedMembers`: name, the email they had, the day, last
  sign-in, and "What they did". No drawer and no way back in: invite them
  again. The email there may since belong to someone else.
- **Inviting is a panel on the Team page, `#invite` (2026-12-27),** with the
  same role, permission and brand controls as the drawer; a Custom invite sends
  its own `permissions` list and passes the same guard as an edit.
- **Lifecycle writes run through the same guard (D4).** Three new
  `TeamChange` kinds: `status` (deactivate/reactivate) and `remove` follow the
  password rule below admin — only someone whose whole access is within the
  manager's, never an admin — because taking access away is the other face of
  handing it out; `sessions` (sign out everywhere) needs only "not an admin":
  a nuisance, not an escalation. Never yourself; never the last active admin.
  Audited `user.deactivate` / `user.reactivate` / `user.remove` (with what
  stayed: `meta.kept`) / `user.sessions_end`. Pinned by
  `tests/db/team-lifecycle.test.ts` (the actions) and
  `tests/db/team-lifecycle-auth.test.ts` (the door: real `signIn` + `auth()`).
- **`users.last_sign_in_at` is stamped by `signIn` and backfilled from
  `auth.signin` audit rows (migration 0067).** It is "last sign-in", not
  "last active" — a 30-day cookie never touches it — and the Team page says
  which. "Never signed in" is the pending state of an invite.

- **A brand's look — colour + logo (2026-11).** `accounts.color` is a
  `brandColorEnum` swatch key (lib/enums; ten chart-series tokens, never the
  ahead blue, behind amber or red — `lib/brand-style.test.ts`); NULL means
  "never chosen" and `brandColorKey()` derives a STABLE default from the id
  (a rename never repaints). `accounts.logo_url` holds only a logo WE stored
  under `brand-logos/` (`isOwnImageUrl`), one writer `writeBrandLogo`, which
  discards the replaced file and audits. Both writes need `config.brands`
  AND membership of that brand, checked before a byte is stored, and are
  audited as `account.style_update` under THAT brand.

- **The brand is in the URL, per TAB (2026-11).** Every dashboard page lives
  under `/<slug>/…` (`app/[brand]/(dashboard)`); `lib/brand-path.ts` is the
  one definition of what a path's first segment means. The middleware sets
  `x-ccms-brand` from the URL (set, never appended; an `/api/*` call carries
  its own via `brandFetch`), and `getActiveAccountId()` honours it ONLY for a
  brand the user may open — otherwise `BRAND_REFUSED`, never a fallback to
  another brand (that is the cross-tab write this change ended). The layout
  renders `BrandRefused` (same words for "not yours" and "doesn't exist")
  before any tenant query. No brand in the URL: the browser's last brand
  (`ccms_brand`, a slug written by the PAGE so only an openable brand is
  remembered), then the old `ccms_account` id cookie, then the first allowed
  brand. An unbranded page URL (old bookmark, bare domain) GETs redirected to
  the last brand, `/_` when none (the layout resolves it); a POST to one is
  left to fail, never re-aimed. Sign-in returns the brand to land in.
- **Navigation goes through the brand-aware wrappers** — `@/components/nav/link`
  (never `next/link`), `useRouter`/`usePathname` from `@/lib/brand-nav`
  (`usePathname` is the APP path, without the brand), `brandRedirect` /
  `brandPermanentRedirect` in a dashboard page, `brandFetch` for `/api/*`,
  `shallowHref` for history writes. `app/brand-nav.test.ts` fails the build
  on a bare one. `revalidatePath` keeps its brand-less paths: any revalidation
  re-renders the caller and empties the client router cache.
- **A brand slug is a URL segment**: never a page or root name
  (`isReservedSlug`; `createAccount` appends `-2`), and it never changes.
- **Switching brand moves only that tab** (the switcher's items are links, so
  ⌘-click opens the other brand beside it). It keeps the page and its filters,
  minus another brand's `comment`/`v`; from an item's own page (a creative,
  campaign or Pricing product) it lands on that section's list and toasts why
  (`switchTarget`, user decision).

- **Reports (2026-12-30): three grants and ONE deliberate exception.** `open.reports` · `reports.edit` ·
  `reports.share` (off in the Editor and Viewer presets). Inside the app a report withholds every block
  whose page is closed to the reader; a public link (`/r/<token>`, session-less, listed public in
  `middleware.ts`) shows the whole saved version to whoever holds it — which is why making one has its
  own permission. → `docs/decisions/reports.md`

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Multi-tenancy + brand membership

<!-- was CLAUDE.md L707–761 -->

- **Multi-tenancy = row-level `account_id`, scoped in the query/action layer;
  brand membership IS enforced at tenant resolution (2026-07).** The app manages
  2–5 brands from one DB; the active brand was the `ccms_account` cookie (since
  2026-11 it is the URL's `/<slug>/` — see "The brand is in the URL"), resolved
  per request by the cache()-deduped `getActiveAccountId()` / `listAccounts()` /
  `getActiveAccount()` in `lib/tenant.ts` (mirrors `auth()`). **Brand membership
  gates which brands a user may see** (permissions say WHAT, membership says
  WHERE): `users.all_accounts = true` (default/legacy) → member of EVERY brand,
  **including brands created later**; `false` → only the brands in the
  `user_accounts` join table. **Admins are always effectively all-accounts**
  (code bypass, like the permission bypass). The pure resolution logic lives in
  `lib/account-access.ts` (`allowedAccountIds` + `resolveActiveAccountId`), fed
  live data by `lib/tenant.ts`: `listAccounts()` returns only ALLOWED brands (so
  the `AccountSwitcher`, the **Brands** tab, and `setActiveAccount`'s validation
  all enforce membership), and `getActiveAccountId()` returns the cookie's brand
  only when it's ALLOWED — a forged/stale cookie deterministically falls back to
  the user's first allowed brand (NOT an error), and **zero allowed brands throws
  `NO_BRAND_ACCESS`**, which the dashboard layout pre-empts with the full-page
  "No brand access" screen BEFORE any tenant query runs. `listAllAccounts()` is
  the UNFILTERED list (the Team admin, whose `users.manage` editor may grant any
  brand; the slug-uniqueness / grant-validation checks). Membership is managed on
  the **Team** page (`updateMember` / `inviteUser` in `app/actions/user.ts`, audited
  `user.update` / `user.invite`); `createAccount` auto-grants a restricted creator
  membership to the new brand in-transaction. `setActiveAccount`/`createAccount`/
  `renameAccount`/`setStatusWindow` (the last two now gated to an allowed brand)
  live in `app/actions/account.ts`. The upload validate→commit flow needs no
  membership change — commit uses the account pinned on the validation session at
  validate time (allowed then). Migration **0027** (additive: `all_accounts` NOT
  NULL DEFAULT true + `user_accounts` — existing users keep today's every-brand
  behavior). Every tenant table carries `account_id`
  (FK → `accounts`, DEFAULT the Urjwan id `00000000-0000-0000-0000-000000000001`):
  products, creatives, angles, performance_records, upload_batches,
  upload_validation_sessions, summary_views, platform_field_mappings,
  audit_events, rating_rules (PK = account_id), platform_rating_rules
  (PK = (account_id, platform)). `creative_angles` has NO `account_id` — it's
  scoped transitively via its creative, so angle rename/delete **cascades must be
  bounded by a `creatives WHERE account_id` subquery** (else a shared angle string
  hits other brands). Reads: every `db/queries/*` condition-builder injects one
  `eq(table.accountId, await getActiveAccountId())`; writes: actions/routes stamp
  `accountId` on inserts and scope updates/deletes. The upload pipeline stores
  the account on the validation session and commits under THAT account (a
  mid-flow switch can't cross-write). `logAudit` stamps `account_id` (override
  param for the session-scoped upload audits). Single-account behaviour is
  unchanged because the filter = the only account = all rows. Migrations: **0013**
  (additive: accounts + `account_id` NOT NULL DEFAULT Urjwan + composite uniques —
  backward-compatible, deploy-safe alone) and **0014** (rating PK restructure —
  NOT backward-compatible: drops `rating_rules.id`, so it must land WITH the code,
  not before/after). Both applied to prod. To add a tenant table: add
  `accountId: accountId()`, scope its queries + writes, prefix any unique index
  with `account_id`. **A foreign-key target must be re-validated against the
  active account before a write** — the FK only enforces global existence
  (`creatives.product_id → products.id` is NOT a composite `(account_id,
  product_id)` FK), so an action writing a caller-supplied id must first look it
  up scoped to the account (see `productInAccount` in `app/actions/creative.ts`;
  the bulk-create path does the equivalent via an account-scoped name map). A
  multi-agent audit caught this on create/patchCreative after the initial ship.

### Granular per-user permissions

<!-- was CLAUDE.md L1346–1384 -->

- **Authorization is GRANULAR per-user permissions (2026-07) — DERIVE from the
  catalog, never re-list.** The old two-tier `requireEditor`/`requireAdmin` model
  is GONE. `lib/permissions.ts` is the single source of truth: `PERMISSION_GROUPS`
  (an `as const` catalog of 6 groups / 24 keys — 25 since `catalog.landing_pages`, 2026-10) → the `Permission` union +
  `ALL_PERMISSIONS` are derived from it, so any new capability is added in ONE
  place and every surface (checks, the Team UI, nav) follows.
  - **Storage:** `users.role` (`admin` | `editor` | `viewer`, a tier) +
    `users.permissions text[]` NULLABLE (migration 0026, additive). `NULL` →
    derive from the role preset; a non-null array → an explicit ("Custom") grant.
    `resolvePermissions(role, permissions)`: admin → ALL; null → preset; array →
    the filtered explicit set (role tier is cosmetic below admin when the array
    is present). Presets: admin = everything, editor = `EDITOR_PRESET` (today's
    old `requireEditor` set EXACTLY — creative/campaign CRUD, import/upsert/
    cleanup, exclude), viewer = none.
  - **Enforcement (the server IS the boundary):** every mutating action/route
    calls `requirePermission(<perm>)` from `lib/auth.ts` (throws otherwise);
    admins bypass via `can()`. The 3 upload routes: validate/commit →
    `upload.import`, and re-check `upload.upsert` when `upsert` is on;
    thumbnail → `creative.edit`. `can(user, perm)` is pure+sync so Server
    Components gate rendered UI with it.
  - **UI gating is UX-only (hide, don't disable-only).** A `PermissionsProvider`
    (`components/auth/permissions-context.tsx`) seeded from the layout exposes
    `useCan(perm)` to Client Components; server pages/danger-zones gate with
    `can(user, perm)`. Nav derives visibility via `visibleNavItems()` in
    `nav-items.ts` (per-item `perms`, shown if the user holds ANY). Never rely on
    hidden UI for security — the action/route check is the real gate.
  - **The unified Team page** (`/admin/users`, `users.manage`) is the ONE place
    to add people and manage access: a directory, a member drawer and the invite
    panel. How it writes is above ("A member is edited by ONE action").
    (`/admin/access` is a redirect stub → `/admin/users`;
    the old per-row `UserRoleSelect` + `updateUserRole` were removed — the card's
    preset selector supersedes them.)

### "Manage users & access" was admin-equivalent (D1, 2026-10-23)

The 2026-10-23 system audit (B-01) found that every Team mutation checked
only `requirePermission("users.manage")`. A non-admin holder could invite
`role: "admin"`, promote anyone to admin, reset the admin's password (and
sign in as them — the audit row was the only trace), and hand out
permissions and brands they never had: a restricted holder could invite an
every-brand user. Nothing in the catalog label ("Manage users & access") or
the docs said the permission equalled admin. The user chose option (a) of
three — enforce "you can't grant what you don't hold" — over making it
admin-only or removing it.

The fix is the invariant above: one pure guard, used by the five write paths
and by the Team page's components, so the two can't disagree. Two choices
in it went past the letter of the decision and are flagged for the user:
a holder can't REMOVE a permission or brand they don't hold either (a
manager works inside their own scope in both directions), and below admin a
password can be set only for someone whose access is within the
manager's — not just "never an admin's" — because a reset hands the
manager that person's access. This supersedes the history above that says
"a `users.manage` editor may grant any brand": the Team page still LISTS
every brand (so a card shows the person's real brands), but a restricted
manager's invite offers only their own, and brands they don't belong to are
greyed out on every card.

The scratch tests that proved the escalations were ported into
`tests/db/team-guard.test.ts`: 19 of its 33 cases failed before the guard
(every refusal) and all pass after.

### The sign-in throttle that never existed (D2, 2026-10-23)

Tech-spec had described a sign-in throttle since 2026-09 — five failures per
email in fifteen minutes, counted from `auth.signin_failed` rows — and a DB
test "pinned" it. The audit (B-02) found two things wrong at once. `signIn`
never counted anything: the commit that claimed the throttle only added an
import, and the test re-implemented the counter against rows it inserted
itself, so it passed with no feature behind it. And the rows it would have
counted were never written: `logAudit` looked up the active brand, which
throws for a visitor with no session, and swallowed the error. The local dev
database held exactly one `auth.signin_failed` row, from before tenancy.

The user decided anonymous attempts file under the oldest brand. The throttle
now runs first in `signIn` — before the user lookup and the password check —
and the test drives the real action with an empty cookie jar and the real
tenant module, so it fails the way production failed (4 of its 7 cases fail
on the old action). The lesson generalizes beyond auth: a test that copies the
code under test proves the copy.

**Per address (F1, 2026-10-24).** Reviewing D2 surfaced the cost of keying
on the email alone: anyone could lock anyone out for 15 minutes by typing
their email five times. The user chose to count per (email, network
address) — the address Vercel reports in `x-forwarded-for` / `x-real-ip`,
stored on each failure as `meta.ip` and counted through a new partial
expression index (migration 0059) — and to say so when it happens: a
throttled attempt reads "Too many attempts — try again in 15 minutes."
instead of the generic wrong-password sentence. Unknown emails throttle the
same way, so the sentence reveals nothing. When the host reports no address,
the count falls back to the email across every address. The trade-off that
comes with it: five guesses per address per window, so many addresses buy
many guesses; bcrypt and the generic wrong-password message remain the
other half of the defence.

### Sessions that could not be ended (D3, 2026-10-23)

The session cookie is stateless — `<userId>.<issuedAtMs>.<hmac>` — which
keeps the Edge middleware DB-free but meant nothing could end a session
before its 30 days ran out. Signing out deleted only that browser's cookie;
changing a password, or an admin resetting it (the documented recovery from
a leaked session), left every existing cookie working (audit B-19). The user
chose to fix it: one nullable column, `sessions_revoked_at`, compared with
the cookie's own signed issued-at inside `auth()`. No cookie-format change,
so nobody was signed out by the deploy. Sign-out now means "sign out
everywhere" (the decision's wording: sign-out, password change and admin
reset end the person's other sessions); the password change re-issues the
current device's cookie so the person who changed it stays in. Pinned
through the real actions in `tests/db/sessions.test.ts` (4 of its 6 cases
fail on the old code).

**Two sign-outs (F2, 2026-10-24).** Making the one "Sign out" end every
session changed what a familiar button does without changing its label —
signing out of a shared laptop also signed you out of your phone. The user
chose two items: "Sign out" is this device again (it clears the cookie and
stamps nothing), and a new "Sign out everywhere" in the avatar menu is the
D3 behaviour. The password change and the admin reset are unchanged. Each
sign-out audits under its own action, and the two-device test in
`tests/db/sessions.test.ts` pins both (3 of its 7 cases fail on the D3
code).

**The keys that outlived a password change (2026-12-05).** The system audit
found the stamp was read by `auth()` alone: a personal API key and an OAuth
grant resolve their user through `loadUserById`, which never looks at it, so
a password changed because something leaked left a leaked key or connected
client working until someone revoked it by hand. Asked whether ending
sessions should disconnect them too, the user said yes. They are revoked as
ROWS (`revoked_at`; a pending code's `consumed_at`), not compared with a
second stamp, so the Account page's key and connection lists stay true, and
`endSessions` writes them in one transaction with the stamp and, for a
password change, the new hash — the three sites that used to write the stamp
inline now call it. Deactivating or removing a member was already covered:
identity refuses a gone person's keys and grants.


### The Team page could not let anyone go (D4, 2026-11-06)

The user's words: "the current user management system is so bad. the flow,
the options… I can't even delete a user?!" — and a brief to review the whole
feature and rebuild it to the market's standard without further guidance.

What was there: one always-open invite form (name, email, role, a password
the inviter typed and had to remember, brands), then one full-height card
per member with the entire permission grid, the brands grid and a Set
password button — fifteen members made a wall of some four hundred
checkboxes. No search, no status, no sign-in history, no way to suspend or
remove a person: a departed teammate's row stayed forever with a working
password, and the only lever was resetting it to something nobody knew.

What the market does (Vercel, Linear, Notion, Slack, GitHub organisations):
a members directory — one row per person with role, access scope and last
activity, search, a row menu — an Invite button that opens a dialog, a
detail surface for one person, and two distinct ways out: **suspend /
deactivate** (reversible, keeps everything) and **remove** (final; the
person's work stays attributed, the seat frees up). Apps without a mailer
hand the inviter the credentials once (the API-token "shown once" pattern
this app already had).

What was built, and the judgment calls inside it:

- **A row list, not a `DataTable`.** A directory of people has five short
  facts, no totals, no export and nothing to sort by except the name; the
  table primitive's 960px floor would have made the phone a sideways scroll
  for them. The list follows the Activity feed's row pattern.
- **A drawer, not a page.** The old card's access editor and brands section
  moved into a right-hand Sheet (the Price Structure settings drawer's
  shape) that a row opens; `?member=<id>` mirrors it so a link or reload
  lands on the same person. It refuses to close over unsaved changes in
  either editor — the old card could not lose a half-edited grid; a drawer
  that swallows one would be a regression — and says so in a toast.
- **Remove is a TOMBSTONE, not a hard delete.** Eighteen tables reference
  `users.id` with no cascade (every `created_by`, the upload batches, the
  audit actor); a hard delete would have meant either refusing anyone who
  ever did anything or nulling the history's names. The row stays,
  stamped, invisible to the Team page and dead at the door; the email is
  freed by a partial unique index. From the user's seat it is a delete.
- **Deactivate is the reversible door, so it gets the house destructive
  dialog without the typing step** (the Budget Plan precedent); reactivate
  is one click; remove is the full preview → acknowledge → type-the-name.
- **The starter password is generated** (14 unambiguous characters, no
  0/O/1/l/I) and shown once beside the email with "Copy both" — the
  inviter no longer invents "Welcome123" and no longer has to remember it.
- **"Last sign-in", not "last active".** Stamping on every request would be
  a write per page view; the honest fact is the sign-in, backfilled from
  the audit rows every sign-in already wrote.
- **`lockActiveAdminCount`** replaced the inline count in `updateUserAccess`
  (now `updateMember`)
  so demote, deactivate and remove share the one `FOR UPDATE` rule, now
  over active admins only.

Decided alone because the brief said to; each line above is the kind of
choice the user could look at and want otherwise, and the report named
them.

### Audit events that couldn't find their entities (2026-11)

The per-entity Activity history (a creative's, a campaign's, a budget
month's) needed every action that affected the entity, wherever it was done.
The audit trail had them, but not addressably: `upload.commit` stored counts,
`upload.rollback` hard-deleted the records it described, `upload.bulk_delete`
stored filters, the exclusion-rule events stored no targets (a deleted rule
lost even its own), `angle.*` stored a count, and the bulk import stored
names. `audit_event_entities` (migration 0068) is the link, written by
`writeAudit` beside its event; every writer now resolves what it touched
inside its transaction, before its deletes. Alongside: `exclusion.rule_delete`
stores the rule's target, `campaign.update` the old platform,
`creative.update` the stages' from→to and the angle names added and removed,
`exclusion.exclude/include` the record's campaign. The never-written
`creative.bulk_status` action left the catalog (its old rows keep their label
through `LEGACY_AUDIT_LABELS`).

**The backfill (migration 0069) recovers only what the stored rows still
say:** events on a creative/campaign link themselves, `budget.update` its
month, `exclusion.exclude/include` `meta.creativeId`, `upload.commit` the
batch's SURVIVING records. Old rollbacks, cleanups, rule sweeps and deletes,
the other side of creative/campaign deletes, angle renames/deletes and bulk
creates are UNRECOVERABLE — they stored no ids — and stay in the brand-wide
audit feed only. Idempotent (`ON CONFLICT DO NOTHING`).

### Brands you can tell apart at a glance (2026-11)

The user asked for a colour and an icon per brand so a brand is known at a
glance, alongside moving the active brand from the browser-wide cookie to
the tab. Choices (user-confirmed): an UPLOADED logo with the brand's initial
on its colour as the fallback; a fixed set of swatches rather than a free
picker, so no brand can read as a pacing verdict or be unreadable in a
theme; shown in the switcher, the Brands list, a 2 px top-bar accent and as
the tab title's prefix (not the tab icon — the `app/icon.png` rule stands).
A logo is FITTED into a transparent 128 px square, never cropped, because a
wordmark would lose its ends. The upload is a server action (unlike the
avatar's route) so it revalidates like every other brand edit — one render,
no `router.refresh()`.

### The brand moved from the cookie to the URL (2026-11)

Asked for directly: "I can't open two tabs on different brands." The cookie
was per BROWSER, so a switch in one tab silently re-aimed every other tab —
and it was worse than inconvenient: a tab still SHOWING brand A wrote into
brand B (the 2026-11-01 `brandChanged` pin patched only the preview-then-
commit flows; a plain create — a product, a campaign — still crossed). The
URL is the only thing every request carries, which is why Gmail, Vercel and
GitHub put the account there too; a query param was rejected as too easy to
drop. A real `[brand]` segment rather than a middleware rewrite, so the
layout re-renders when the brand changes instead of keeping the old one's
top bar. User decisions: a refusal screen (not a silent swap) for a brand you
can't open; an item's page switches to its section's list WITH a toast.
Walked: two tabs on two brands, a product created in the older tab landed in
its own brand while the other was the browser's last.

### Security round of the system audit (2026-12-06)

The audit's security items, fixed or decided:
- **Security headers** (`next.config.ts` `headers()`): no framing
  (`X-Frame-Options: DENY` + `frame-ancestors 'none'`), `nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, HSTS for two years,
  camera/mic/location off. A script-src CSP is NOT set: Next's inline
  bootstrap needs nonces, a change of its own.
- **Sign-in timing.** An unknown email now spends the same bcrypt time
  against a per-instance dummy hash, so response time no longer tells a
  known address from an unknown one. Still open, on purpose: "This account
  has no password set yet" names an existing account (it is the person's
  only way to learn why), and the throttle stays per (email, address) — F1's
  decision, so a stranger can't lock you out; a spray across many emails
  from one address isn't capped.
- **A removed member's photo** can be cleared, never replaced
  (`writeAvatar`): the tombstone keeps the face history shows.
- **Ids through Zod.** `renameAngle`/`deleteAngle` and the saved-summary
  actions check their id with `uuidSchema` (`validators/shared.ts`); the hand
  regex in `summary-view.ts` is gone.
- **Errors.** The thumbnail upload route logs the storage error and answers
  "Upload failed." — the raw message could name the store.
- **Kept, noted:** an admin resetting their OWN password on the Team page
  isn't asked for the current one (documented behaviour; changing it is a
  product call). The thumbnail URL check accepts any
  `*.public.blob.vercel-storage.com` host rather than ours alone — pinning it
  needs the store id from the token at build time, unverifiable locally.
  `canonicalOrigin` trusts `x-forwarded-host` without `APP_ORIGIN`, which on
  Vercel is set by the edge, not the client.
