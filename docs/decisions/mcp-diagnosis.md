# MCP, OAuth and AI diagnosis

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- **The MCP server is strictly READ-ONLY. Never add a mutating tool** — v1's
  whole design assumes it.
- Add a tool only via the registered-tool pattern in `lib/mcp/tools.ts`: a Zod
  input schema + `withBrand` + an existing `db/queries/*` fn. Never raw SQL.
- Tenancy is cookieless (`runWithTenant` + ALS) and validates the account is
  ALLOWED for the user; an access token resolves to its USER and scopes exactly
  as a personal token does.
- OAuth non-negotiables, all test-pinned: EXACT https `redirect_uri` matching
  with an error PAGE (never a redirect); PKCE S256; single-use 10-minute codes
  consumed by ONE atomic UPDATE; a replayed code revokes its family; refresh
  rotation with family revocation; opaque tokens stored as SHA-256; permissive
  CORS only on register/token/discovery, never authorize.
- **Diagnosis ASSEMBLES and INSTRUCTS — nothing in it calls an AI, holds a key,
  or writes.** Three layers stay separate: pure `lib/diagnosis.ts`, assembly in
  `db/queries/diagnosis.ts`, the MCP tool only wraps.
- The INTERVIEW rule, the ARTIFACT rule and the SELF-COMMITMENT sentence are
  the feature's spine; both sentences are string-pinned by named tests — do not
  delete either as redundant.
- The bundle must not lie by omission: NULLs preserved, a no-data day carries
  `records: 0`, caps are reported when they bite.
- **An unexpected tool failure says so generically** (2026-10): a thrown
  `McpToolError` is written for the model and reaches it; anything else (a
  Postgres error, a bug) goes to the server log and the model hears
  `MCP_UNEXPECTED_ERROR` — raw driver text named tables and constraints.
  Pinned by `lib/mcp/runtime.test.ts`.
- **The tools keep the app's clock** (C-25, 2026-10): "today" is `todayIso()`
  (KSA, lib/date-presets) and a range tool's default window is
  `defaultDateRange(30)` — the 30 days ending yesterday that the app's "Last 30
  days" shows. MCP had its own UTC "today" and a 31-day window ending today, so
  between 00:00 and 03:00 KSA the model was handed a day the app hadn't
  reached, and never the app's default window.

- **The MCP keeps up with the app (2026-11-11, user rule).** Every
  `db/queries/*` module is decided in `lib/mcp/coverage.ts`: `tools` (which
  tools read it) or `no` + why. `lib/mcp/coverage.test.ts` fails on an
  undecided module, a stale entry, or a tool name that isn't registered. A
  feature that adds data a user would ask their AI about extends the MCP in
  the same commit series, or says why not in its report.
- **Tools reuse the page's composition, never re-derive it.** `get_budget`
  reads `buildRangeModel` (`lib/budget-range.ts`) exactly as Budget → Daily
  does — the cards, the board's rows (with their platform-reported `results`),
  the reserve — and its `needs_attention` is `buildAttention`, the list Daily
  shows, and its `extra_costs` the deals on that month; `get_budget_review` runs
  `buildMonthReview` (its page is gone since 2026-12-24, the tool stays); `get_store` uses the Attribution page's
  helpers (`sumPlatformDays`, `reconDelta*`, `lib/store-attribution.ts`). When a page computes something in a
  component, lift it into the pure module first (as the Budget range model
  was, 2026-11-14), then call it from both.
- **`get_home` is the first tool for "how is the month going"** (2026-12-25):
  Home's own figures (the CML split included, 2026-12-27) and its
  needs-attention list (`homePayload`), each part
  left out for a member who can't open the page behind it. Since 2026-12-27
  it also states the page's smaller figures (`homeStats`), and
  **`get_brands_overview`** reads Home's "All your brands" part: every brand
  the member may open (`allowedAccountsForUser`) and `brandTotals`' totals.
  It takes no `brand`; `homeBrandFigures` is brand-explicit, so no tenant is entered.
- **Currency is stated per field when a tool mixes them.** Ads money is USD;
  Store money is SAR (`get_store`, and `revenue_sar` in `get_budget`). Field
  names carry the unit (`spend_usd`, `revenue_sar`) so the model can't add them.
