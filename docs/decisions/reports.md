# Reports

> **Read this file before changing this domain.** CLAUDE.md carries the
> sharpest invariants; everything below is the full set plus the history
> that produced them. If the history disagrees with the invariants, the
> invariants win and the history is telling you why the rule exists.

## Invariants

- **A report computes nothing of its own.** It is a recipe (`ReportDoc`, one
  jsonb document in `reports.data`, validated by `validators/reports.ts` on
  write AND read) and `computeReport` (`db/queries/reports.ts`) fills it from
  the SAME queries the pages use — Ads figures and rankings, `buildRangeModel`
  for pace, the Pricing actual-CML reader. A new block kind reads an existing
  query; it never writes SQL or a formula in the module.
- **Eight block kinds**, declared once in `REPORT_BLOCK_KINDS` (`lib/reports.ts`):
  figures · statement · trend · ranked · pace · cml · text · insight. Options
  (figures, metrics, dimensions, periods, themes, highlights) each have ONE
  `*_META` table in `lib/reports.ts`; the editor, the validator and the MCP
  derive from it.
- **ONE catalogue of numbers (`REPORT_FIGURES` + `REPORT_FIGURE_META`,
  2026-12-31).** Every number a report can print is one entry: its label,
  unit, format and SOURCE (`REPORT_SOURCE_META`: Ads · Budget · Store ·
  Pricing · Pricing plan — the page, its grants, its colour). A figures block,
  a statement and a chart all pick from it, so numbers from different pages
  sit in ONE block. Each is still filled by its own page's query
  (`figureValues`): Ads `kpis`, Budget `homeBudget` → `buildRangeModel`, Store
  `storeInsightsKpis`, Pricing `pricingResults`. Adding a number = one catalogue
  entry + one line in its source's reader; never a formula here. The only
  arithmetic is the page's own helper (`aov`, `deliveryRate`) and a day's
  CML ÷ net revenue, exactly as Home prints it.
- **A number's plan is its own page's plan** (`FigureValue.plan`): today only
  Pricing's (net revenue, CML and the shares). An ad number has none — a
  tile or a statement line prints "—" for it, never a plan borrowed from
  another page.
- **Mixed blocks are gated NUMBER BY NUMBER** (`figureSource(key).perms`), live
  (`figureValues`) and saved (`withholdFor`) alike: a closed page takes out
  its own numbers (`closed: "<Page>"`, no value) and the rest show. When every
  number in a block is closed by ONE page the block says so once. A chart whose
  first line is closed is withheld; a closed second line is dropped.
- **Only an ad number follows a block's platform or product filter**
  (`followsScope`). With a filter on, the editor greys the others with the
  reason and the server gives them NO value (`note: "filter"`) — a number is
  never printed unfiltered inside a filtered block. A statement has no filter.
- **A chart draws what its page has by day** (`daily` in the catalogue; the
  validator refuses the rest): one line beside the period before, or two
  lines — on two axes when their units differ (`TrendLines` `rightAxis`).
  Only ad numbers have the period before by day.
- **The table's `sold` dimension is Pricing's own product rows** (what sold:
  orders, net revenue, CML, CML %), gated by Pricing and never filtered. It is
  NOT joined to the Library products the ad tables rank — nothing maps the two.
- **Live refills, a version is frozen WHOLE.** The live report is recomputed
  on every open. `saveReportVersion` stores a `ReportSnapshot` — the name, the
  recipe (words, theme, highlight, currency choice) and every block's numbers,
  with the brand's rate at that moment — and nothing ever rewrites it. Versions
  are numbered per report, kept until a person deletes one.
- **A version is frozen for EVERYONE, then cut to the reader.** The freeze is
  computed with `see: "all"` whoever saves it; what a signed-in reader gets
  goes through `withholdFor(snapshot, see)`. Never freeze with the saver's own
  permissions — the next reader (and every public link) would inherit them.
- **A whole-page block is withheld in the app when its page is closed to the
  viewer** (`blockGates`: the table, pace, CML), live and saved alike: the
  block prints "<Page> is closed to you." in place of its numbers. Words
  (text, insight) are never withheld.
- **A public link shows the whole version** (user decision 7) — except CML
  when the link has "Hide CML" on (`forPublicLink`): the CML block, and EVERY
  number marked `cml` in the catalogue wherever it sits (CML, CML % and their
  planned twins — a tile, a statement line, a chart line, the `sold` table's
  CML columns). Net revenue and the cost shares stay. The Share dialog offers
  the switch, and names what a link shows, from `docShows` (whose NUMBERS a
  version holds) — never from block kinds, which hid the switch from a version
  whose CML sat in a tile. That is the ONE place a
  page's gate is deliberately not applied, and `reports.share` exists for it:
  its own permission, off in the Editor and Viewer presets.
- **A link is one version, never the live report.** `report_links.token` is 32
  random bytes (43 base64url characters), unique; `publicReportByToken` is the
  only reader and answers null for unknown, switched off and ended alike, so
  `/r/<token>` gives ONE "This link isn't available" answer and reveals
  nothing. It ends 30 days after it is made by default (7 · 90 · no end).
- **`/r/<token>` is outside the app**: no session, no brand in the URL, no
  shell, no link to any other page; `noindex, nofollow`; listed as public in
  `middleware.ts`. It reads the brand's name and logo and that version only.
