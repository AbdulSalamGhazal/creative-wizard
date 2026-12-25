/* The mockup set. One entry per screen, the same in all three approaches.
   `covers` is the one-line reason the screen is in the set; `must` is the
   coverage note: every function the page has today, each of which is present
   and reachable in every approach's version of the screen. */
window.CW_SCREENS = [
  { id: "00-system", title: "Design system", group: "Definition", covers: "Logo, colour (light and dark), type, spacing, radius, elevation, components sheet, chart style.", must: [
    "Logo: mark, wordmark, on light and on dark, smallest size, the tab icon",
    "Colour tokens for light and dark: surfaces, lines, ink, accent, good/bad, ahead/behind, warning, the five platforms, chart series",
    "Type scale with the Latin and the Arabic face, figures in tables",
    "Spacing scale, radius, elevation, page grid and gutter",
    "Components: buttons (primary, secondary, quiet, danger, icon, disabled with its reason), input, unit input, select, search select, checkbox, switch, radio / segmented control, tabs, date range, filter button and tags, saved views, column picker, chip, status dot, platform mark, Rate badge, stars, KPI tile, table (pinned column, Total row, sort), pager, callout, dialog, typed-name confirm, sheet, popover, tooltip, toast, empty state, skeleton, avatar, comment",
    "Chart style: line, area, bars, stacked bar, pace bar, sparkline, bubble, funnel, heat grid, walk chart; legend, tooltip, axis",
  ] },

  { id: "logos", title: "Logo options (Studio)", group: "Definition", only: "c", covers: "Eighteen candidate logos for Studio (six where data bars form the W, six in colour, six in one colour), each joining creativity and analytics.", must: [
    "Each option: the mark large, at 32 / 20 / 16 px, with the wordmark, in one colour, on dark, and in the page header",
    "What each one says, in a line",
  ] },

  { id: "01-home", title: "Home", group: "Home", phone: true, covers: "Brand dashboard: the page a brand opens on, one summary of every module.", must: [
    "Brand switcher, ⌘K search, notification bell, account menu, the whole menu",
    "Date choice: this month so far by default, yesterday as a smaller number beside each figure",
    "Ad spend, total and for each platform; opens Ads overview",
    "Store revenue (SAR) and the ROAS from it; opens Store",
    "On plan or not: spend and revenue against Budget, ahead / behind, projection; opens Budget · Daily",
    "CML % and CML in SAR beside the plan; opens Pricing · Results (hidden without Pricing access)",
    "One chart: ad spend and store revenue day by day",
    "Needs attention: at most five lines, each opens the page that fixes it; one line when there is nothing",
    "All your brands: one row per brand with spend, store revenue, on plan, CML %",
    "Footer: ad data through / store data through",
  ] },

  { id: "02-overview", title: "Ads overview", group: "Advertisements", covers: "Dense dashboard: filters, five numbers, charts, What changed, top creatives.", must: [
    "Date range (12 quick ranges, custom, step back / forward) and platform choice always visible; Filters button for product, type, angle; active filter tags with Clear; Excluded switch",
    "Five numbers: spend, conversions, revenue, CPA, ROAS, each with change vs previous period and a split by platform; click one to draw it on the chart",
    "Over-time chart: one line per platform, combine into one line, hide / show a line, smooth, full screen, tooltip",
    "Where the spend goes: by product, by type (overall and per platform), top 8 angles",
    "Funnel rates card: CPM, CTR, VOC, CvR with change and trend line",
    "What changed: list by platform / campaign / ad set / creative, labels (big drop, watch, gone, new, stable, low spend) with counts, the cause, share of spend, sort by spend moved, 10 worst + Show all, open any item",
    "Status flow per platform (new, active, paused, terminated, never ran)",
    "Spend by rating (Good, Decent, Bad, not rated) with the judging window choice",
    "Top 10 creatives ranked by a chosen number, columns choice, open a creative",
  ] },

  { id: "03-library", title: "Library", group: "Advertisements", covers: "List with filters: the catalogue of creatives, shown with the Filters panel open.", must: [
    "Search by name, angle or note; Filters panel OPEN (product, type, status, angle, priority, stage, platform; multi-select with search inside); active tags and Clear",
    "Saved views: open, save current, make default, delete with undo",
    "Counts by status (new, active, paused, terminated), click to filter",
    "Coverage strip: creatives per angle, stage and type; opens Breakdown",
    "List: name, product, type, status, priority, stage, launch date, spend last 7 days, lifetime spend, angles; sort; column picker; CSV",
    "Switch to cards with thumbnail (new = dashed frame, terminated = faded)",
    "Add one creative, add many (bulk import), links to Products and Angles",
    "Open a creative",
  ] },

  { id: "04-ads", title: "Ads", group: "Advertisements", phone: true, covers: "The wide table: every creative across platforms, shown with the column picker open.", must: [
    "Date range, platform choice, Filters (product, type, angle, priority, stage, status, Rate), judge status / Rate on total or one platform, number rules (ROAS at least 2 and spend at least $300), search, saved views, Excluded switch",
    "One row per creative with overall status and the count of creatives listed",
    "A block of columns per platform (Instagram, Facebook, TikTok, Snapchat) and a Total block: status, Rate, spend, impressions, clicks, conversions, CTR, CPM, CPC, CPA, ROAS, hook, hold, complete, LPV, VOC, CvR",
    "Choose which platform blocks show, hide the Total block, move blocks left / right",
    "Creative columns: product, type, priority, stage, launch date, created by",
    "Column picker OPEN: show / hide, reorder, reset",
    "Pinned name column, sticky header, Total row at the bottom, sort by any column",
    "One creative row opened in place to show its days (Break down by day)",
    "CSV download, Upload button, open a creative",
  ] },

  { id: "05-creative", title: "Creative page", group: "Advertisements", phone: true, covers: "Entity detail with the side rail, shown with Comments open.", must: [
    "Back to Library, previous / next creative",
    "Details, each field saves on its own: name, product, type, launch date, priority, stage, angles (type a new one), thumbnail, source link, notes",
    "Overall status and status per platform; terminate on one or more platforms and bring back",
    "Results: date range, Excluded switch; spend, conversions, revenue, CPA, ROAS with change; Rate overall and per platform",
    "Daily chart, one line per platform, 9 numbers, combine",
    "Results per platform side by side",
    "Video: hook, hold, complete rates and the viewer curve (2s, 25%, 50%, 75%, 100%)",
    "Fatigue: ROAS in days 1–7, 8–30, 31–90 and the verdict, overall and per platform",
    "Where it runs: by ad set (with campaign) or by platform, Total row, CSV, open ad set or campaign",
    "Records in these dates: raw rows, columns choice, sort, CSV, exclude one with a reason, bring back, who / which rule excluded it",
    "Rail: Comments OPEN (write, reply, mention, react, edit, delete), Activity, open in Compare, open in Canvas, copy link",
    "Danger zone: delete with a tick and the typed name",
  ] },

  { id: "06-campaigns", title: "Campaigns", group: "Advertisements", covers: "Tree table: campaigns with their ad sets, shown with the Add campaign dialog open.", must: [
    "Date range, platform, Filters (objective, status), 'needs a budget setup' only, search (campaign, ad set or creative), saved views",
    "Ad sets on / off; with ad sets off a flat list of ad sets is available",
    "Row per campaign with its total, ad sets under it: objective, status, platform, ad sets, creatives, spend, impressions, clicks, conversions, revenue, CPA, ROAS, average order, CTR, CPM, CvR, last day; budget and budget used (coloured under 80% / at 95%+)",
    "Total row, sort, column picker, CSV, open a campaign or an ad set",
    "Notice: campaigns with no budget setup (uploads refused) and 'set the budget setup of many in one step'",
    "Add campaign dialog OPEN: name, network, where the budget lives (campaign / ad set), daily or lifetime, end date for lifetime, its ad sets (name, objective, Instagram / Facebook / both on Meta), the exact name an upload must match",
  ] },

  { id: "07-canvas", title: "Canvas", group: "Advertisements", covers: "The map: which creatives run in which ad sets.", must: [
    "Filters: date range, platform, creative status, product, stage; show terminated",
    "Campaigns / ad sets switch; four layouts: network, by ad set, by creative, by angle",
    "Ad set box (platform, name, objective, active, '3 of 5' spending, spend) and creative box (picture, type, name, status, stars, spend), clearly different; 'idle' and 'Launched' tags",
    "Lines: thicker = more spend, solid = spending now, dashed = stopped; colour lines by platform or by Rate",
    "Choose the numbers on a box (spend, ROAS, CPA, conversions, status); move boxes; Reset arrangement",
    "One box selected: side panel with spend, ROAS, conversions, CPA and every connection; open its page; share link",
    "Search on the map, zoom, fit, minimap, legend",
    "Seven patterns: ad sets with no live creatives, active creatives with no spend, losing everywhere, leaning on one creative, winners in one ad set only, launched in these dates, most shared",
    "The limit note when the map is cut (400 boxes / 800 lines)",
  ] },

  { id: "08-funnel", title: "Funnel", group: "Advertisements", covers: "Where people drop between the ad and the purchase.", must: [
    "Date range, platform, product (Filters: type, angle); Google left out, and said so",
    "Seven rates with change and trend line; CPM, CTR and CvR stand out, the other four are smaller",
    "The drop step by step: impressions → clicks → landing page views → add to cart → add payment → conversions, honest bar lengths, % lost between steps, the biggest drop marked, compare with previous period",
    "Rates over time on one chart: hide / show / smooth lines, previous period as dashed lines",
    "Platform comparison table: spend, conversions, CPA, ROAS and the seven rates, best per rate marked, a small comparing bar, open a platform in place to its campaigns or ad sets, sort, CSV",
    "By campaign or ad set table with 'group by platform' switch, Total row, change in spend, open the item",
  ] },

  { id: "09-breakdown", title: "Analyzers · Breakdown", group: "Advertisements", covers: "Which angles and types work: bubble chart and a table read four ways.", must: [
    "Analyzers tabs: Compare · Breakdown · Fatigue",
    "Date range, platform, product; switch between angles, types and products",
    "Bubble chart: spend against ROAS / CPA / CvR, bubble size = creatives, the line at ROAS 1",
    "Angle ranking by one of 9 numbers with a platform switch; too much of / too little of marked",
    "Share of spend against ROAS per platform",
    "Angles table: creatives, spend, conversions, CTR, CvR, CPA, ROAS, hook; read as values / rank / vs average / vs previous period; column picker; click an angle to open the Library filtered",
    "Types: video, image, slides with spend, share, ROAS, CTR, creatives; per-platform chart and table with CSV",
  ] },

  { id: "10-compare", title: "Analyzers · Compare", group: "Advertisements", covers: "Two or three sides put next to each other.", must: [
    "2 sides, add a third; each side any mix of platform, campaign, ad set, creative, landing page (product, angle, type folded away); each choice narrows the next",
    "One shared date range, or each side its own (lines then align by day 1, day 2…)",
    "Up to 6 charts, one per number, one line per side; choose from 11 numbers",
    "Totals table: spend, impressions, CTR, CvR, CPA, ROAS, hook; what each side contains; the difference between sides and the better one marked; column picker; open the campaign or ad set behind a side",
    "Share the comparison as a link",
  ] },

  { id: "11-upload", title: "Upload ads", group: "Advertisements", covers: "Upload flow: check, problems, confirm, history, undo, clean-up.", must: [
    "Drop or choose one CSV / Excel file (4 MB), choose the platform, 'update rows that already exist' option",
    "Result of the check, state 1 (problems): each problem once with its code and the rows it covers, open the rows, download the problems, download the missing creative names ready to import, a direct fix link (register the creative, create the campaign, add the ad set, set the budget, add the landing page); nothing is saved",
    "State 2 (clean): rows, creatives, ad sets, spend, conversions, revenue, dates, landing pages used, budgets that changed, warnings (first sheet only, rounded counts, SAR converted); Confirm or Cancel; waits 10 minutes",
    "History: last 50 uploads with file, date, platform, who, rows, status",
    "Undo within 24 hours: hours left, warning when a later upload changed the same rows, a tick to confirm; the undone line stays",
    "Clean up records: by platform, date, product, creative, campaign, ad set; preview, type DELETE",
  ] },

  { id: "12-ads-settings", title: "Ads settings", group: "Advertisements", covers: "Settings with tabs: the rules that decide how ads are judged.", must: [
    "Tabs: Rate rules · Active window · Exclusion rules · Column names",
    "Rate rules: minimum spend, ROAS for Good and for Decent, the fair-test window; a platform can have its own rules",
    "Active window: 24, 48, 72 hours or a custom number",
    "Exclusion rules: add (objective, whole campaign, ad set, creative), how many records and how much spend it hides before confirming, note, pause, restart, edit, delete",
    "Column names: per platform, which file column means spend, clicks and so on; ready or still missing a column",
    "A control a person may not use is disabled and says which permission to ask for",
  ] },

  { id: "13-budget-daily", title: "Budget · Daily", group: "Budget", phone: true, covers: "Plan grid, read side: are we on the plan, day by day.", must: [
    "Month picker (‹ ›, year list, This month), platform choice, USD / SAR switch",
    "Where the month stands: 'Day 24 of 31 · ad data through… · store through…'",
    "Three cards: spend, revenue (SAR), ROAS, each with expected so far, the gap in money and %, the projection, and a pace bar (plan, spent, expected tick, projected end); ahead blue-family, behind amber-family, never good / bad colours",
    "Needs attention list: reserve draw, platforms 15%+ off pace with needed per day and run rate, unplanned spend, late uploads; each links where to act",
    "Calendar, Sunday first: each day's gap in %, 'not reported', days to come show their plan; 'N days reported · X over · Y under'; switch to bars or to a table (sort, columns, CSV)",
    "Day panel for the chosen day: planned, spent, gap; each platform and its stages with bars; purchases, ROAS, CPA as reported; 'N of M platforms have reported'",
    "Pace board: a row per platform (pace bar, daily line, gap, $X of $Y, needed per day, ROAS, CPA, purchases), stages under it, reserve row, 'N ahead · N on track · N behind', only off pace, sort, switch to a table",
    "Move money and Edit plan buttons; comments on the month",
  ] },

  { id: "14-budget-plan", title: "Budget · Plan", group: "Budget", covers: "Editor and plan grid, write side: the month's money decided.", must: [
    "Month picker; Edit / Save / Cancel; unsaved-changes guard; what keeps the plan from saving ('8.0% unassigned')",
    "The two big numbers: total budget (USD), revenue target (SAR), the target ROAS they give, planned for platforms, reserve",
    "Split by platform: on / off, % or amount, 'N% of 100%', one-click fixes (share evenly, send to reserve, scale to 100%), the month as one bar, last month's share and results beside each platform",
    "Split by funnel stage inside each platform (Awareness, Activation, Retargeting, Other)",
    "Reserve: % or amount, used and left",
    "Extra costs listed beside the plan",
    "How the money spreads: strip of days / calendar, select days (click, drag), quick picks (Weekends, Fridays, Paydays, Last 7 days), set amount / multiple / share, ramp, turn off, reset, Special days list; past days frozen",
    "Move money sheet: from reserve or a platform to a platform, preview before / after, note",
    "Copy another month, download the sheet, upload a sheet, delete the plan",
    "History of plan changes: when, who, note, total, the first plan marked, open and restore",
  ] },

  { id: "15-store-orders", title: "Store · Orders", group: "Store", phone: true, covers: "Paged list with status tabs, shown with one order open.", must: [
    "Salla connection line: last order, how many today, a warning when late",
    "Date range; status tabs with counts (All, Awaiting payment, In progress, On the way, Delivered, Cancelled, Refunded, No status)",
    "Search (order number, customer, phone, email, coupon, tracking); filters (payment method, COD / prepaid, UTM source, channel, product, coupon, offer, country)",
    "Totals line that follows the filters: orders, revenue, average order, delivery rate",
    "Table: order number, date and time, total (SAR), products, status, payment, city, coupon; sort; column picker; pages; CSV",
    "Order panel OPEN: products, quantities, sale price with regular price struck through, shipping, fees, discounts, total paid, product cost, gross profit; customer, city, payment, coupon, shipping company and tracking, UTM source and channel; the same customer's other orders",
    "Upload button (opens the upload with its history, undo, delete and field settings)",
  ] },

  { id: "16-store-insights", title: "Store · Insights", group: "Store", covers: "What the orders say: numbers, comparisons and seven sections.", must: [
    "Date range, platform and channel filters, compare with the period before (off at first), by day / week / month",
    "Numbers: orders, revenue, revenue kept, average order, gross profit and margin, delivery rate, cancelled or refunded rate, returning customers",
    "Orders and revenue over time",
    "COD against prepaid: share, average order, lost rate, SAR lost, over time",
    "Sections: products and margin (opens to colours), how customers pay, where orders end up, new and returning, cities, discounts and offers, shipping companies",
    "When customers order: weekday × hour grid",
    "Bought together: top pairs",
    "Break down by any field with CSV",
  ] },

  { id: "17-pricing-lab", title: "Pricing · Lab", group: "Pricing", covers: "Calculator editor: try prices and offers, see what is left.", must: [
    "Setup menu: the live setup or a scenario, switch, new, duplicate, rename, delete, compare scenarios",
    "Trial strip (changes to the live setup stay private): Apply to live, Save as scenario, Undo all",
    "Targets A and B at the top (CML % or another number), on / off",
    "Products picked from Store → Products; list price, cost from Store (or a test cost), order, remove",
    "Trying prices: several prices for one product side by side with what is left, the most per order, ROAS needed for A and B; 'Use this price'",
    "Offers: add (percent off, amount off, buy X get Y, bundle price, templates), units per order, coupon, own delivery rate, rename, duplicate, reorder, delete; ad cost as cost per order, ROAS or 'Reach the target'",
    "All offers table: price, discount, COGS, marketing, CML %, CML, cost per order, ROAS, ROAS needed for A and B, status (reaches B / reaches A / misses); group by product or rank; % or SAR; column picker; CSV",
    "Where each riyal goes: a bar per offer (COGS, ads, CML); compare offers on a chart with lines for A and B",
    "'How it's calculated' and 'What would it take' on an offer; comments and activity on the setup",
  ] },

  { id: "18-pricing-plan", title: "Pricing · Plan", group: "Pricing", covers: "Planner: what will sell, and the two targets, shown with Commit to Budget open.", must: [
    "Setup menu and trial strip as in the Lab",
    "Start from orders per day or from revenue; the CML needed; real dates (12 Dec – 12 Jan); per day / week / month",
    "The two numbers first and biggest: revenue target and spend target, CML % beside them",
    "Orders, delivered orders, units, CML in SAR, blended ROAS beside the ROAS needed for A and B",
    "What will sell: a share (or a number of orders) per product, then per offer; 'doesn't add up to 100%' with one-button fix and split evenly; warning when a product has a share and its offers have none; 'Other products' line",
    "Each product and offer: orders, revenue, ad budget, share of the ad budget, ROAS, COGS %, marketing %, CML; where each riyal goes; units per product",
    "Commit to Budget dialog OPEN: each month, its revenue target and spend now and what they become, split by days, confirm or cancel; 'Budget no longer matches' note",
  ] },

  { id: "19-pricing-results", title: "Pricing · Results", group: "Pricing", covers: "The shop's real profit beside the plan.", must: [
    "Date range; which setup was live",
    "CML % and net revenue first and biggest, each with the plan beside it and the change from the period before",
    "COGS share, marketing share, extra costs, CML in SAR, orders, each beside the plan; better = ahead colour, worse = behind colour",
    "Over time: CML % per day with the plan dashed, all products or one; switch to shares (COGS, ads, extra costs, CML); days without uploaded ads look different",
    "Break down by day / week / month table",
    "By product: orders, net revenue, COGS %, ads %, CML %, CML with the plan in the same table; a bar per product with a mark for the plan; open a product to see how it sold; which product needs adjusting most",
    "Why the result differs from the plan: the walk chart with one plain sentence naming the biggest reason",
    "From the store total to CML and open orders: closed at the bottom, open with a click",
    "Held-back state: CML hidden while a sold product has no cost, with a link to add it",
  ] },

  { id: "20-team", title: "Admin · Team", group: "Admin", covers: "Team and permissions: the list, shown with one member open.", must: [
    "List: photo, name, email, role, brands, last sign-in; search; active / deactivated filter; Invite",
    "Member editor OPEN: role (Admin, Editor, Viewer, each with what it can do) or permissions ticked one by one, grouped like the menu (Advertisements, Budget, Store, Pricing, Admin), with 'can open' per page",
    "Brand access: every brand or chosen brands",
    "A permission the manager does not hold is disabled and says why",
    "Security: set a new password, sign out everywhere, deactivate, remove for good; 'What they did' opens their audit lines",
    "Invite: name, email, role, brands; the first password shown once to copy",
  ] },

  { id: "21-audit", title: "Admin · Audit log", group: "Admin", covers: "Read-only log: who changed what, and when.", must: [
    "Filters: category, person, dates; search by name",
    "Lines grouped by day, exact time beside each: who, what, on which item, a short line about the change; the item opens with a click",
    "Repeated lines folded into one that opens ('24 uploads')",
    "Sign-ins hidden until that category is chosen; failed sign-ins always show",
    "Pager / load more",
  ] },

  { id: "22-states", title: "Sign-in and states", group: "System", covers: "Everything that is not a page: sign-in, overlays and the designed states.", must: [
    "Sign-in: email, password, error message",
    "⌘K command palette: pages, creatives, campaigns, ad sets, saved views",
    "Keyboard shortcuts list (G then A, ?)",
    "Notification bell open: mentions, replies, alerts, mark read, pop-up choice, link to all notifications",
    "Account menu: photo, password, theme, copy screenshot, shortcuts, Connect your AI, sign out, sign out everywhere",
    "Brand switcher open",
    "Date range picker open: 12 quick ranges, two-click calendar, step back / forward",
    "Delete dialog: record summary, a tick, the typed name",
    "Toasts: saved, failed with retry, undo (8 seconds), stale tab with Reload",
    "Empty table (show all dates / clear filters), first-use empty state, no ad data yet",
    "Error ('temporarily unavailable'), page not found, access refused (which permission to ask for), brand refused",
    "Loading skeleton for a dashboard and for a table",
  ] },
];

window.CW_APPROACHES = [
  { key: "a", name: "Ledger", line: "Light and editorial. Two-row top menu, no sidebar. Serif headings, hairline tables, thin directly-labelled charts.", theme: "light" },
  { key: "b", name: "Console", line: "Dark, compact, keyboard-first. Icon rail and page list, status bar. Mono figures, grid tables with in-cell bars, stepped charts.", theme: "dark" },
  { key: "c", name: "Studio", line: "Soft and card-based, one colour per module. Floating dock menu. Large rounded type, row-card tables, filled-area charts.", theme: "light" },
  { key: "d", label: "C2", name: "Studio, left menu", dir: "c", q: "nav=side", line: "Studio with the menu on the left instead of the dock: a floating panel, modules open to their pages. Everything else is the same.", theme: "light" },
];