- **A campaign-shaped tool STATES WHICH LEVEL it returns (2026-11).** The one
  shared `TWO_LEVELS` sentence (lib/mcp/tools.ts) sits in the description of
  `list_campaigns`, `get_campaign`, `get_timeseries`, `diagnose_campaign`,
  `get_canvas_patterns` — and of `get_creative` and `get_landing_pages`,
  whose per-ad-set breakdowns keep their old keys (`byCampaign`,
  `by_campaign`) and say so. **An ad-set row always carries the way up:**
  `campaign` (the full stored name), `ad_set`, and `parent_campaign` +
  `network` from the REGISTRY (never parsed off the name) — on
  `list_campaigns`, `get_campaign`, `get_creative` and `get_landing_pages`
  (2026-11-24). `get_campaign` echoes `level` at both levels, and each
  `dailyByAdSet` point carries the stored name that joins it to `adSets`. Tool NAMES and the default grain are unchanged — the
  default is the AD SET, because callers and saved prompts rely on it; the
  campaign is the roll-up: `level: "campaign"` on `list_campaigns`,
  `get_campaign` and `get_canvas_patterns`, `dimension: "parent_campaign"` on
  `get_timeseries`; `diagnose_campaign` reads ONE AD SET and has no campaign
  level — its bundle's conventions open with a TWO LEVELS line naming the ad
  set, its campaign and network, and telling the model to read every
  "campaign" in the bundle as "ad set" (the bundle's field names and its
  instructions are otherwise unchanged). Never add a tool whose rows could be
  read as either level.

- **A member's AI reads only the pages they can open (2026-12-25).** Every tool
  names its page in `TOOL_GATES` (lib/mcp/tool-gates.ts); a refusal names the
  permission to ask for, and `get_store` drops the parts of a Store page the
  member can't open (`storeParts`). A tool with no entry is refused, and the
  test fails first.
- **"Connect your AI" lists what the AI can read from `AI_TOPICS`
  (lib/mcp/topics.ts)**, in the menu's words with a question to try, cut to the
  member's own pages. A new tool joins a topic or `topics.test.ts` fails.

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### AI campaign diagnosis

<!-- was CLAUDE.md L66–119 -->