- **Deleting stops links.** `report_versions` and `report_links` cascade from
  `reports`, and links cascade from their version. The confirm names every
  live link that will stop; `report.delete` / `report.version_delete` audit
  the count (`linksStopped`).
- **Excluded records are a choice saved IN the report** (`includeExcluded`,
  counted by default — user decision 8). It is not the per-user Excluded
  toggle and never reads `users.include_excluded`. Only the ad blocks follow
  it; Budget pace and CML count every record, as their pages do.
- **Currency is one choice per report**: as each page prints · all USD · all
  SAR, at the brand's ONE rate (`db/queries/fx`). Conversion happens at DRAW
  time (`inReportCurrency`), on stored page-native numbers plus the stored
  rate — so a version keeps the rate it was saved with, and the head prints it.
- **Dates roll unless they are fixed.** A period is a preset key or
  `custom:FROM..TO`; a fixed period no longer refills and the editor says so.
- **Three grants**: `open.reports` (everyone who has it sees every report of
  the brand) · `reports.edit` (create, change, save and delete versions,
  delete the report) · `reports.share` (public links). The server decides in
  each action; the client only hides.
- **Autosave carries its revision.** `saveReport` is refused on a stale
  revision (`conflict`) and the editor stops and offers Reload — reports do
  not merge. Autosaves are NOT audit events; create, rename, delete, version
  save/delete and link create/change/delete are.
- **A report is an entity**: comments and Activity from its first draft
  (`report` in the comment anchors and the entity routes of `lib/comments.ts`), on `/reports/<id>`.
  `?v=<versionId>` opens a frozen version on the same page, read-only.
- **PDF is the browser's print** of the same document (`[data-print-root]` +
  the print rules in `app/globals.css`) — no PDF library, no server render.
- **MCP: `list_reports` and `get_report`, read-only**, gated by `open.reports`
  and withheld per reader exactly as the page is. Values are page-native (not
  converted to the report's currency), and the tool says so. Every catalogue
  number carries `from` (its page), its unit, its plan and why it has no value.

## History and rationale

**2026-12-30 — built from mockup A, "the document".** Three mockups (a
document of blocks, a board of tiles, a guided recipe) were drawn first; the
user picked the document, then answered fifteen open decisions, which are the
invariants above. The ones that shaped the design most:

- *Withheld in the app, whole on a link (7).* The two halves look
  contradictory and are not: inside the app a reader is a member with
  permissions, and a report must not become a side door around a closed page;
  a link is a deliberate act of publishing by someone holding `reports.share`,
  and the dialog says what the version shows before the link is made.
- *Frozen whole, words included (9).* A version is what was sent. If words
  followed the live report, a link sent on Monday would say something else on
  Friday under Monday's numbers.
- *Excluded counted by default (8).* A report is usually the money view — what
  was actually spent — so the default is the opposite of the dashboards'.
- *One currency choice per report (12).* Per-block currencies were considered
  and refused: a reader cannot be asked to track the unit block by block.

**Judgment calls made while building**

- The page shortcut is `O R`, not the mockup's `G R`: `r` alone is the brand
  switcher and page chords start with their section's leader.
- "Fixed dates" is its own entry in the Dates select with From/To fields,
  rather than the shared range picker: a custom pick that happens to equal a
  preset would silently start rolling again.
- A member with `reports.edit` but not `reports.share` is handed the links
  WITHOUT their tokens, so a delete confirmation can still name what stops.
- The ranked block is a hand-rolled table (listed in `HAND_ROLLED_OK`): it is
  a printed figure inside a document, with no sorting or column control.
- In a read-only document (a version, the public page, the print) a text or
  insight block nobody wrote is not printed — a heading over nothing reads as
  a mistake. In the editor it stays, as the place to write.
- A SAR axis tick carries no suffix: the shared chart's axis is 44px and
  "3.2K SAR" was cut to "2K SAR" (found in the printed PDF).
- The version chip in the report head is its own span, not `Chip`: it sits on
  the Ink theme's dark head and must take that head's colour.
- No backfill of `open.reports` for members with hand-picked (custom)
  permissions: presets carry it, a custom member gets it on the Team page.

**2026-12-31 — the wall between modules came down.** The first build gave a
figures block ten ad numbers and nothing else, so the user's plainest ask —
ad spend, net revenue and CML % as three numbers in one figure — was
impossible: the last two lived only inside the CML block. Three mockups
(`redesign/reports-flex/`: one catalogue · a statement block · free numbers
with their own dates) were drawn; the user chose the catalogue, then the
statement, "as recommended", which also settled seven decisions: the drawn
list of numbers; "expected" net revenue offered twice (Pricing's real one —
delivered plus what open orders are expected to bring — and the plan's);
currency stays the report's one choice; a closed page withholds its numbers,
not the block; Hide CML follows CML wherever it sits; a number that cannot
follow a filter is greyed with the reason; the MCP names each number's page.
Two things differ from the drawing and were reported: COGS is offered as
**COGS %** (the figure Pricing · Results prints — the page states no COGS
total to read), and a block's numbers keep the catalogue's order instead of
a drag order. No schema change: the recipe is jsonb and every new field is
optional, so reports and versions saved before it read unchanged.
