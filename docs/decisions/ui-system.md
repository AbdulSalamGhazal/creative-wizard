# The UI system

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. The history is MOVED VERBATIM from CLAUDE.md's old
> Learned section — if it disagrees with the invariants above it, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- **The Advertisements menu (2026-12, the agreed Advertising list):**
  **Overview** (`/overview`; Dashboard + Changes, 2026-12) · Library · Ads ·
  Campaigns (its "Ad sets only" view is `/ad-sets`, which lights Campaigns)
  · Canvas · Funnel · **Landing pages** · Analyzers
  (Compare · **Breakdown** — angles · types · products · **Fatigue**) ·
  **Ads settings**. The retired pages' URLs redirect with their query
  (`brandRedirectKeepingQuery`): Changes → `/overview#what-changed`, Angles / Types →
  `/trends/breakdown?view=…`, Launches → `/trends/fatigue`. **Upload ads is not a nav item** — the Upload
  button on Ads (the page's own derived gate, `NAV_ROUTE_GATES["/uploads"]`)
  and ⌘K lead there, and the page names its way back. **Ads settings** holds
  Rate rules · Active window · Exclusions · Column names, each behind the
  permission it had; **Configuration** is gone (2026-12-25):
  Brands is its own Admin page and who is told is a tab of Notifications. Products and Angles open from small links under the
  Library's title, never tabs equal to the creatives. Every old address
  redirects (`/admin/catalog?tab=rating|exclusions|status|mapping|platforms`,
  `/uploads?tab=mapping`, `/library?tab=landing-pages`, `/trends/landing-pages`
  with its query, `/trends/video` → Ads `?types=video`).
- **Home is `/`, the page a brand opens on (2026-12-25, Admin list 6.1–6.12).**
  First line of the menu, above every module. It works NOTHING out: spend,
  revenue, ROAS and their plan are Budget's `buildRangeModel` drawn in Budget's
  own `RangeCard`; CML is `pricingResults` (`db/queries/home.ts`, pure rules in
  `lib/home.ts`). A new figure there comes from the page that owns it, and
  links to it. "This month so far" is judged as Budget judges the whole month;
  the dates live in the URL only, never in the saved range.
  - **The CML card's bar splits net revenue into COGS · Ads · Extra costs ·
    CML (2026-12-27)** in the mockup's colours (COGS grey, Ads violet, Extra amber, CML
    green: `price-structure.md`), from `HomeCml.split`: Pricing's own
    four shares. While CML is withheld there is no bar and the card says why; a
    part missing would draw a lie. A loss has no CML piece, only its red figure.
  - **A part nobody uploaded is "—", never 0** (`homeTotals`, `spendOnDay`),
    and yesterday's ROAS waits for every running platform.
  - **Each part shows to whoever may open the page behind it** (`homeAccess`):
    without Budget the plan never reaches the browser, and without any of its
    pages (`HOME_GATE`) `/` sends them to `firstOpenPage`.
  - **Needs attention is about NOW**, whatever dates are picked: at most five
    (`HOME_MAX`), heaviest first, only what the person can open and act on
    (`lib/home-attention.ts`). The four alerts read the same list.
  - **Eight smaller figures sit under the three cards (2026-12-27, user's
    pick of three mockups)**: Orders, Net revenue, Average order, Ad cost per
    order, Gross profit, Delivery rate, New customers, Running ads
    (`homeStats`, `HomeStatsTiles`), each beside the EQUAL PERIOD BEFORE
    (`prevPeriod`) and each a door to its page. Orders are Budget's series;
    Net revenue is Pricing's (before VAT; "—" without a live setup or its
    page); the three Store figures are Store · Insights' own helpers and show
    to whoever opens Insights; Running ads to whoever opens Ads. Ad cost per
    order counts only days EVERY running platform is uploaded
    (`adCostPerOrder`), so half a day's ads never reads as cheap orders.
  - **"All your brands" is the last part, full width, with two brands or
    more, only those they may open**: total tiles, then one row per brand and
    a total line. A total is `brandTotals`: counts and money summed; Average
    order, ROAS and CML divide the SUMS of their parts (each brand's dollars
    at its own rate, via `RangeCardData.roas.parts`), never a mean of the
    brands' ratios, and a brand missing one side of a ratio leaves both.
    Store money stays SAR and ad spend USD: no tile adds the two.
  - The Overview's old links (`/?platforms=…`) redirect with their query.
- **A timestamp's date is its BUSINESS day (2026-11-01).** `isoDate`
  (lib/format) shows a timestamp's day in `BUSINESS_TZ` (KSA) — the UTC day
  put a batch uploaded at 00:47 KSA under the previous date — and returns a
  `YYYY-MM-DD` calendar date untouched, so a stored day never shifts.
- Two themes on ONE axis (light, the default · dark); every colour is a CSS var
  set in both.
- **Every theme declares its `color-scheme`** (`light` in `:root`, `dark` in
  `.dark`) so native chrome —
  scrollbars, date/number pickers, `<select>` menus — follows the theme
  (2026-10-31; before it, every dark theme drew light scrollbars and a
  near-black calendar glyph on a dark field).
- **ONE keyboard focus ring.** A base-layer `:focus-visible` outline in the
  ring colour covers every control that draws none of its own; a primitive
  that draws a `ring` sets `outline-none`. Never `focus:outline-none` without
  a replacement, and a text field's focus border is `focus:border-brand`,
  never `line-2` (invisible against `line`). A control inside a sideways
  scroll box (the `PageTabs` row) insets its ring (`-outline-offset-2`), or
  the box clips it to two stray bars.
- Text on a series/avatar fill follows the fill's lightness: the series vars
  are light in the dark theme and deep in the light one, so
  `UserAvatar` initials are `text-white dark:text-background` (a former
  member's "?" sits on `surface-3`, so it takes `text-ink-2`) — and so are
  Spend by rating's in-segment percentages on the pos/warn/neg fills.
- ONE UI font; there is no font switcher.
- Every route renders `PageShell` + `PageHeader`, ships a tailored
  `loading.tsx`, sets a `metadata.title`, and works at 375px.
- **A page subtitle is ONE fact — a count, a range — never helper prose**
  (D25). A page's purpose is its title; a note that states a STANDING RULE
  ("Actuals are raw totals", "Counts only — no revenue comparison") is
  `PageHeader`'s `info` — an ⓘ beside the title. **A back link reads "Back to
  «Page»"** with the page's own label ("Back to Library", "Back to Upload
  ads"); the Analyzers pages (ex-Trends, plus Compare) have none (the hub
  they pointed at is a redirect) and carry the "Analyzers" eyebrow instead
  (D26). Campaign detail is on
  `PageHeader` too — no page hand-rolls its header.
- **Copy voice (C-26/D29):** a failure reads "Couldn't …" with no full stop;
  a success toast names the thing in curly quotes with no full stop
  (`Created “Hook 01”`); a form's failure shows once, in the inline banner,
  never also as a toast; the house noun is **Rate** ("Rate rules").
- **Use the shared primitives; if one doesn't fit, EXTEND it — don't fork it.**
  A searchable pick of ONE from a long list is `SearchSelect`
  (`components/ui/search-select.tsx`, 2026-11-24 — the Exclusions picker,
  moved when "New ad set" needed the same control); a URL-backed "By …"
  switch is `ParamSwitch`.
- Any component that drives a route or search-param change uses
  `useNavTransition`, or the progress bar never shows — except a SHALLOW
  presentation param (a sort, an Ads column toggle; D12, tables-columns.md),
  which rewrites the URL with the history API, renders nothing on the server
  and lands instantly, so there is nothing for a progress bar to report.
  Pinned by `components/nav-transition.test.ts` (W3-6): a bare
  `router.push`/`replace` fails the suite — the scatter points, the bell, the
  Compare metric blocks and the after-save navigations all bypassed it.
- Nav is ONE source (`nav-items.ts`) for both the desktop and mobile navs.
- **A gated nav item's permissions are DERIVED from its page's gates**
  (`NAV_ROUTE_GATES` in `lib/page-gates.ts`, where every gated page's tabs and
  actions are declared once and the pages filter with them) — never
  hand-listed. A page shows in the sidebar to anyone who can open or act on
  one of its gated parts, and to nobody it would 404 (D18, 2026-10; pinned by
  `components/layout/nav-gates.test.ts`).