- **AI CAMPAIGN DIAGNOSIS (2026-10) — the system ASSEMBLES and INSTRUCTS; it
  does not diagnose.** User decision ("option 2"): one read-only MCP tool,
  `diagnose_campaign`, returns a complete diagnostic bundle for one campaign
  plus the instructions for producing the report, and the user's OWN Claude
  does the thinking. **Nothing in this path calls an AI, holds an API key, or
  writes** — that was the point of choosing it, and adding any of those makes
  it a different feature. **It stays read-only like every other MCP tool;
  never add a mutating path for this.**
  - **Three layers, deliberately separate:** `lib/diagnosis.ts` is PURE (the
    bundle's shape, the serializer, the authored conventions + instructions),
    `db/queries/diagnosis.ts` assembles it from the queries the pages already
    use, and `lib/mcp/tools.ts` only wraps it in the house envelope. A future
    in-system page (option 3) renders the SAME bundle from the SAME serializer
    — which is why assembly never happens inside the MCP tool.
  - **THE INTERVIEW RULE is the feature's spine** (user decision), TUNED
    2026-10 from the first real transcript: the model asks for what the system
    does not have — **reach and frequency explicitly** — but **does NOT block
    the report on it**. Every section the bundle can answer ships; a
    conclusion that genuinely needs the missing data (any fatigue/saturation
    call) asks for it AT THAT POINT, marks that section "PENDING YOUR DATA",
    and is completed when the user answers. If they decline, every dependent
    conclusion is marked as resting on an assumption. A right diagnosis still
    outranks a fast one — the tuning changed the SCOPE of the wait, not the
    standard.
  - **The artifact rule is imperative, not a preference** — it did not fire
    when it read as one. The report MUST be created as an artifact (one
    self-contained HTML document), never as chat text or markdown tables; chat
    gets at most one sentence pointing to it; and data supplied later UPDATES
    the artifact (or issues a v2) rather than being answered in chat. **It
    binds EVERY version** — the first report with its PENDING sections and
    every reissue.
  - **SELF-COMMITMENT (2026-10) — the model restates the promise in its own
    words.** Rule 1 requires every chat message that asks the user for data to
    END with the verbatim sentence "When you answer, I'll update the report as
    an artifact — never as chat text." WHY: our instructions are DATA to the
    consuming Claude app, and the designed flow puts 2–3 turns between them and
    the report (tool call → question → answer → report) behind a ~26K-token
    bundle — in practice the report came back as chat text. A commitment the
    model wrote itself one turn earlier is what it actually re-reads. **Do not
    delete either sentence as redundant; both are string-pinned** by named
    tests in `lib/diagnosis.test.ts`.
  - **The bundle must not lie by omission:** NULLs are preserved (a metric the
    campaign's platform cannot report is `null`, never 0 — `nullUnavailable`),
    a no-data day carries `records: 0` so a gap can't read as a measured zero,
    caps (20 creatives / 26 weeks) are REPORTED when they bite, and the
    conventions block names what is absent (no reach/frequency, store
    attribution is platform-level only, no audience/placement/creative-asset
    data) so a confident model can't invent it.
  - **The report contract** (user-approved order): Verdict → Do this →
    Creative cards → Funnel vs benchmark → Budget context → Fine print,
    rendered as ONE self-contained HTML artifact, in English. The instructions
    and the section order are string-pinned by tests — a careless edit there
    degrades every diagnosis silently.


### MCP server

<!-- was CLAUDE.md L121–121 -->

- **MCP server (2026-07) — `/api/mcp/mcp`, bearer-authed, strictly READ-ONLY.** A remote MCP server (`mcp-handler`, route `app/api/mcp/[transport]/route.ts`) lets each user connect their own LLM to read-only analytics. Auth = a bearer token, and since 2026-10 it may be EITHER a personal access token (`api_tokens`; `lib/api-token.ts` — SHA-256 stored, raw `cwz_…` shown once, constant-time verify, revoke) OR an OAuth access token (next bullet); the route picks by prefix; `/api/mcp` is EXCLUDED from `middleware.ts` (its own bearer gate). Cookieless tenancy: `runWithTenant(accountId, userId, fn)` (`lib/tenant.ts` + `lib/tenant-context.ts` ALS) that `getActiveAccountId()`/`auth()` consult first — validates the account is ALLOWED for the user. **Add a tool ONLY via the registered-tool pattern in `lib/mcp/tools.ts`: a Zod input schema + `withBrand` + reuse a `db/queries/*` fn (never raw SQL), compact JSON out with a `{brand,range}` echo. NEVER add a mutating tool** (v1 is read-only; the whole design assumes it). Endpoint is `/api/mcp/mcp` (mcp-handler appends the transport segment to the `/api/mcp` basePath), not `/api/mcp`. Migration 0029 (additive `api_tokens`).

### OAuth 2.1

<!-- was CLAUDE.md L122–122 -->

- **OAuth 2.1 (2026-10, migration 0051) — connecting is a BROWSER SIGN-IN; keys still work.** The app is also the authorization server for its own MCP endpoint (`lib/oauth.ts` + `/api/oauth/*` + `/.well-known/*`): a 401 carries `WWW-Authenticate: …resource_metadata`, the client registers itself (RFC 7591), the user approves on `/oauth/consent`, and the code becomes an opaque access + refresh pair. **DUAL AUTH is the state**: personal `cwz_` tokens are unchanged and are the only path for `http://localhost` callbacks (mcp-remote, Claude Desktop), since registration is https-only; retiring them is a later decision. **No JWT and no new dependency** — opaque tokens stored as SHA-256, so Revoke is instant. Non-negotiables, all test-pinned: EXACT https redirect_uri matching with an error PAGE (never a redirect) when the client can't be verified; PKCE S256 required; single-use 10-minute codes consumed by ONE atomic `UPDATE … WHERE consumed_at IS NULL RETURNING`; a replayed code revokes the family it issued; refresh tokens rotate and reuse revokes the family; `family_id` is the grant lineage everything acts on; permissive CORS ONLY on register/token/discovery (never authorize — it reads the session cookie); `/api/oauth` + `/.well-known` leave the middleware gate, and the authorize route does its own session bounce to /signin. The issuer is ONE value (`canonicalOrigin`, `APP_ORIGIN` in prod). An access token resolves to its USER, and brand scoping follows that user exactly as a personal token does. **Ending a person's sessions disconnects both kinds** (2026-12-05, user decision): "Sign out everywhere", a password change and an admin's reset or sign-out revoke every personal token and OAuth grant of theirs (`endSessions`, `docs/decisions/tenancy-auth.md`) — the client reconnects through the browser sign-in, a key is made again.

### Catching up after five weeks (2026-11-11)

<!-- new -->

- **The gap and its cause.** The user reported "the MCP isn't reading the
  latest updates". The data was current (every platform through the day
  before); the TOOLS were not — the last one was added 2026-10-03, and
  Budget, the Store module, landing pages, Trends and Pricing all shipped
  afterwards with no tool. No rule, checklist or test asked a feature session
  whether the MCP should read its data, so nobody decided either way. Fix:
  the coverage register + test above, and a Workflow rule in CLAUDE.md.
- **Added, all read-only:** `list_products`, `get_budget`, `get_store`,
  `get_landing_pages`, `get_trends`. **Declined by the user:** Pricing (Price
  Structure) — costs and margins stay off the MCP (reopened 2026-11-27 for
  Actual CML alone — see "Actual CML" below).
- **Budget restructure (2026-11-14).** Budget became Today · Daily · Analysis
  · Review · Plan on one math path, and the MCP followed in the same commit
  series. `get_budget` now reads `buildRangeModel` — the keys it already
  returned are unchanged, and each platform row gained `data_through` (its
  real last data day), `projected_month_end` and `needed_per_day`, plus a
  top-level `needs_attention` (`buildAttention`: reserve overshoot at month
  end, platforms off pace, unplanned spend, stale uploads — as data, the
  model phrases it). **New, read-only: `get_budget_review`** — the last N
  months (1–24, default 12) as Review reads them: actual spend against the
  plan the month ended with AND the first plan on record, store revenue and
  ROAS against target, the reserve, the plan-save count, a `summary` over the
  closed months and `plan_changes` (the newest 20 revision summaries). Only
  closed months are judged; the running month carries `pace_to_date`.
  `lib/mcp/coverage.ts` lists both tools under `budget`. Daily's per-day
  cells and Analysis's product cut have no tool of their own.

### The campaign level on three more tools (2026-11-24)

Delivery 2 of the campaign / ad set split gave six screens a campaign level;
the MCP reads what they read. No new tool — three existing ones take the
level, each defaulting to what it has always returned:

- **`get_campaign`** — `level: "campaign"` reads ONE campaign in depth (the
  gap delivery 1 left): `name` is the campaign's own name, `network` only when
  two networks share it (the tool looks the name up on each and asks if it
  finds two). Returns the campaign (network, status, ad-set count, objectives,
  platforms), `totals` over every record of its ad sets (`campaignAnalytics`
  with a `{ parentId }` scope), every registered ad set side by side
  (`parentCampaignAdSets`, `has_data: false` for one with nothing in the
  range) and `dailyByAdSet` — the campaign page's own queries.
- **`get_timeseries`** — `dimension: "parent_campaign"` beside `platform` and
  `campaign` (= the ad set, the historical name). Keys are campaign names,
  "Name (Network)" only on a real collision.
- **`get_canvas_patterns`** — `level: "campaign"` folds each campaign's ad
  sets together, exactly as the Canvas's `Show: Campaigns` does (the same
  `canvasGraph` + `canvasInsights`); the result echoes `level`, and a campaign
  item carries `network` and `ad_sets`.