- Empty states are designed, numbers are tabular, dash means NULL. **An empty
  state is `EmptyState`** (components/ui/empty-state.tsx, D24) — never a
  hand-rolled dashed box — with ONE hint per kind and the button that does
  it: `filtered` "Try a wider date range or clear filters." (Show lifetime ·
  Clear filters), `range` "Try a wider date range.", `filters` "Try clearing
  filters."; a first-use state passes its own hint and action. "Clear
  filters" is the page bar's own Clear, registered through
  `lib/filter-scope.ts`; each button renders only when it would change
  something, and a chart beside an empty table shows the hint without them
  (`buttons={false}`). Pinned by `components/ui/empty-state.test.ts`.
- A horizontal scroll box that holds `sr-only` text is `relative`, or the
  label escapes it and widens the page at 375px.
- **Nothing in normal flow may be wider than a 375px frame (W3, 2026-10).**
  A `Badge` carrying a SENTENCE (the Dashboard's summary chip, a Trends
  range) wraps — `h-auto max-w-full whitespace-normal` — because the
  primitive is `whitespace-nowrap shrink-0` for one-word chips; a KPI tile's
  header (label + delta + "New") stacks inside a narrow tile through its
  `@container` (`@max-[12rem]:flex-col`), skeleton too, and its label drops
  the icon and wraps there instead of ending in "…" (2026-12-14); a responsive
  `Sparkline`'s "no data" dash is `width: 100%`, not its logical width; the
  date popover is one month below `sm` (`collisionPadding`, viewport-capped
  width). On a phone one overflow widens the layout viewport, so
  `position: fixed` surfaces (the filter sheet) grow with it and look broken
  themselves — measure `scrollWidth` before blaming the fixed element.
- To reveal an item inside a scroll box, set THAT box's `scrollLeft`/
  `scrollTop` — never `scrollIntoView`, which scrolls the window too.
- A person's picture is `UserAvatar` (components/user/user-avatar.tsx) —
  photo, else initials; never a hand-rolled avatar (2026-10-20).
- **Navigation stays in the tab's brand (2026-11).** Links come from
  `@/components/nav/link`, `useRouter`/`usePathname` from `@/lib/brand-nav`
  (`usePathname` returns the app path, brand stripped), a dashboard page
  redirects with `brandRedirect`, an `/api/*` call is `brandFetch`, a history
  write is `shallowHref`. Pinned by `app/brand-nav.test.ts` →
  `docs/decisions/tenancy-auth.md`.
- A BRAND's picture is `BrandMark` (components/account/brand-mark.tsx) —
  its logo on a white tile, else its initial on its colour; its colour comes
  only through `brandColor()` (lib/brand-style.ts). Never hand-roll either
  (2026-11). The active brand also paints a 2 px accent along the top bar's
  top edge — OVERLAID (absolute), so it adds nothing to the header's height.
- **The header's height is ONE token, `--header` (2026-12-27):** 56px on a
  phone, 64px from 48rem, set in `app/globals.css`. Whatever sticks under the
  header or measures from it reads the token (`top-[var(--header)]`); never
  write `top-14` or `h-14` for it again.
- **A page ships what it draws (2026-12-14, user-approved).** Three rules,
  each pinned:
  - **A link that REPEATS — a table row, a card in a grid, a leaderboard
    entry — says `prefetch="intent"`** (`components/nav/link.tsx`): its page
    is prepared when someone points at it, touches it or tabs to it, never
    because it scrolled into view. A one-off link keeps Next's default.
    (`app/brand-nav.test.ts`, with the bounded exceptions named.)
  - **A client module never reaches zod.** A URL vocabulary, a codec or a
    limit the browser needs lives in `lib/*` (`ads-params`, `compare-params`,
    `filter-keys`, `creative-sort`, `csv-params`, `budget`) or
    `price-structure/limits`; its validator imports it and re-exports it for
    server callers. (`app/client-bundle.test.ts`.)
  - **A calendar is `LazyCalendar`** (`components/ui/lazy-calendar.tsx`) with
    `calendarIntent` spread on the button that opens it — never
    `ui/calendar` directly. (`app/client-bundle.test.ts`.)
- **ONE render per action (W2-1, 2026-10).** A server action that calls
  `revalidatePath`/`revalidateTag` (or writes a cookie) re-renders the
  CALLER's page and ships the tree in its response — any path, Next 15 does
  not match it. So: a caller that STAYS keeps the action's revalidation and
  never `router.refresh()`es after it; a caller that NAVIGATES away (create,
  delete, rename) uses an action that does NOT revalidate, and the navigation
  is the render. A preference write (range, Excluded, toast scope, filters,
  columns) revalidates nothing. Pinned by `app/actions/action-calls.test.ts`.
  **The one exception (2026-10-26): the page being left must be fresh on
  Back.** Back/Forward serve the Router Cache regardless of staleness, and
  only a revalidation purges it — so `createCreative` revalidates
  `/library/new` although its caller navigates away (Back returned the form
  with the suggestion list from BEFORE the create, and the Library grid
  without the new creative). The price is one extra render of that small page
  in the action's response; take it only where Back has new expectations.
  `createParentCampaign` is the second (2026-12-27): its dialog sits over the
  Campaigns list, and Back must show the campaign just added.
- **An editor with an explicit Save mounts `UnsavedChangesGuard`**
  (components/ui/unsaved-changes-guard.tsx) and never a hand-rolled
  `beforeunload`. While dirty, an in-app link opens the house dialog ("Keep
  editing" / "Discard and leave" — discard resets the draft, then the guard
  pushes the destination); a reload or tab close gets the browser prompt.
  Which clicks count is the pure `lib/unsaved-guard.ts` (new-tab clicks,
  downloads, hash jumps and cross-origin links pass). By default the
  browser's Back button and programmatic navigations (⌘K, the brand switcher)
  are NOT intercepted. **`strict` (2026-12-28, the creative page) guards those
  too:** every brand-aware `router.push/replace` asks the leave gate first
  (`leaveBlocked` in `lib/brand-nav.ts`; a navigation the guard must not
  question — its own, a rename, leaving a deleted entity — goes through
  `leaveFreely`), and Back is caught by sitting one same-URL history entry
  above the page while dirty (`armBackGuard`; the entry is dropped when the
  draft is clean, and ONLY while the page still sits on it — a date change
  pushed above it is never undone). A strict guard lets the page's own query
  changes pass. With `onSave` the dialog reads "Save your changes?", names
  the changed fields and offers Keep editing / Discard / Save; a save that
  fails closes the dialog and stays. Budget plan and the rating rules still
  mount the default guard.
- **An action and a navigation never overlap in the router's queue.** Next 15
  discards a pending action's state and schedules a full `router.refresh()`
  when a navigation starts behind it (`needsRefresh`) — the destination
  renders twice. `lib/router-queue.ts` holds both cures: a caller that
  navigates after an action does so after `await actionSettled()` (the
  action's promise resolves a few microtasks BEFORE the router clears it); a
  fire-and-forget write paired with a navigation goes out behind it with
  `afterNavigation` (the date picker, the Excluded toggle, opening a
  notification; `lib/filter-prefs.ts` debounces). Pinned by
  `app/actions/action-calls.test.ts`.
- **Every client call to a server action goes through `safeAction`**
  (lib/action-failure.ts) and fails through `toastActionFailure`
  (lib/action-toast.ts) — a row toasts, a form shows it inline (`inline`), and
  a tab from before the last deploy always gets the persistent Reload toast.
  An editor, composer or dialog keeps the person's input on failure.
  `safeAction` lets a `redirect()`/`notFound()` through (sign-out). Pinned
  lexically by `app/actions/action-calls.test.ts`: every reference to an
  imported action in a client file sits inside `safeAction(…)`.

### The design protocol (Studio, user-approved 2026-12-25)

The look is "Studio" (`redesign/approach-c/00-system.html` is the picture of
it). The R-ids are the lines of the 2026-11 UI/UX audit that still hold. They bind every new surface and every edit to an old one. A rule
pinned by a test names it; `components/ui/style-guards.test.ts` (Agent 1's
guards) and `components/keyboard-access.test.ts` fail the suite on a
regression. **Not adopted** (held for discussion, so NOT rules): a `KpiGrid`
auto-fit wrapper, `text-2xs`/`text-3xs` scale tokens, a `ToggleChip`, a
DataTable min-width derived from visible columns, eyebrows on every Ads page,
and as-you-type name validation.

**Before anything is built: three mockups (2026-12-26, user rule)**
- Every new page, every addition to a page and every visible change to one is
  FIRST drawn as mockups in **three different approaches**, all inside Studio
  (its tokens, components and this protocol), at desktop and 375px, with the
  states the change adds. The user chooses one; nothing is built before that.
- The three must differ in a way the user can see (layout, hierarchy, where
  the thing lives), not three shades of one idea. Say which one you recommend.
- The chosen mockup is the brief: what it shows and the build disagree only
  after asking. A fix that restores what an approved design already shows (a
  bug, an overflow, a contrast failure) is not a change and needs no mockups.

**Colour, type, shape**
- **Tokens by their utility only:** `bg-module`, `bg-module-soft`,
  `text-module-ink`, `bg-surface-2`. Never `[var(--…)]` when a utility exists
  (R-090, guard).
- **One accent per module.** The shell sets `data-module` once
  (home · ads · budget · store · pricing · admin) and `--module` follows, so
  `brand`, `primary`, focus rings, active pills and links take the page's
  colour. Never name a module's own colour in a page; `bg-m-*` is for the nav.
  Three shades of one hue (2026-12-26): `brand`/`module` draws bars, dots and
  tints; `bg-primary` is the deeper fill that carries white text; the hue after
  `text-` is deeper again. So **text on a solid accent sits on `bg-primary`,
  never on `bg-brand`** (white on the Store orange is 2.8:1). One user-approved
  exception, 2026-12-27: the Store's own fill IS that orange, `#F2762E`, with
  white text in light. It is named in `app/contrast.test.ts`; no other pair may
  join it without the user's yes.
- **Text reads at 4.5:1 in both themes**, 3:1 when large.
  `app/contrast.test.ts` checks every text token against its surfaces; a new
  value that fails it is the wrong value. A disabled field keeps readable text
  (`bg-surface-3 text-ink-2`), never `opacity-50`.
- **A meaning has a FILL and a TEXT colour.** `bg-pos` / `bg-neg` / `bg-warn` /
  `bg-ahead` / `bg-behind` are the vivid fills; the same name after `text-` is
  a darker shade that reads on white. A tag or notice is the pair on a tint:
  `bg-neg/15 text-neg`, `bg-warn/20 text-warn`.
- **Text on a SOLID fill uses an on-fill token:** `text-on-module` on the
  accent, `text-on-fill` on `bg-destructive`, `text-on-fill-strong` (pos/warn).
  On a series, product, platform or avatar colour use `onFill(colour)`
  (`lib/palette.ts`): black or white, whichever reads, from a list the contrast
  test checks (no relative-colour CSS: older Safari ignores it). Never a literal hex
  (R-006).
- **One meaning per hue:** platform hues mean platforms. A breakdown INSIDE
  one platform (the Budget plan's objectives) uses shades of that platform's
  hue, never another platform's colour (R-064, budget.md). Pacing is ahead
  blue, behind amber, never green or red.
- **Weights run one step up:** `font-normal` is 500, medium 600, semibold 700,
  bold 800. Big numbers and page titles are bold.
- **Tabular figures are `tabular-nums`.** There is no `.num` class (R-091,
  guard).
- **Nothing is set in capitals.** `text-label` (headers, captions, tile
  labels) and `text-eyebrow` (the line over a title) are 12px bold sentence
  case; `cn()` treats both as sizes (R-051, guard).
- **Card and chart titles are the `CardTitle` default.** `text-label` is only
  for a group heading above a grid of cards (R-052).
- **Informational text at 12px or smaller is `text-ink-2`.** `ink-3` is for
  decoration or duplicated text only, and never on `surface-3` (R-038, guard).
- **Radius scale:** `rounded-xs` 6 (checkboxes, swatches); `sm` 8 (small
  buttons, menu items); `md` 12 (buttons, inputs, callouts, nested tiles);
  `lg` 20 (cards, tables, menus); `xl` 28 (dialogs, sheets); `full` (chips,
  pills, tabs, avatars). Inner ≤ outer. No bare `rounded`, no `2xl`+, no
  `rounded-[Npx]` (R-089, R-119, guard).
- **Depth is a shadow, not a line:** `shadow-1` cards, `shadow-2` menus,
  `shadow-3` dialogs. A hairline (`border-line`) only divides things INSIDE a
  card. A white card never also has a border (guard).
- **Spacing:** 24px between page sections, 16px between cards and as a card
  grid's gap, 12px inside a tile row (R-092).
- **A page h1 is `text-2xl sm:text-3xl`.** A long entity title passes
  `clampTitle` (two lines and a `title`) (R-030).

**Primitives (use them; extend, never fork)**
- **A tag is `<Chip>`** (components/ui/chip.tsx): a tinted pill, md 24px with
  12px text, sm 20px with 11px text, sentence case.
  `Badge` is only for sentence-length header chips. Entity status stays
  `StatusDot`; every period delta is `DeltaBadge`, which carries its baseline
  (`vs`, from `deltaVsLabel`) as a title and sr-only text (R-005, R-050).
- **A KPI breakdown by platform is small upright bars (Studio, 2026-12-27).**
  `MetricCard barLayout="columns"`: a two-letter code under each bar
  (`PLATFORM_SHORT`); the full name and value are the bar's `title` and
  screen-reader text. With one platform pinned the parts are campaigns or ad
  sets, which have no code, so they keep the named rows. A chart that belongs
  to a card's figures is drawn INSIDE it (`ChartShell bare`: the creative
  page's Results), never as a card in a card.
- **One KPI tile: `MetricCard`.** Every "label + big number" goes through it:
  `variant="quiet"` nested in a card, `size="sm"` for inline stats, a `figure`
  slot for a composed value. Skeletons use `metricCardFrame`. A per-platform
  breakdown renders only when ≥2 parts contribute (R-010, R-110, R-120).
- **One card frame: `Panel` / `panelClass`** (components/ui/panel.tsx): white,
  `rounded-lg`, `shadow-1`, 20px inside (16px on a phone), 12px nested; a
  sunken tile is `surface-2` with no shadow. **A card is a
  leaf:** never wrap a DataTable frame, a ChartShell or MetricCards in another
  bordered container (R-034, R-075).
- **A button is `Button`:** 40px (sm 32, xs 24), one primary per view in the
  accent; `secondary` is the soft accent, `outline` the white one. A filter, a
  toggle or a view choice in a bar is a 36px pill (`pillClass`), tinted when it
  is on; a choice of one is `SegmentedControl`; page tabs are ink pills.
- **A table is soft bars in a card:** `TABLE_FRAME` + `TABLE_SCROLLER` +
  `.soft-table` — hairlines between rows, a rounded hover bar, no vertical
  lines (a column-GROUP edge may keep one), a tinted total row. Pinned cells
  stay opaque (`bg-surface group-hover:bg-surface-2`). A table's title and
  tools go INSIDE its card through `DataTable`'s `heading`, which also holds the
  empty state; the grouped-header twins do it with `TABLE_HEADING` above
  `TABLE_ANCHOR`. Never a card around the table for them.
- **A number explains itself through `<Explain>`, and only in explanation
  mode (2026-12-28).** One switch per person in the account menu (also the
  key E, in shortcut mode), stored on the user (`users.explanation_mode`), one choice across
  brands and devices. OFF: a wrapped number renders exactly as before and
  carries NO explanation, not even a hover `title` that says how it is worked
  out (a title that shows the exact value or a cut-off name stays). ON: the
  number is tinted and opens ONE panel (right on a desktop, from the bottom on
  a phone) with the words from `lib/explain/catalog.ts`, the value, and the
  parts behind it when the page already holds them (`steps`; never a new
  query or new arithmetic for them). A KPI tile takes `MetricCard`'s `explain`
  prop. A value that repeats down a table column gets ONE door, on the column
  header. Never wrap a card, or anything inside a link or a button. The words
  state the rule the code follows: change the rule, change the entry in the
  same commit. `InfoTip` on headings and form fields is a different thing and
  stays visible in both states.
- **Notices are `<Callout>`** (neg / warn / info), a tint with no border; delete sections are
  `<DangerZone>` (components/ui/callout.tsx) (R-106).
- **Forms:** one `Field` (components/ui/field.tsx; `size="sm"` in dense
  grids), and a form's inline failure is `FormError` (`role="alert"`),
  referenced by the input's `aria-describedby` with `aria-invalid`. Toggles
  are the shared `Switch` (R-053, R-032, R-114).
- **What the server and the browser can disagree on comes from
  `components/layout/server-render.tsx`** (2026-12-26): a client component
  reads the time with `useNow()` and passes it to `relativeTime(x, now)`, and
  the address's query with `useServerSearch()`. Its own clock or
  `window.location` on the first pass is a hydration error (guard:
  `server-render.test.ts`). `dateTimeLabel` is always Riyadh time.
- **Two components in the dashboard layout work around React's own faults**
  (2026-12-26, Next 15.5.29; both guarded by `server-render.test.ts`):
  - `RouterNudge`: React drops a wake-up that comes in the middle of its own
    render, so a finished answer waited for the next click. Overview's date
    change stuck 10 times in 10 on a page at rest, before Studio too. It asks
    React to look again once the browser is idle.
  - `PageSlot`: in a layout or the shell, `{children}` never sits directly
    inside an HTML element. Still arriving, they made React start that element
    twice: error #418 on roughly one hard load in eight when several open at
    once, and the page drawn twice. Two places had it, `<main>` and the shell's
    outer `<div>`; which one fails depends on timing, so measure at least a
    hundred loads before calling it gone.
  - On a Next or React upgrade, take each out of a LOCAL PRODUCTION build and
    measure (a dev render shows neither): load Overview, wait 1.5 s, pick a
    date, ten times; then a hundred hard loads, six at once, counting #418.
- **A scroller inside a sheet or a panel is `relative`:** an `sr-only` label
  is absolute, so without it the label sizes the SHEET, which then scrolls its
  own content out of sight on a keyboard move (2026-12-26).
- **Dialogs:** `DialogContent` scrolls inside `100dvh`, `DialogFooter` is
  sticky — its sticky offset equals its negative margin (`-bottom-6 -mb-6`),
  because `bottom-0` counts from the padding-inset edge and lifted the footer
  over a short dialog's last line (2026-12-22; `dialog-footer.test.ts`) —
  and every destructive confirm opens with `ToneDialogTitle`. Every
  modal surface is the house Dialog, never a `role="dialog"` div; its header
  is left-aligned at every width, clear of the X (R-025,
  R-107, R-020).
- **A disabled control explains itself through `DisabledReason`**, never a
  `title` alone (R-007).
- **Pagination is `Pager`** (R-096). **An upload's validation result is the
  one grouped `ValidationReport`** (components/upload/validation-report.tsx)
  for ads AND store uploads, with a CSV export of the errors (R-012, R-061).
- **SegmentedControl is a radio group** with one tab stop and
  arrow/Home/End keys (R-024).
- **Hover reveals use `REVEAL_ON_HOVER`** (lib/utils): hover, focus-within,
  focus-visible, and always visible under `hover:none` (R-002, guard).

**Layout**
- **A data page uses the WHOLE window, at any width (2027-01-02, user rule).**
  `<main>` and the top bar have no max-width (both were capped at 89rem, so a
  wide monitor showed margins instead of columns; pinned by
  `style-guards.test.ts`). More width must mean more data:
  - Only these stay narrow: the `PageShell` lanes (`admin`, `form`,
    `import`), the public report page, a form's own fields when it sits under
    a data table (Team's invite, Brands' new brand: `max-w-4xl`), and prose (a
    report's text block: `max-w-3xl`).
  - A tile or card grid adds COLUMNS on a wide `@container/main`
    (`@min-[130rem]/main:grid-cols-8` for eight tiles) and its skeleton the
    same step; it doesn't just balloon. Pick a step that fills the rows.
  - A table's cells relax their name caps with the page, in ONE place
    (`globals.css`, under `.soft-table`): 26rem from a 96rem page, 40rem from
    130rem. Never a wide step per cell. Every `soft-table` is `w-full`
    (guarded): `min-w-max` alone had left the Ads table at its content's width.
  - An SVG with text in a stretched `viewBox` scales its LABELS too. Draw it at
    its measured width instead (`status-flow-diagram.tsx`, `roas-ladder.tsx`).
- **One page gutter: `--gutter`** (16px below sm, 24px from sm). Full-bleed
  bars use `mx-[calc(var(--gutter)*-1)]`, never a literal `-mx-6`/`px-6`
  pair (R-037).
- **Grids on pages that can host the comment dock key to the page column,
  not the viewport.** `<main>` is `@container/main`; use `@…:` container
  steps. A split editor names its own container (R-009, R-019, R-014).
- **A `loading.tsx` renders the page's own `PageShell width`** (R-057).
- **The entity rail is where an entity page's always-present buttons go
  (2026-11-21, user rule).** Every feature that adds a button to an entity
  page (creative, campaign, landing page, budget month, Price Structure
  version) asks "rail: yes or no, and why" in its plan — and a yes is a
  visible choice, so it is confirmed with the user. Panel faces sit above
  the divider, "open this elsewhere" links below it; icon + `RailLabel`
  name on hover/focus; the phone keeps an in-page button. Inline editing,
  the page's data controls and destructive actions stay in the page.
  → comments-notifications.md, "The rail has TWO groups".
- **Chart marks:** a trend is a smooth 2.5px curve with a gradient under it
  (`components/charts/area-fill.tsx`; EVERY curve has one since 2026-12-27, fainter as
  the curves get more; a line drawn over bars and a dashed plan or earlier
  period stay lines),
  bars have 6px ends, a share is a donut, the grid is dashed and horizontal,
  axes have no lines, and the legend is pills. Curves never cross a gap.
- **Charts:** plot height through `plotClass(inFull, "lg" | "md")` (lg for a
  primary over-time chart, md in cards), line weight through `CHART_STROKE`,
  every chart root has `accessibilityLayer`, and `ChartShell` requires a
  `summary` (its accessible name). A day-by-day axis shows EVERY day: a
  pause keeps its width, never two dates side by side with a line across
  (`fillDailyGaps`; Compare: `compareChartRows`, a break). A chart's metric, Smooth and Group live in
  shallow URL params through `useChartView(prefix)`; the Dashboard's tiles
  and chart share the `ot` prefix (R-022, R-023, R-101, R-102, R-070).
- **Toasts are an ink pill at the top centre**, under the header, so they never
  cover the docked comment panel (R-086).

**Page anatomy and copy**
- **A tabbed page keeps its own name as the h1** (R-113). **Header first,
  then the FilterShell bar** — the FilterStrip pages too, since 18.14
  (2026-12); PageShell has no `filterStrip` slot any more (R-043).
- **A header never restates a control's state on desktop:** no range,
  platform, Excluded or sort recap beside the bar that shows it (R-049,
  R-044, R-063).
- **A tab title is "Section · Label"** on a page with an eyebrow (Budget,
  Store, Pricing) (R-100).
- **A unit is printed once:** a table whose header says "(SAR)" prints bare
  amounts (`sarBare`) (R-111).
- **A riyal amount is "1,234.50 SAR" — the code AFTER the number, everywhere**
  (user decision, 2026-12-06). `sar` / `sar0` / `sarCompact` in `lib/format.ts`
  all print it that way; never
  `Intl`'s `style: "currency"` for SAR, which puts the code first. Store and
  Budget wrote "SAR 1,234.50" while Pricing wrote "1,234 SAR" until the audit
  caught it. Dollars are unchanged ("$1,234.50").
- **A timestamp in a table cell is its ISO day with the full date and time on
  hover** (`<time title={dateTimeLabel(…)}>{isoDate(…)}</time>`). The Pricing
  versions table printed "Dec 5, 2026, 3:40 PM" in three columns (audit,
  2026-12-06).
- **`SectionCard`'s `subtitle` is one fact; an explanation goes in its
  `info` ⓘ** (R-058).
- **Names render `dir="auto"`** (R-040).

**Navigation, states, touch**
- **⌘K opens at every width** (a Search icon below md) and lists pages,
  creatives, campaigns, ad sets and the user's saved views (R-001, R-027).
  ↵ opens the result here, ⌘↵ (Ctrl on Windows) in a new tab; the footer
  says so (2026-12-27).
- **The shell (Studio, 2026-12-25)** is described once, in tech-spec.md §8: a
  floating menu from `lg`, a bottom tab bar below it, and a header that names
  Module › Page. `bg-brand-soft` in a page means only "filter applied".
- **The menu's groups open INDEPENDENTLY** (user, 2026-12-25, replacing the
  one-open accordion of 2026-11-08): the open set is remembered per person, and
  arriving on a page opens its group. Group icons live on `NAV_SECTIONS` and
  never repeat an item's.
- **Page shortcuts are two LETTERS, declared on the nav data (2026-11-22,
  user-approved key map).** Group key then page key: G Advertisements,
  T Analyzers, B Budget, S Store, P Pricing, A Admin — B P is Budget · Plan.
  The letters live on `NAV_SECTIONS[].shortcut`, `NavItem.keys` and a hub's
  `hubShortcut` + `NavChild.keys`; `shortcutGroups` derives them from the
  VISIBLE nav, so a page the viewer can't see has no shortcut (absent from
  the list, keys do nothing). `nav-shortcuts.test.ts` fails on a page without
  keys, a duplicate, or a key outside its group. Letters, never positions: a
  number scheme was weighed and declined because positions move with
  permissions and reorders. Keys read the PHYSICAL key (`e.code`, so an
  Arabic layout works), stand down under ⌘/Ctrl/Alt, while typing, and under
  any dialog/menu (`ownsKeys`), and navigate through `navItemHref` so Budget
  keeps `?month=` and Pricing `?v=`. "?" (and the account menu's "Keyboard
  shortcuts", md+) opens the list; every sidebar tooltip carries its keys.
  A printed key is `Kbd` (`components/ui/kbd.tsx`).
- **Every letter shortcut waits for SHORTCUT MODE (2026-12-28, user
  decision).** One switch per person in the account menu, under Explanation
  mode; stored on the user (`users.shortcut_mode`), one choice across brands
  and devices, OFF for everyone until they turn it on, new members included.
  OFF: no letter, bracket or "?" does anything and nothing on screen prints
  one (sidebar, tooltips, the ⌘K rows, menu hints, the "Keyboard shortcuts"
  item). A new place that prints a shortcut reads `useShortcutMode()` first.
  ⌘K and Esc are not shortcuts in this sense: they always work.
- **The single keys: E explanation mode, R change the brand, D change the
  dates, `[` `]` previous and next dates.** None of them may lead a two-letter
  group (`nav-shortcuts.test.ts`). `resolveShortcut` decides what a press
  means and is pure; `lib/shortcut-targets.ts` is how the shell reaches the
  brand switcher and the page's date picker. A key without a target (one
  brand, a page with no dates) does nothing and is not in the "?" list. R
  opens the switcher with the cursor in its search field: type to filter,
  1–9 pick by the position SHOWN, Enter picks the highlighted one, through the
  same `choose()` as a click. D opens the page's `DateRangePicker` with focus
  inside: T today, Y yesterday, 7 last 7 days, M this month, L last month. A
  picker that is not the page's own range passes `keys={false}`; the page's own
  passes `keys` when it isn't the shared one (the Audit log).
- **An entity name links to its page** (an `href` on a table's identity
  column; row click alone is not enough) (R-008, R-015).
- **A gated page refuses in the shell with `AccessRefused` via
  `refusable()`**, never by throwing or with a 404; `notFound()` renders
  inside the shell (R-011, R-047).
- **Error and 404 wording is fixed (2026-12-27, the approved mockup).** Data
  that didn't arrive: "Temporarily unavailable" · "We could not reach the data
  just now. Nothing was lost." · Try again / Go to Home. A missing page: "This
  page does not exist" · "The link may be old, or the item was deleted." · one
  way back. Only a crash in the browser itself says "Something went wrong".
- **First use is designed:** analytics pages wrap their first table in
  `AdDataGate` ("No ad data yet" → Upload ads); Library and Store orders
  have their own first-use states (R-003, R-018, R-059).
- **Every client fetch shows loading, empty, and error with Retry** (R-095).
- **Compact controls grow their hit area on touch** with an invisible
  `::after` (8px each side), never by changing their look (R-036).

## History and rationale

*Moved verbatim from CLAUDE.md (2026-10). Line references are to the file
as it stood before the restructure.*

### Theming — one axis, two themes

- **Light is the default and `:root`; dark is `.dark`** (Studio, 2026-12-25,
  replacing Midnight / Contrast / Frost / Paper). next-themes
  (`attribute="class"`, `storageKey="cw-theme"`, `defaultTheme="light"`,
  `enableSystem`) puts the class on `<html>`; `dark:` matches `.dark`.
- **Three choices, two themes (2026-12-27):** Light · Dark · Auto in the
  account menu. Auto is next-themes' `system`, so `theme` may say "system":
  anything that needs to know what is on screen reads `resolvedTheme`.
- **A choice of one inside a menu is `DropdownMenuSegmented`**, the
  `SegmentedControl` look on the menu's own radio items: a menu swallows Tab,
  so the plain control can't be reached by keyboard there.
- **A new colour is set in both blocks** of `app/globals.css` and looked at in
  both. The dark data colours are lighter siblings of the light ones, never
  the same hex.
- **The module accent is `:root:has([data-module="…"])`**, so a dialog
  portalled out of the page still takes the page's colour.
- **Old choices are mapped before paint** by the inline script in
  `app/layout.tsx`: frost, paper, sand, rose → light; midnight, contrast,
  slate, carbon, ocean → dark; `system` is kept; anything else → light.

### One UI font

<!-- was CLAUDE.md L674–679 -->

- **ONE UI font — no font switcher.** Plus Jakarta Sans is the only UI font
  (`--ff-jakarta`), for headings and numbers too: `font-display` and
  `font-mono` are the same face. Arabic letters fall to Tajawal
  (`--ff-arabic`). Real code — a token, a config snippet — is `font-code`.
  (Studio, 2026-12-25, dropped Instrument Serif and IBM Plex Mono. 2026-07:
  the old `data-font` axis with Inter / Space Grotesk was removed — dead vars,
  the `[data-font]` selectors, the `cw-font` key, and the ThemeToggle font
  section all deleted.)

### Screenshot to clipboard

<!-- was CLAUDE.md L696–706 -->

- **Screenshot-to-clipboard** lives in the top bar (`components/layout/
  screenshot-button.tsx`). It renders the live page DOM to a PNG via
  `modern-screenshot` (dynamically imported, so it's not in the initial
  bundle; chosen over html2canvas because the SVG-foreignObject path renders
  this app's CSS variables / `color-mix()` correctly) and writes it to the
  clipboard with the async Clipboard API (HTTPS + a user gesture, both
  satisfied), falling back to a file download otherwise. It captures the whole
  page (`document.body`); nodes with `data-screenshot-exclude` (the button
  itself) and the sonner toaster are filtered out. A browser web app CANNOT
  silently capture the OS desktop — that needs `getDisplayMedia`, which always
  shows a picker; this DOM-render path is the no-prompt option.

### Shared UI primitives — the umbrella

<!-- was CLAUDE.md L834–836 -->

- **Shared UI primitives — DO NOT re-implement these per surface.** A
  consistency pass unified table + chart-control patterns that had drifted
  (each page had grown its own). Use them for any new table/chart:

### Chart metric picker + series legend

<!-- was CLAUDE.md L1078–1088 -->

  - **Chart metric pick → `components/charts/metric-picker.tsx` (`MetricPicker`)**
    — one segmented control (wraps when many options). Replaced the old mix of
    native `<select>`, shadcn `<Select>`, and ad-hoc pill/segment groups. On it:
    campaign creative chart, trends type×platform, metric-over-time,
    creative-perf-line.
  - **Chart series legend → `components/charts/series-legend.tsx`
    (`SeriesLegend`)** — one toggle-chip legend for show/hide series (funnel rate
    lines, campaign creative lines). It renders BELOW the plot via `ChartShell`'s
    `legend` slot (in both the inline card and the fullscreen overlay), never in
    the header zone; a "Show all" reset chip appears (via `onShowAll`) while any
    series is hidden.

### Chart header

<!-- was CLAUDE.md L1254–1260 -->

  - **Chart header → `ChartHeader` in `chart-shell.tsx`** — the one canonical
    line-chart header row: Title (`text-sm font-medium text-ink`, sentence case)
    → MetricPicker/segmented control → right-aligned cluster (Group → Smooth →
    Expand; the Fit toggle stays a conditional in-plot overlay). Never hand-roll
    a chart header or put loose text/legends in it — every ChartShell chart uses
    ChartHeader so titles read identically and the plot's top edge never varies.


### Global navigation progress bar

<!-- was CLAUDE.md L1261–1273 -->

- **Global navigation progress bar.** App Router has no route-change events, and
  same-route filter/date/sort changes navigate via `useTransition` — which keeps
  the current page visible with NO built-in spinner (reads as "nothing
  happened" on a slow query). Fix: a thin brand top bar (`NavProgressBar` in the
  dashboard layout) driven by the `navProgress` store in `lib/nav-progress.ts`.
  Any component that drives a route/searchParam change must use
  **`useNavTransition()`** (a drop-in `useTransition` that reports its pending
  state to the store) instead of React's `useTransition`, OR wrap a bare
  `router.push`/`replace` in the `startTransition` it returns (see
  `portfolio-table.tsx`). All the filter bars, the date picker's parents,
  views-control, metric-filter, and the campaigns table already do. New nav
  components: use `useNavTransition` or they won't show the loading bar.


### UI consistency pass

<!-- was CLAUDE.md L1274–1345 -->

- **UI consistency pass (2026-07, COMPLETE — one sub-item deferred) added
  shared primitives; a fresh session must REUSE these, not re-invent them.**
  - **Data-viz colors are theme-aware CSS vars, driven from `lib/palette.ts`.**
    Series/product/type/platform colors are now `var(--series-N)` /
    `var(--product-N)` / `var(--type-*)` / `var(--instagram|facebook|tiktok|
    snapchat)` — NOT hex literals. `:root` holds the light values and `.dark` in
    `app/globals.css` a lighter sibling of each. Recharts
    resolves `var()` in `fill`/`stroke`, and inline `style` resolves it too, so
    consumers just read the palette exports. Any NEW data color = a CSS var with
    a dark value (verify on both).
  - **`FUNNEL_METRIC_COLOR`** (lib/palette) is the single color-per-funnel-metric
    map (cpm/ctr/voc/atcRate/apRate/purchaseRate/cvr) — the dashboard funnel-rates
    card reads it (/funnel draws one rate at a time in the page's colour since
    2027-01); none collides with a
    platform hue. **`roas()`** in `lib/format` renders ROAS with the `×` suffix —
    use it everywhere ROAS shows.
  - **`PlatformLogo`** (`components/platform/platform-logo.tsx`) is the
    canonical platform mark: the official logo on the platform's palette colour,
    sized by the text beside it, before every platform name outside a sentence.
    `PlatformName` is the mark plus the name; `SeriesSwatch` picks the mark or a
    plain dot for a chart series. It replaced `PlatformDot` (2026-12-25).
    **`StatusDot`** (`components/ui/status-dot.tsx`) is the one entity-status
    look — 6px dot in the status colour + the label in `ink-2`: a creative's
    `StatusBadge` and a campaign's `CampaignStatusBadge` both render it, so the
    same concept never wears two looks (2026-11-01; the campaign badge had an
    8px dot and an ink/ink-3 label). Dense tables that need a letter use
    `StatusSquare`.
    **Nav is one source:** `components/layout/nav-items.ts`
    (`NAV_ITEMS`/`isActive`/`navSections`) drives BOTH the desktop `Sidebar` and
    the phone's tab bar. Items carry a `group`
    (`ads`|`budget`|`store`|`pricing`|`admin`); `navSections()` buckets the
    visible items into the five `NAV_SECTIONS` for both — restructure grouping
    there, never per-surface.
  - **`middleware.ts`** is the real auth boundary (Edge Web-Crypto HMAC verify of
    the `ccms_session` cookie); the dashboard layout check is now belt-and-braces.
  - **`MetricCard` has an `empty` prop** that suppresses the delta chip (no more
    red "Gone" on an empty range). All sticky filter bars sit at `top-[var(--header)] z-10`; a
    table's frame is `isolate` so nothing inside it outranks them (see
    tables-columns.md).
  - **Page shell = `PageShell` + `PageHeader`** (`components/layout/`). Every
    route renders `<PageShell>` (space-y-6 + a width lane: `full`/`admin`=4xl/
    `form`=2xl/`import`=3xl; its full-bleed `filterStrip` slot was removed in
    2026-12, 18.14) wrapping `<PageHeader eyebrow? backLink? title
    subtitle? rightSlot?>`. Don't hand-roll a page header.
  - **Every route ships a tailored `loading.tsx`** composed from
    `components/layout/page-skeletons.tsx` (FilterBar/Header/KpiRow/
    ChartCard/Table skeletons) — mirror the real page's shape, not a generic box.
  - **`ChartTooltip`** (`components/charts/chart-tooltip.tsx`) is the one Recharts
    tooltip surface (frosted popover); pass `className` for a width cap. Its
    sibling **`CHART_CURSOR`** is the one hover cursor for line, composed and
    scatter charts (`cursor={CHART_CURSOR}`: a dashed `--ink-3` rule — Recharts'
    default is a fixed `#ccc`); bar
    charts keep the `{ fill: "var(--surface-2)" }` band (2026-10-31).
  - **shadcn `Card` is the same card as `Panel`** — don't restyle it at a call
    site.
  - **Two micro-label tokens** in globals.css: `text-eyebrow` and `text-label`
    (see the design protocol). Snap arbitrary `text-[12/13px]` to `text-xs`.
  - **`lib/metric-labels.ts` (`METRIC_LABEL`)** is the single source for metric
    column labels (Impr./Conv./Revenue …) — tables read it, never re-spell.
  - **`lib/format` additions:** `monthDay()` (UTC "Mon D"), `usdCompact`/
    `intCompact` (no private per-chart `Intl` copies). Dash (`—`) means NULL
    only — a real `0` renders as `0`/`$0` (usd/int already do this).
  - **Forms:** shadcn `Select` + `Label` via a local `Field` helper (model:
    `creative-create-form`). Form-level errors render INLINE through
    `FormError`; toasts are for
    row/background mutations only (curly `“…”` quotes). Real `<form onSubmit>`
    so Enter submits; never put `disabled` on an `asChild` `<Link>`.
  - **New surfaces MUST use the shared primitives** — PageHeader/PageShell,
    Panel/Card, DataTable, MetricPicker, SeriesLegend, ChartTooltip, PlatformLogo,
    StatusDot,
    DeltaBadge, DownloadCsvButton, `lib/format` (incl. `roas()`/`monthDay`),
    `lib/palette` (incl. `FUNNEL_METRIC_COLOR`), `lib/metric-labels`
    (`METRIC_LABEL`) — never a hand-rolled local variant. Any new color is a CSS
    var with a value in both themes; any new
    page ships its own tailored `loading.tsx` and works at 375px. If a primitive
    doesn't fit, EXTEND it — don't fork it.
  - **DEFERRED, then DONE:** `campaign-funnel-table.tsx` (330 loc, own sort +
    drag-resize) moved onto `DataTable` in 2026-10, like `launch-fatigue.tsx`
    — see tables-columns.md, phase 3.


### The IA pass — names, routes, settings

<!-- was CLAUDE.md L1911–1943 -->

- **2026-09 IA pass — page names, routes, and where settings live.** The
  sidebar's Ads group reads **Dashboard · Library · Ads · Funnel · Campaigns ·
  Canvas · Trends · Compare · Upload ads** (Canvas was added later in 2026-09;
  the rest of the order is unchanged). **Superseded 2026-11-08 (user):** the section
  is labelled **Advertisements** (key still `ads`) and reads **Dashboard ·
  Library · Ads · Campaigns · Canvas · Funnel · Analyzers · Upload ads**;
  Analyzers is the old Trends hub with **Compare first** (`/compare` and
  `/trends/*` kept their URLs — saved links and comment anchors point there).
  Sections read Advertisements · Budget · Store · Pricing · Admin (Price structure was renamed Pricing the same day). The
  duplicate "Overview"/"Plan" in Budget and Price structure were KEPT on
  purpose: with one section open at a time its header sits right above them,
  and ⌘K, the rail and tab titles are section-qualified already. (Budget's Overview became Today on 2026-11-14; only "Plan" is still shared.) Three renames, and only
  ONE of them moved a URL:
  - **Library** — the Creatives page; the route really moved, `/creatives` →
    **`/library`** (`/creatives` and `/creatives/[name]` stay as PERMANENT
    redirects that preserve query params, so shared filter links and the
    detail pager's list-context still work).
  - **Ads** — `/summary` KEPT its URL (saved views hang off it); only its
    labels changed. The sidebar SECTION is also called "Ads" — that repetition
    is deliberate and user-approved.
  - **Upload ads** — `/uploads` KEPT its URL; labels only, symmetric with
    Store's "Upload orders".
  **Settings now live with what they configure**, as in-page tab rows built on
  the shared `components/layout/page-tabs.tsx` (which renders nothing when only
  one tab survives permission filtering): Library = *Creatives | Products |
  Angles*, `/uploads` = *History | CSV mapping* (the old **Platforms** tab is
  MERGED in as the mapping surface's readiness header), `/store/uploads` =
  *History | Order fields* (the source and channel mappings moved to Attribution,
  2026-12-24).
  Configuration (`/admin/catalog`) keeps exactly **Rate rules | Status | Brands
  | Exclusions | Notifications** (Notifications joined 2026-10; the row is
  `PageTabs` since W3-2). Permissions are UNCHANGED — the same key gates each
  tab (`catalog.products`, `catalog.angles`, `config.mappings`, `config.store`).
  Every retired `?tab=` value redirects to its new home (including `tab=tags`,
  for bookmarks predating the tag→angle rename), and `/admin/products` /
  `/admin/platforms` re-point. **Superseded 2026-12 (the Advertising list,
  batch 3):** Upload ads left the sidebar for a button on Ads; its CSV-mapping
  tab, Rate rules, Exclusions and the Active window (a Brands column since
  R-068) became **Ads settings** (`/ads-settings`, last in Advertisements);
  the landing-page registry left the Library for **Landing pages**
  (`/landing-pages`, ex-`/trends/landing-pages`) as its **All pages** tab;
  Products and Angles stayed on the Library as small links; the Video page
  went, its rates and viewer curve moving to each video's own page. Two things deliberately did NOT follow the
  Library rename: saved views' internal `page` key stays `"creatives"`
  (invisible plumbing — changing it would orphan every saved Library view), and
  the MCP tools stay `list_creatives`/`get_creative` (the ENTITY is still a
  creative). Code identifiers for the Ads page (`SummaryTable`,
  `listCreativeSummary`, `validators/summary`) likewise keep the "summary"
  name — the route did not move.

### The tab row scrolls instead of wrapping (2026-10)

- The Library gained a fourth tab (Landing pages) and, at 375px, the shared
  `PageTabs` row wrapped "Landing pages" onto two lines — the row had no
  overflow rule because three tabs had always fitted. Extended, not forked:
  tabs are `whitespace-nowrap shrink-0`, the row scrolls sideways (scrollbar
  hidden, the cut-off last tab is the cue), and the active tab is kept in
  view on mount/switch by setting the ROW's `scrollLeft`. (The first version
  used `scrollIntoView`, which also scrolls the WINDOW — every Back
  navigation onto a tabbed page yanked the reader up to the tab row. Caught
  by the independent review, 2026-10-20: never `scrollIntoView` to reveal
  something inside a scroll box.) The border moved to an INNER row so each tab's
  `-mb-px` underline still lands on the line without giving the scroll box a
  1px vertical overflow. Every page using `PageTabs` gets the same behaviour.
- Same pass, a trap worth naming: an `sr-only` label (absolutely positioned)
  inside a horizontally scrolling table escapes the scroll box unless the box
  is `relative` — it is positioned against the page instead, and widened the
  375px page to 817px. A scroll wrapper that holds `sr-only` text gets
  `relative`.


### One render per action, and no action call can crash a page (2026-10, W2-1 + W2-2)

- **The double render.** Every edit used to render the page twice: the
  action's `revalidatePath` already re-rendered the caller's page into its
  response (Next 15 sets `pathWasRevalidated` for ANY path — it does not check
  that the path matches the page), and 54 callers then `router.refresh()`ed,
  fetching the same tree again. Create, delete and rename did it three times —
  a rename re-rendered the OLD address, which by then 404'd. Measured with the
  audit harness: a field edit on creative detail ≈ 63 queries (~29 waste), a
  brand switch 43 + 43, a date pick on the Dashboard ~128 instead of 40. The
  comments domain had already fixed its own half (comments-notifications.md,
  `comment-latency.test.ts`); this generalised it. The fix is the invariant
  above: stay → keep the revalidation, drop the refresh; navigate → the action
  doesn't revalidate (`createCreative`, `deleteCreative`,
  `commitBulkCreatives`, `createCampaign` (since 2026-11:
  `createParentCampaign`, with `updateParentCampaign` and
  `deleteParentCampaign`), `deleteCampaign`,
  `commitStoreUpload`), and `patchCreative` / `updateCampaign` revalidate only
  when the name did NOT change.
- **The queue trap.** The date picker, once its refresh was gone, still cost
  two renders: it sent the preference write BEFORE its URL write, and Next 15
  treats a navigation that starts while a server action is pending as
  "discard the action, refresh afterwards" (`needsRefresh` in
  app-router-instance.js). The write now goes out a task later, behind the
  navigation, and the pick is one render (server log: one GET, one
  render-less POST). The same trap, the other way round, surfaced on the
  production-build walk: create, rename and delete each fetched the
  destination TWICE (a 13 KB navigation, then a 24 KB whole-tree refresh) —
  `router.push` on the line after `await` still lands while the router holds
  the action. Those callers (and sign-in, the campaign forms, the bulk import,
  the store commit) now `await actionSettled()` first; the bell and the
  notification centre navigate first and mark read behind it.
- **The crash.** 51 client callers awaited an action directly. A rejected
  call — a network blink, or (the common case, since `main` deploys several
  times a day) a tab from before the last deploy calling an action id the new
  server no longer knows — landed on the route's error boundary, and on
  creative detail took the header's multi-field draft and up to 5,000
  characters of notes with it; the top-bar callers hit `global-error`. Every
  caller now goes through `safeAction`; forms keep their input and show the
  failure inline via `toastActionFailure(…, { inline })`, rows toast, and a
  stale tab always gets the persistent "Wizard was updated — reload." toast.
  The guard reads every call lexically, so a new caller that awaits an action
  bare fails the suite.

### Chrome that only draws when opened loads when it's needed (2026-10, W2-8)

- The comment panel body (~2,300 lines: thread, composer, reactions, mention
  picker, markdown) and the ⌘K dialog (cmdk + both lists) were in every
  route's first download, though neither draws anything until opened. Both
  are now `next/dynamic` modules behind small eager shells
  (`comment-panel.tsx`, `command-palette.tsx`) that keep the toggle, the
  trigger and the shortcut. Each shell PRELOADS its module when the browser
  is idle (`requestIdleCallback`, a timeout on Safari) and the moment intent
  shows — pointer or focus on the toggle/trigger, ⌘/Ctrl going down — so a
  first open is as instant as before. ⌘K skips its idle preload on a touch
  phone (`(max-width: 767px) and (pointer: coarse)`): there is no trigger
  below `md` and no ⌘ key, so the palette can't open there (W3, 2026-10;
  superseded 2026-11-07 by R-001: a Search icon now opens it below `md`,
  and it preloads on that icon's pointer-down). The panel's loading frame has the
  body's shape and a working X; ⌘K draws nothing until ready.

### Two pages stream their sections (2026-10, D11)

- The Dashboard and creative detail showed one route skeleton until EVERY
  query was done — with one DB connection, the KPI tiles waited on the 25-odd
  chart and table queries below them. Each now renders its top in place and
  streams the rest through inner `<Suspense>` boundaries: the Dashboard's
  tiles (the KPI pair is started first, so it leads the connection's queue)
  then the overview; creative detail's editable header, then the pager, the
  analytics body and the records/activity. Each boundary's fallback is a
  skeleton of THAT section's shape and height (`dashboard-skeletons.tsx`,
  `creative-detail-skeletons.tsx`), and the routes' `loading.tsx` compose the
  same pieces, so the first paint hands over to streaming without a jump.
  The pager's skeleton keeps a working Back link. Total server time is
  unchanged; time to first content is what moved. Other pages keep their
  single route skeleton — streaming was decided for these two (D11).
- **The ⌘K creative list loads with the palette, not with the page (D13).**
  It was a query in the dashboard layout, shipped with every full render (up
  to 500 rows, ~85 B each) for a list most visits never open. `GET
  /api/palette` (`listCreativeOptions`) now serves it: fetched on idle or on
  intent with the dialog's code, kept per brand for the tab, and refreshed in
  the background on every open — so a creative made a minute ago is listed,
  which the layout props stopped guaranteeing once create/delete no longer
  re-render the layout (W2-1). The pages are usable while it loads; the list
  says "Loading creatives…", or "Couldn't load creatives · Retry".

### A formatter must render the same on the server and in the browser (2026-10, W2-10)

- The Dashboard hydrated with a mismatch in dev: the product donut's centre
  read "$78" in the browser and "$78.0" from the server, so React discarded
  the server HTML for the tree. `Intl.NumberFormat` with `style: "currency"`
  defaults its MINIMUM fraction digits to the currency's (2); with a compact
  maximum of 1, Node's ICU clamps the minimum to 1 and prints "$78.0" while
  browsers drop it. `usdCompact` / `sarCompact` now state
  `minimumFractionDigits: 0`, so both engines agree ("$78", "$1.2K"). Any new
  formatter that sets a maximum below the currency's default must set the
  minimum too (`lib/format.test.ts` pins these two).

### The sidebar reads the page gates (2026-10, D18 + W3-2)

- The nav's permission lists were hand-copied and had drifted from the pages.
  Every editor holds `record.exclude`, yet Configuration was not in their
  sidebar — while the refusal "Excluded by rule «…» — deactivate the rule in
  Configuration → Exclusions" sent them there. A user holding only
  `catalog.products`, `catalog.angles` or `config.mappings` saw
  "Configuration" and landed on its 404: those tabs had moved to the Library
  and Upload ads in the 2026-09 IA pass. `notify.manage`, `config.mappings`,
  `config.store` and `store.cleanup` holders could not find their pages at
  all. The fix moved every gated page's tab and action table into
  `lib/page-gates.ts`; the pages, the ⌘K palette and the sidebar all read it.
  Upload ads / Upload orders count only their GATED parts — their read-only
  history alone does not put them in a viewer's sidebar (unchanged).
- Same pass: Configuration's hand-made tab row became `PageTabs` (progress
  bar, nowrap, scrolls at 375px; it had five tabs where the docs said four).

### Back is a render too: the New creative form, and the unsaved-draft guard (2026-10-26)

- W2-1 made `createCreative` revalidate nothing, because its caller navigates
  to the new creative's page and that navigation is the one render. True for
  the forward path; Back then returned `/library/new` from the Router Cache
  with no refetch at all — the form's angle suggestions were the ones from
  before the create, and a second Back showed the Library grid without the
  creative just made. A new brand's team, creating creatives one after the
  other, typed the same angle every time (creatives.md, the Mesbah report).
  Any revalidation in a server action purges the client's Router Cache, so
  the action now revalidates `/library/new`: one extra render of the small
  form page in its response, and Back is fresh. The invariant above carries
  the exception and its test: take it only where Back has new expectations.
- The same report surfaced that the creative header's draft could be lost
  silently: the dropdown said "press Add to create it", Save changes was at
  the top (off-screen on a phone), and nothing guarded a navigation. App
  Router has no route-change event, so the house guard intercepts anchor
  clicks in the capture phase on `document` (before React's root listener, so
  the `Link` never fires), opens the house `Dialog`, and pushes the
  destination itself on discard; `beforeunload` covers a real leave. It is a
  component, not a hook, so the dialog comes with it and no editor forks one.
- **2026-12-28 — the guard learned Back, ⌘K and Save.** The creative page
  went from saving every field by itself to one Save, so a forgotten Save
  became possible and the user asked for "Discard or save" on leaving. The
  guard grew a `strict` mode (above) rather than a second component. Two
  things the signed-in walk caught that no unit test would: the first Back
  guard stepped back one entry whenever the draft became clean, which undid a
  date or Excluded change made while editing (now it steps back only from its
  own entry, told apart by an id in `history.state`); and in dev a discarded
  leave looks dead for as long as the destination page compiles.

### Keyboard page shortcuts (2026-11-22)

- The user proposed number keys: 1 opens the first section, a second number
  a page inside it. Weighed and declined together, for four reasons: the
  numbers would differ per person (the sidebar hides pages by permission),
  break on every reorder (the nav moves often), run out (Advertisements +
  Analyzers alone is fifteen pages), and say nothing about where they go.
  Three options were mocked up (letters · numbers with a guide · ⌘K search);
  the user picked letters only and approved the full key map, Analyzers as
  its own group (T — its URLs are `/trends`), sidebar tooltips plus an
  account-menu entry for discovery, and "hidden, does nothing" for a page
  the viewer can't open.
- The first key raises a strip at the bottom with that group's second keys
  (what the mockup showed); it lapses after 4 s, on Esc, on a click, on a
  navigation or on any key that isn't one of them. A modifier alone (Shift on
  the way to "?") does not end it.