**2027-01:** `get_funnel` reads what the Funnel page reads (`funnelDays` +
`lib/funnel-days.ts`): the range, the dates it is `against` (`before` ·
`weekday` · `none` · any `from..to`), the cost of each stage, the platforms
whose zeros are read as not reported, the step that `fellMost` with the
platform behind it and the conversions the old rate would have brought, and
each day on `by_day`. Its description had promised deltas it never returned.

Not extended, on purpose: a campaign level in `get_funnel` (it returns totals,
not per-campaign rows, at either level) and `get_trends` (angles and types — the Changes
page's per-entity deltas have never been on the MCP). **2026-12:** `get_trends`
grew `by_product` (Breakdown's Products view) and `fatigue` (the Fatigue
page's rows — per creative per platform, active and paused, worst first,
with which test caught each); What changed stays off it, as before. The
same month `get_creative` grew `rate` (total + per platform, the verdict with
the spend, days and ROAS behind it) and `fatigue` (per platform + all
platforms added up) — the creative page's two new blocks. Exclusion rules stay an
admin surface. `tests/db/mcp.test.ts` pins all three.

### Two levels: campaigns above ad sets (2026-11-23)

The app gained a Campaign level above what it had always called a campaign
(an ad set — `docs/decisions/campaigns.md`). The MCP's tool NAMES and default
grain did not change, on purpose: the user's daily-check and audit prompts
call `list_campaigns` / `get_campaign` / `diagnose_campaign` and read one row
per ad set. So `list_campaigns` takes `level: "ad_set"` (default — each row
now also carries `parent_campaign` and `ad_set`, the two parts of its stored
name) or `level: "campaign"` (one row per campaign, rolled up by
`portfolioParentCampaigns` from the summed records, with `ad_sets`,
`objectives`, `network` and `has_data`); `get_campaign` is one AD SET and
names its `parent_campaign` / `network` / `ad_set`. Every campaign-shaped
description carries one shared sentence (`TWO_LEVELS`) saying which level it
means. `lib/mcp/coverage.ts` lists `parent-campaign` under both tools. No
campaign-level `get_*` tool yet — it follows with delivery 2.

### Campaign objective on every campaign row (2026-11-20)

The tables sweep gave the creative page's campaigns table an Objective
column; the user asked for the MCP to carry it too. `list_campaigns` and
`get_campaign` already named it; `get_creative`'s `byCampaign` and
`get_landing_pages`' `by_campaign` (one page in depth) now carry
`objective` as well — read off `campaignMix`, which groups by the campaign,
so no query changed. `tests/db/mcp.test.ts` pins it on `get_creative`.

### Canvas patterns (2026-11-20)

The Canvas was a "no" in the coverage register — its node graph is a picture
of facts other tools return. Its new Rate patterns are not: "which winners
haven't we scaled?" is a question the user asks their AI. **New, read-only:
`get_canvas_patterns`** — for a range (default the app's last 30 days) and the
usual platform / product / include_excluded fields, the Canvas insight strip
as data: no live creatives · idle actives · losing everywhere · leans on one ·
unscaled winners · most shared, each with its entities and their pairings
(spend, ROAS, Rate, live, last spend day). It calls the page's own
`canvasGraph` + `canvasInsights` (+ `inspectFor` for detail), so a definition
lives once. `coverage.ts`: `canvas` → `tools: ["get_canvas_patterns"]`.
Pinned by `tests/db/mcp.test.ts`.

Later the same day (Canvas C7) the strip gained **launched** — creatives and
campaigns whose first-ever real spend falls in the range — and so did the tool:
a `launched` pattern whose items carry `first_spend_day`. Same function, no new
tool (user decision).

### Actual CML (2026-11-27)

The user reopened the 2026-11-11 "Pricing stays off" decision for ONE thing:
the real CML that Pricing · Actual computes. **New, read-only:
`get_actual_cml`** — for a range (default the app's last 30 days) and an
optional `version` (name or id; omitted = the one the user opened last, else
the most recently opened): the page's own `actualFacts` + `actualMappings` +
`computeActual` against the version's active plan, projected by
`lib/mcp/price-structure-actual.ts` (rounding only). SAR before VAT; CML is
null while the page says "Incomplete". The ONE tool that checks a grant:
`price_structure.view`, because the module's three grants are its only door
in the app. `coverage.ts`: `price-structure` and `price-structure-actual` →
`get_actual_cml`. Pinned by `tests/db/mcp.test.ts`.

**2026-12-25 — `get_pricing_setup`.** With one live setup per brand, "what do we
sell at, and what does it leave?" has one answer, so the setup joined the MCP
(the user's list, 5.9): targets, products, offers and the plan of the live
setup, or of a scenario by name. `get_actual_cml` now reads the live setup when
no `version` is named. A member's private trial is never read.

**2026-12-25 (later) — both follow the pages.** `get_actual_cml` returns the
Results page's own model (`pricingResults`): the plan at the time, or the
current plan. It no longer takes a scenario, because Results compares with
what was live. `get_pricing_setup` carries the plan's dates, totals and shares,
and `get_budget` says which days are not planned (`not_planned_days`). Whether
Budget still matches a committed plan is readable from the two.

**2026-12-29 — the sales mix.** `get_actual_cml` carries `sales_mix`: each
product's share of what sold beside the plan's share, by orders and by net
revenue, a projection of the Results page's own `ResultsModel.mix`.

### Security round of the system audit (2026-12-06)

- **Body caps on `/api/mcp`.** The pinned SDK (1.26, held exactly by
  mcp-handler 1.1) has advisories for unbounded request bodies and JSON-RPC
  batches. Until the SDK upgrade (mcp-handler 2 moves to
  `@modelcontextprotocol/server` v2 — a migration of its own), the route
  refuses, AFTER authentication, a body over 256 KB or a batch over 20 with
  a 413. The SDK's other advisories don't apply here: no experimental tasks,
  its own bearer auth unused (ours is `authenticate`), and it is never a
  client.
- **Body cap on `/api/oauth/register`** (2026-12-14, user-approved): 64 KB,
  refused with a 413 before the parse, through the same `readCappedBody`
  (`lib/capped-body.ts`). The address is public, and zod 3 keeps an issue per
  bad element (GHSA-mrhx-c7xc-m3w5): `.max(10)` on the list did not stop a
  4.4 MB body from costing ~600 MB. Checked the same day and not reachable
  here: drizzle-orm's identifier escaping (GHSA-gpj5-g38j-94v9 — every alias
  and identifier is a constant; keep it so) and postcss (our own CSS, at
  build time).
- **OAuth code replay.** The code claim and the token issue are now one
  transaction: a replay that arrived between them used to revoke a family
  with no tokens yet, leaving the winner's pair alive.
- **Open registration is bounded per row**: every `redirect_uris` entry ≤
  2048 chars, `grant_types`/`response_types` ≤ 10 entries of ≤ 64. The NUMBER
  of registrations is still unbounded (no per-address limit) — noted, not
  built. The MCP rate limit is in-memory per instance, as before.

**2026-12-30 — `list_reports` and `get_report`.** The Reports module's two read-only tools: the brand's
reports with their versions and live-link counts, and one report — the live one refilled now, or a saved
version by number — with every block's numbers. Gated by `open.reports`, and each block is withheld from a
reader whose page for it is closed, exactly as the page does; a version is never read through a public
link's whole view. Values are page-native (USD for ads, SAR for CML), not converted to the report's currency
choice, and the description says so. `db/queries/reports` is `tools` in `lib/mcp/coverage.ts`.

**2027-01-02 — `get_report` returns tables and the chart looks.** A report's new table block comes back row by
row (`one_row_per`, `columns` with each number's page and unit, `rows`, `total`, `rows_not_shown`), a chart
with its bucket, split series, plan and running total, and the report names its `comparison`. Same gate, same
withholding; no new tool, no new `db/queries` module (`kpisBy` lives in `performance`, already read).

**2026-12-31 — reports mix pages' numbers.** A Figures block, the new Statement block and a chart can now
hold numbers from Ads, Budget, Store and Pricing together, so `get_report` returns each number with `from`
(its page), its `unit`, its `plan` where its own page has one, and — when it has no value — why
(`no_number_because`, or `withheld` when that page is closed to the reader, number by number). A statement
comes back as `lines`, a two-line chart as `second_metric`/`second`, the "Products sold" table with orders,
net revenue and CML. No new tool; both descriptions say so.