### Shortcut mode, and keys for the brand and the dates (2026-12-28)

The user asked for the shortcuts to sit behind a switch like explanation mode,
and for two more actions on the keyboard. Picked: R for the brand (search, or a
number) and D for the dates with letters inside, plus `[` and `]`. Accepted
with it: the shortcuts people already used go quiet until each person turns
the mode on. No mockups: the user approved the description.

- Numbers are positions here, which the page shortcuts refuse. The difference
  is that the list is on screen with its numbers when one is pressed.
- The switcher became a `Popover` with a search field (a menu can't hold one).
  It is hand-written rather than `cmdk`, which stays out of the shell's first
  download (W2-8). The field is there with the mode off too; the digits pick
  only in shortcut mode.
- A second quick `[` continues from the first, not from the dates still on
  screen, so two presses go back two periods.
- Budget's month switchers and Pricing · Plan's own dates are not the shared
  picker, so D and the brackets do nothing there.

MCP: not extended. The mode is a display preference.

### The page-weight pass (2026-12-14)

- Measured on a local production build with 300 made-up creatives (sizes are
  compressed): a page's scripts were about 250–465 KB, of which some shipped
  to everyone and drew nothing. Five fixes, all approved together:
  1. The umbrella `radix-ui` package kept every part it re-exports on every
     page — `experimental.optimizePackageImports: ["radix-ui"]`, about 36 KB.
     Swapping to the `@radix-ui/react-*` packages would do the same with ten
     edits and ten dependencies.
  2. The logo was a 108 KB PNG loaded first on every page, drawn 40 px tall.
     Now a 300 px WebP, 28 KB. A root `.webp` had to join the middleware's
     public files, or the sign-in page's logo redirects to the sign-in page.
  3. Scrolling the Ads table sent 93 page requests, three queries each, for
     pages nobody opened. `prefetch={false}` alone was no answer — Next then
     skips the hover prefetch too, and every click waits.
  4. `react-day-picker`, 19 KB on 26 pages, for a popover most visits never
     open.
  5. zod, 12 KB on 27 pages, dragged in by column lists and URL codecs that
     sat in the same file as their schema.
- Result: every signed-in page 34–78 KB lighter (Dashboard 436 → 369, Ads
  326 → 251), and the same Ads scroll sends no page requests.
- `LazyCalendar` is hand-written rather than `next/dynamic`, whose failed
  load would take the page to its error screen; this one says "The calendar
  didn't load." in the popover, with Try again.
- Looked at and left: the Ads table draws every creative at once (about 98
  elements per row). Showing it in parts is a visible change, so it waits for
  the user to find Ads slow.

### Overview, Breakdown, Fatigue (2026-12, Ads list batch 4)

The Dashboard and Changes merged into **Overview** (1.24): What changed
replaced Top movers and sits after the funnel row — ten worst rows, then an
inline Show all (1.26), a By switch (platform · campaign · ad set · creative)
and a Sort switch (worst first · spend moved most); its links carry the
page's dates. Metric correlations went (1.36). Angles and Types merged into
**Breakdown** with a By switch (angles · types · products): the angles and
products views share the bubble chart, ONE ranked list with a platform
switch that names what we have too much and too little of (12.10–12.13,
`lib/mix-balance.ts`), and the four-reading table. **Launches became
Fatigue** (13): one row per creative per platform, active by default with a
switch for paused, and the counts filter the list. The menu shortcut `gd`
kept its keys under the new name.

### Explanation mode (2026-12-28)

The owner asked for a sign on the important numbers saying how each was worked
out, then replaced that with a mode: "if I'm confused or someone new to the
system, he will activate the explanation mode and see everything; when it's all
clear and we want a very simplistic interface, we can just turn it off." Three
mockups were drawn twice (`redesign/info-signs/`); the pick was B, "numbers as
doors". Decided with it: the choice lives with the account, one for every
brand; people already on the team start OFF, a newly invited member starts ON
(the column defaults to false and the two places that create a person write
true); the key is E ("Shift + ?" was the first suggestion and cannot work: "?"
already is Shift + /, and it opens the shortcut list); the signs on headings
and form fields stay as they are; a hover that explained a wired number is
removed, so off is truly off. On Home, pressing a number opens its explanation
while the card's link at its foot still goes to the page.

The first pass wired 47 numbers, the ones a colleague is most likely to
misread (`redesign/info-signs/shortlist.md`, section 1). The second pass, the
same day, wired the simpler ones a newcomer may still ask about (section 5):
106 entries in all. Every text was read against the code that works the number
out before it was used, and a dozen changed from the shortlist's wording. One
listed number has no door: Canvas's box size (the canvas legend already says
it in words). The same pass corrected six existing signs
(15% or more, the Total row, latest spend day, the plain average, the
less-ordered product, ad spend with extra costs). `lib/explain/catalog.test.ts`
fails on an entry no page uses.

MCP: not extended. The mode is a display preference and the catalog is fixed
words about rules, not brand data; the tools already return the numbers.

