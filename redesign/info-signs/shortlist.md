# Information signs: the shortlist (2026-12-27)

Which numbers get an explanation, and the words it would say. Nothing is built.

**Second round: explanation mode.** One switch in the account menu. Off: no explanation sign on any number. On: the numbers below can be explained. Because the mode is opt-in, the list has two tiers:

- **Tier 1 (section 1): 47 numbers.** The ones a colleague is most likely to misread.
- **Tier 2 (section 5): 62 more.** Simpler numbers a newcomer may still ask about. Most already have a hover sentence today; the mode makes it reachable on the phone.
- **109 in all when the mode is on**, 13 at most on one page. The count per page is at the top of section 5.
- **7 signs that exist today need new words** (section 2).

How to read it:

- The rule in each text was read from the code named in "Source". It was read, not run: nothing here was checked against a live page.
- The sign today is the house `InfoTip` (`components/ui/info-tip.tsx`): a small round "?" button, hover shows the sentence, click / Enter / Space opens a popover, Escape closes. It is used in 32 files, mostly on section headings and form fields, almost never on a number tile. Every approach in the mockups extends it; none adds a second component.
- "Today" column: **none** = no help at all · **hover** = a hover title only (a phone cannot reach it) · **page** = said once in the page header's ⓘ, away from the number.

## 1. Numbers that get a sign

### Home

| Number | Why it needs one | The explanation | Today | Source |
|---|---|---|---|---|
| Ad spend | Includes extra costs, and counts excluded records, so it is higher than the Ads pages' spend. | Everything the ad platforms charged in these dates, plus the extra costs entered in Budget. Counts every uploaded record, excluded ones too. Leaves out the reserve. | none | `lib/home.ts:106-127`, `db/queries/budget.ts:49-56` |
| Store revenue | Counts cancelled and returned orders and includes VAT, so it is well above Net revenue. | The total of every order placed in these dates, as the customer was charged: VAT, shipping and cash-on-delivery fees included, cancelled and returned orders included. | none | `db/queries/budget.ts:671-685` |
| ROAS from store revenue | It is not the two cards above divided: both sides stop at the last day the store and every platform share. Not the platforms' ROAS. | Store revenue divided by ad spend (extra costs included), the dollars turned into riyals at the brand's rate. Both sides stop at the last day that the store and every platform have in common. | none | `lib/budget.ts:242-249, 1864-1871` |
| CML | The letters mean nothing to a newcomer; days without ads are left out; it can be withheld. | CML is clean money left: what is left of net revenue after the cost of the products, the ads and the extra costs, as a share of net revenue. Only days with ad spend uploaded count. What the brand pays for shipping and payment fees are not in it. Hidden while a sold product has no cost. | none | `price-structure/actual/engine.ts:21-28, 675, 895`, `db/queries/home.ts:102-125` |
| Net revenue | Lower than Store revenue for three separate reasons; open orders are an estimate. | Store revenue before VAT, counting only the money expected to arrive: delivered orders in full, cancelled and returned ones at zero, open ones at the brand's delivery rate. Shipping and cash-on-delivery fees the customer paid are in it. | hover | `price-structure/actual/engine.ts:283-315, 397-430` |
| Ad cost per order | Reads like a platform's cost per purchase; it is not. | Ad spend, extra costs included, divided by every order the store took, over the days all platforms have uploaded. Every order counts, whatever brought it. | hover | `lib/home.ts:236-257` |
| Gross profit | Ads are not taken off; products without a cost are skipped. | Product sales before VAT, minus what those products cost. Ads are not taken off. Orders still on the way count in full; cancelled and returned orders, and products with no cost entered, are left out. | hover | `db/queries/store-insights.ts:803-841` |
| All your brands (totals) | A total rate is not the average of the brands' rates, and each brand has its own dollar rate. | Orders and money are added up. A rate is worked out again from the added-up amounts, never as an average of the brands' own rates: ROAS is every brand's store revenue over every brand's ad spend with extra costs, each at its own rate. A brand missing one side is left out of both. | sign (reword: "ad spend" includes extra costs) | `lib/home.ts:295-314`, `home-brands.tsx:107` |

### Ads overview

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| ROAS, Revenue, Conversions, CPA (one sign for the row of tiles) | Nothing on any Ads page says these are the platforms' own claims, in USD, not the store. | What the ad platforms report for their own ads, in dollars. Two platforms can claim the same order. The store's own ROAS is on Home and Budget. | none | `db/queries/performance.ts:413-480` |
| Funnel rates: CPM, CTR, VOC, CvR | Google is left out here, so this CTR and CPM differ from the ones elsewhere; the counts beside them include Google. | Each rate is total over total, never an average of rows. Google is left out of all four because it does not report landing-page views. VOC is landing-page views over clicks; CvR is purchases over landing-page views. | hover on the heading only | `lib/metrics.ts:28-124`, `performance.ts:58-68` |
| Status flow | "Now" means the last day of the dates picked, and status does not follow today. | Creatives by status, from the day before these dates to their last day. Google is left out. A creative is active on a platform when it spent within the brand's active window, counted back from that platform's latest spend day. | none | `db/queries/creative-status.ts:485-526` |
| Spend by angle | Angles overlap, so the bars add up to more than the spend. | A creative counts toward every angle it carries, so the angles add up to more than the total spend. | none | `docs/decisions/creatives.md`, Breakdown's header text |

### Library

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Status (Active / Pause / New / Terminated) | Judged against each platform's latest upload, not today; "New" means never spent. | Active: spent on a platform within the brand's active window, counted back from that platform's latest spend day. Pause: spent before that. New: never spent. Terminated: set by hand. The dates on the page do not change it. | sign in Ads settings only | `lib/creative-status.ts:128-183` |

### Ads list and creative page

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Rate (Good / Decent / Bad / N/A) | Changes with the dates picked; a 7-day range easily gives N/A. | ROAS in these dates, as the platforms report it. A creative is rated only after a fair test: the minimum spend, on at least 5 different days. Otherwise N/A. The lines for Good and Decent are in Ads settings, Rate rules. | hover | `lib/rating.ts`, `db/queries/fair-test.ts` |
| Blended total | Its hover says "every platform"; Google is not in it. | All creative platforms together, whichever columns are shown. Google is left out: it has no creatives. | hover (incomplete) | `db/queries/summary.ts:486-498` |
| Hook rate, Hold rate (creative page) | Hold's base is the people who watched 2 seconds, not everyone who saw the ad. | Hook: 2-second views over impressions, video only. Hold: half-way views over 2-second views. Google does not report them. | none | `lib/metrics.ts:81-124` |

### Campaigns and ad set pages

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| A campaign's totals | A creative in three ad sets counts once; the rows do not add up to the total. | A campaign's numbers are worked out over all its ad sets' records together, never by adding or averaging the ad sets' own rates. | none | `docs/decisions/campaigns.md` |
| Budget "Used" | The colour's meaning exists only for screen readers; this spend ignores exclusions; paused days are left out. | Spend over budget, on the days the ad set ran and had a budget recorded. The budget is the one in your last upload, carried forward. Under 80% is under-delivering; 95% or more is at its budget. Excluded records still count here. | none | `lib/campaign-budget-model.ts:7-24` |

### Canvas

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| "3/5" and solid / dashed lines | Two clocks: the dates decide whether a line exists, the status window decides whether it is live. | A line is drawn when the creative spent there in these dates. It is solid when it is still spending now, dashed when it has stopped. 3/5: three of the five are spending now. | legend text | `lib/canvas.ts:219-243` |
| Pairing Rate | Can differ from the creative's own Rate. | The Rate of this creative in this one place: its ROAS and fair test there, by that platform's rules. | legend text | `lib/canvas.ts:189, 403-448` |

### Funnel

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Rate tiles (ATC, AP, CvR) | Abbreviations with no key; Google is left out, so spend here is lower than on Overview. | ATC: add-to-carts over landing-page views. AP: payment details added over add-to-carts. CvR: purchases over landing-page views. Google is left out of this whole page. | visible note for Google only | `db/queries/funnel.ts:84-109`, `funnel-rate-tiles.tsx:23-29` |

### Breakdown

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| "Vs avg" | A plain average of the angles, where a tiny angle weighs as much as a big one: not the weighted average "Too little / Too much" uses. | Each cell against the plain average of the angles shown: a small angle counts as much as a large one. | hint (does not say so) | `angle-rollup-table.tsx:120, 143`, `lib/mix-balance.ts:21-39` |

### Compare

No new sign. The page header's ⓘ covers it.

### Budget · Daily

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Spend | Includes extra costs; the plan beside it leaves the reserve out; the board below is ad money only. | Ad money each platform has reported, plus extra costs through today. The plan beside it is the platforms' money and the extra costs, without the reserve. Exclusions do not apply in Budget. | page | `lib/budget-range.ts:328-349` |
| Expected so far | Not "plan ÷ days": it follows the plan's curve and each platform's own last upload. | What the plan gives each platform up to that platform's own last uploaded day, following the plan's daily curve, plus the extra costs planned through today. A day nobody has uploaded is not reported, never zero. | none | `lib/budget-range.ts:330-333`, `lib/budget.ts:1883-1912` |
| Projected | An estimate, and how it is made is nowhere. | Where the month lands if the ads keep their pace so far: ad spend, scaled by plan over expected, plus the extra costs already spent and still planned. | none | `lib/budget-range.ts:296-297, 351-356` |
| ROAS | Not the Revenue card over the Spend card. | Store revenue divided by ad spend and extra costs, the dollars turned into riyals at the brand's rate. Both sides stop at the earliest last day among the store and the platforms. | none | `lib/budget.ts:242-249, 1864-1871` |
| Needed / day | A number people act on. | What a platform has to spend each remaining day to land exactly on its plan: plan minus spent, over the days left after its last uploaded day. | hover | `lib/budget.ts:1947-1960` |
| ROAS, CPA, Purchases by platform (one sign) | Platform claims beside a store ROAS on the same page. | What each platform reports for its own ads, over the same days and records as its spend. They are not the store's numbers. A dash means the platform does not report that figure. | sign (keep, shorten) | `lib/budget.ts:1759-1770`, `pacing-board.tsx:148` |
| Reserve used | One platform under plan never cancels another over it; being ahead of pace does not draw on it. | Money held back from the plan. It is used when a platform spends above its whole month's plan, or when an extra cost is paid from it. Each platform is counted on its own. | hover | `lib/budget.ts:1335-1352` |

### Budget · Plan

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Total budget | Platforms, reserve and on-top extra costs; the shares under it are of a smaller total, and the tiles must not be added together. | The platforms' money, the reserve, and the extra costs paid on top. An extra cost paid from the plan is already inside a platform's money or the reserve, so the tiles are not meant to be added. | none | `budget-plan-editor.tsx:767-813, 1773` |
| Target ROAS | View mode counts extra costs, edit mode does not: one plan, two values. | Revenue target over (ad money and extra costs, at the brand's rate). The reserve is not expected to be spent. While editing, extra costs are not counted, so the number can differ. | two signs, neither mentions the other | `budget-plan-editor.tsx:477-481, 848-851` |

### Budget · Extra costs

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Spent so far | Goes by the cost's dates, not by proof of payment. | A cost counts as spent on its days. Until you enter what was really paid, it counts as planned. | sign, but on another tile (move it here) | `lib/budget-costs.ts:541-564` |

### Store · Orders and Insights

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Revenue | Same trap as on Home. | The total of every order, whatever its status, as the customer was charged: VAT and shipping included, cancelled and returned orders included. | hover (amount only) | `db/queries/store.ts:429-435` |
| Revenue kept | Still not Net revenue: VAT is in it, and orders on the way count in full. | Revenue without cancelled and returned orders. VAT and shipping are still in it, and orders on the way count in full. | hover | `db/queries/store-insights.ts:366` |
| Delivery rate | Recent dates read low; it is not the delivery rate typed in Brands that Pricing uses. | Delivered orders over delivered, cancelled, returned and on the way. Orders not shipped yet are left out. Orders on the way pull it down, so recent dates read low. | hover | `lib/store-insights.ts:373-380` |
| Gross profit | Shown even when some costs are missing; no ads. | Product sales before VAT, minus product cost, on orders not cancelled or returned. Only products with a cost count. Shipping, fees and ads are not in it. | hover | `db/queries/store-insights.ts:810-841` |
| Returning customers | A share of orders, not of people. | Of the orders whose customer is known, the share placed by someone who had ordered from this brand before. | none | `db/queries/store-insights.ts:275-278, 329-348` |

### Store · Attribution

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Claimed by platforms | Can be more than the store's orders: one order claimed twice. | The purchases every platform says it brought, added up. Two platforms can claim the same order. | none | `components/store/attribution/picture-section.tsx:59-79` |
| Unattributed (day table) | Three different things in one number. | Orders with no source, orders whose source nobody has mapped, and orders from sources that are not ads. | none | `lib/store-attribution.ts:445-447` |

UTM orders per 100 claimed, Estimated orders, Most it can be: already have good signs. Keep.

### Pricing · Lab

No new sign. Every figure has a hover and the table has a "Column definitions" sign. One word to fix: see table 2.

### Pricing · Plan

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Revenue target | Includes VAT and orders that will not be delivered: a different thing from Net revenue beside it. | What customers would pay for every placed order, VAT included, before undelivered orders drop out. | caption "incl. VAT" | `price-structure/engine/plan.ts:121-191` |
| Blended ROAS, with "Accountant" beside it | Two ROAS side by side. | Blended: everything customers pay, VAT included, over the whole ad spend. Accountant: net revenue (before VAT, delivered only) over the same spend, so it is always lower. | none | `price-structure/engine/blend.ts:46-106` |

### Pricing · Results

| Number | Why | The explanation | Today | Source |
|---|---|---|---|---|
| Real CML | The headline of the whole module. | What is left of net revenue after the cost of the products sold, the ads and the extra costs, as a share of net revenue. Only days with ad spend uploaded count. What the brand pays for shipping and payment fees are not in it. | page | `price-structure/actual/engine.ts`, `results-view.tsx:71` |
| Net revenue | Open orders are partly an estimate. | As on Home. | page | `engine.ts:397-430` |
| "plan" beside a figure | Which plan? | Each day is compared with the setup that was live on that day. | hover on the switch | `components/price-structure/results/against.tsx` |
| Marketing | Ads only, in riyals at the brand's rate; extra costs are separate. | Ad spend on every platform, turned into riyals at the brand's rate, as a share of net revenue. Extra costs have their own share. | none | `engine.ts:558` |
| "not final" / days without ads | Orders and Net revenue count these days, CML does not, so the tiles do not divide into each other. | A day only counts toward CML once ad spend is uploaded for it. Orders and net revenue still show it. | callout | `engine.ts:895`, `results.ts:148-156` |
| By product: CML | Product CMLs do not add up to the headline. | Net revenue minus product cost minus ads, for this product. Extra costs and the shipping fees customers paid are in their own rows, not in any product. | sign on the card | `product-results.tsx:54` |

### Team, Audit log, Upload

No sign. Nothing there is worked out.

## 2. Signs that exist today and need new words

| Where | Today's text | Problem | Proposed |
|---|---|---|---|
| Home, All your brands | "…ROAS is every brand's store revenue over every brand's ad spend…" | The spend includes extra costs. | Add "ad spend with extra costs". |
| Budget · Daily, "How a day is judged" and "About this list" | "more than 15% off" | The code flags at 15% or more. | "15% or more off". |
| Any table's Total row (`TotalLabel`) | "…for example total clicks ÷ total impressions…" | The example is not a column of most tables it sits on. | "Rates in this row are worked out again from the column totals, never averaged across the rows." |
| Ads list, Blended total (hover) | "Combined across every platform…" | Google is left out. | See the Ads list row above. |
| Ads settings, active window | "…of that platform's latest data day." | The code uses the latest spend day. | "latest spend day". |
| Breakdown, "Vs avg" hint | "Each cell is the delta vs the average angle this period." | Does not say it is a plain average. | See the Breakdown row above. |
| Store · Insights, Bought together | "Share = of the orders with the first product…" | The code divides by the less-ordered product's orders. Not confirmed that "first" is always that one on screen. | Check, then: "of the orders with the less-ordered product". |

## 3. Left out on purpose

- Plain counts and sums: Orders, Units, Impressions, Clicks, Purchases, Spend on Ads pages, every Team and Audit log figure.
- CTR, CPC, CPM, CPA on tables: standard, and the Total row's sign already says how they are blended.
- Average order: a hover is enough ("every order, cancelled ones included").
- New customers, Running ads, Cancelled or returned on Home and Insights: keep the hover, no sign. They are second-tier; a sign on all eight small tiles is the clutter the brief rules out.
- The Excluded switch: not a number. Its effect is named inside the signs it changes (Ad spend, Budget, Rate).
- Pricing · Lab: already fully covered by hovers and one sign.

## 4. Found while reading (not part of this work)

- Insights shows Gross profit when some products have no cost; the order panel and Pricing hold the figure back when any is missing. Three behaviours for one idea.
- "Needs attention" flags a platform at 15% off on Budget and spend at more than 10% off on Home.
- Home's chart leaves extra costs out of daily spend; the Ad spend card above it includes them.
- The same bucket is called "Other sources" in one place and "Not from ads" in another on Attribution.
- The approved Studio mockup of Results says open orders are "left out until they are delivered"; the code counts them at the brand's delivery rate.

## 5. Tier 2: shown only in explanation mode

### How many signs a page carries when the mode is on

| Page | Tier 1 | Tier 2 | On |
|---|---|---|---|
| Home | 8 | 5 | 13 |
| Budget · Daily | 7 | 4 | 11 |
| Store · Orders and Insights | 5 | 6 | 11 |
| Pricing · Results | 6 | 4 | 10 |
| Ads overview | 4 | 4 | 8 |
| Ads list and creative page | 3 | 4 | 7 |
| Budget · Plan | 2 | 4 | 6 |
| Store · Attribution | 2 | 4 | 6 (plus 3 it has today) |
| Pricing · Lab | 0 | 6 | 6 |
| Pricing · Plan | 2 | 4 | 6 |
| Campaigns and ad set pages | 2 | 3 | 5 |
| Canvas | 2 | 2 | 4 |
| Funnel | 1 | 3 | 4 |
| Budget · Extra costs | 1 | 3 | 4 |
| Library | 1 | 2 | 3 |
| Breakdown | 1 | 2 | 3 |
| Compare | 0 | 2 | 2 |
| Team, Audit log, Upload | 0 | 0 | 0 |
| **All** | **47** | **62** | **109** |

A table column counts once (one sign on its title), however many rows it has.

### The tier 2 numbers and their words

| Page | Number | The explanation |
|---|---|---|
| Home | Orders | Every order placed in these dates, whatever happened to it afterwards. |
| Home | Average order | Store revenue divided by orders. Cancelled and returned orders are in both. |
| Home | Delivery rate | Delivered orders over delivered, cancelled, returned and on the way. Orders on the way pull it down, so recent dates read low. |
| Home | New customers | Of the orders whose customer is known, the share that were that customer's first order with this brand. A share of orders, not of people. |
| Home | Running ads | Creatives with spend inside the brand's active window, counted back from each platform's latest spend day. The dates on the page do not change it. |
| Ads overview | Spend | Everything the ad platforms charged in these dates. Excluded records are left out unless "Excluded shown" is on, so it can be lower than Budget's spend. |
| Ads overview | CPA | Spend divided by the purchases the platforms report. |
| Ads overview | "vs previous N days" | Against the same number of days just before these dates. |
| Ads overview | Top creatives | Only creatives that spent $300 or more in these dates are ranked. |
| Library | Spend, last 7 days | The 7 days before today, Saudi time. Follows the platform filter and the Excluded switch, not a date range. |
| Library | Lifetime spend | Every record the creative has, on the chosen platforms. |
| Ads list, creative page | Priority (stars) | Set by hand by the team. Rate is the computed one. |
| Ads list, creative page | CvR | Purchases over landing-page views. Google is left out of both sides. |
| Ads list, creative page | VOC | Landing-page views over clicks: how many clicks reached the page. Google is left out. |
| Ads list, creative page | Viewer curve (creative page) | 100% is the people who watched 2 seconds, not everyone who saw the ad. |
| Campaigns, ad set | Active / Inactive | An ad set is active when it spent within the brand's active window of its platform's latest spend day. A campaign is active when any of its ad sets is. |
| Campaigns, ad set | Daily budget, all ad sets | The current budgets of the ad sets that are live now, added up. |
| Campaigns, ad set | "N% of the flight" | The time gone between the first spend day and the end date. |
| Canvas | Box size | Spend in these dates, compared only with boxes of the same kind. Twice the size is not twice the spend. |
| Canvas | Pattern chips | Losing everywhere: rated Bad in two or more ad sets and Good or Decent in none. Leans on one: one creative took 70% or more of the ad set's spend. Winner: rated Good and still spending in one ad set, not running in any other yet. |
| Funnel | "X% overall" | Purchases over impressions, start to end. |
| Funnel | CvR (AP) | Purchases over payment details added. CvR (LP) is purchases over landing-page views. |
| Funnel | Green cell in the platform table | The best among the platforms shown, for that rate. |
| Breakdown | Too little / Too much | Too little: ROAS above the weighted average and a share of spend below an equal share. Too much: the reverse. |
| Breakdown | Share of spend | Of the spend of the angles shown. A creative with two angles counts in both. |
| Compare | B vs A | The change from A to B, in percent. Each side is worked out over its own dates. |
| Compare | The tick | The better side: higher for rates, lower for costs. Volumes are not judged. |
| Budget · Daily | Day N of M | The days the most up-to-date platform has uploaded, not today's date. |
| Budget · Daily | Gap | Spend minus expected so far. Blue is ahead of the plan, amber is behind. On track only when it rounds to nothing. |
| Budget · Daily | Revenue | Every store order's total through the store's last day, for the whole brand. The plan is the month's revenue target. |
| Budget · Daily | Gap by platform | A platform's ad spend minus what its plan expected up to its own last uploaded day. Ad money only. |
| Budget · Plan | Revenue target | The target you typed, plus the revenue that on-top extra costs are meant to add. |
| Budget · Plan | Planned for platforms | The platforms' money as stored, before extra costs paid from the plan take their part. |
| Budget · Plan | Share % | A platform's share is of the platforms and the reserve together. A stage's share is of its platform. |
| Budget · Plan | Reserve left | The reserve, minus what extra costs took, minus what platforms spent above their whole plan. Real spend, not the projection. |
| Budget · Extra costs | Planned | Every live cost day, in dollars. A cost in riyals is divided by the brand's rate. Cancelled costs count for nothing. |
| Budget · Extra costs | Still to come | The cost days after today. |
| Budget · Extra costs | Paid vs planned | What was really paid minus what was planned. A dash while nothing has been entered. |
| Store · Orders, Insights | Orders "N a day" | Orders divided by the days in these dates. |
| Store · Orders, Insights | Average order | Revenue over orders. Cancelled and returned orders are in both. |
| Store · Orders, Insights | Cancelled or returned | Of all orders. A different base from Delivery rate, so the two do not add up to 100%. |
| Store · Orders, Insights | SAR lost (COD vs prepaid) | The order totals of cancelled and returned orders, VAT and shipping included. Not cash lost. |
| Store · Orders, Insights | Discounts and offers | Three separate amounts, before VAT: coupon codes, Salla special offers, and sale prices (regular price minus sold price). Every order counts, lost ones too. |
| Store · Orders, Insights | Bought together: Share | Of the orders with the less-ordered product, how many also hold the other. (Check first: see section 2.) |
| Store · Attribution | With an ad UTM / Without a UTM | Orders whose link named an ad platform, and orders that arrived with no source at all. Each as a share of all orders. |
| Store · Attribution | Difference | Claimed by the platform minus its UTM orders, over the whole range. |
| Store · Attribution | Δ incl. app / Δ excl. app | Claimed minus store orders, with and without app orders. The app keeps few UTMs, so "excl. app" is the fairer gap. |
| Store · Attribution | vs its past / vs the others | Points above or below the same platform over the days just before, and the other platforms together. |
| Pricing · Lab | Customer pays | What the customer pays for the order, VAT included, after every discount. |
| Pricing · Lab | Net revenue | Customer pays, minus VAT. |
| Pricing · Lab | Marketing | Ad spend per placed order, divided by the delivery rate: delivered orders carry the ads of the undelivered ones. |
| Pricing · Lab | CML | Clean money left: net revenue minus product cost minus marketing, per delivered order. |
| Pricing · Lab | Platform ROAS / Accountant ROAS | Platform: customer pays, VAT included, over ad spend per placed order. Accountant: net revenue over marketing, delivered orders only, so always lower. |
| Pricing · Lab | ROAS for A / B | The platform ROAS that just reaches each CML target. A is the minimum, B is the goal. |
| Pricing · Plan | Spend target | The ad money the plan needs, in dollars: each offer's ad spend per placed order, times its orders. |
| Pricing · Plan | Orders / Delivered | Orders are placed orders. Delivered is orders times the brand's delivery rate. |
| Pricing · Plan | CML | After Budget's extra costs on the plan's dates. Delivered orders, before VAT. |
| Pricing · Plan | ROAS needed, A / B | The platform ROAS the whole account needs for each target, after extra costs, so it can be higher than the Lab's. |
| Pricing · Results | COGS | What the products in these orders cost, as a share of net revenue. Each unit at the cost in force on its order day. |
| Pricing · Results | Extra costs | Budget's extra costs on the days that have come, in riyals at the brand's rate, as a share of net revenue. |
| Pricing · Results | CML in riyals | Net revenue minus cost of goods, ads and extra costs. The same thing as the percentage, as money. |
| Pricing · Results | Orders | Every order placed in these dates, cancelled and returned ones included. |

## 6. Not decided: questions the mode raises

1. **Where the choice is kept.** With your account, so it follows you to every device (as your saved date range does), or on this device only (as the theme is today).
2. **How a new member starts.** On, so they meet the explanations first and turn them off when ready; or off, like everyone else.
3. **A keyboard shortcut.** None, or one (for example `Shift` + `?`; plain `?` already opens the shortcuts list).
4. **The signs that exist today on headings and form fields** (about 60 signs in 32 files, such as "What the reserve is" in the plan editor or "Where the budget lives" on a campaign form). Either they stay as they are and the mode governs only number explanations, or "off" hides them too.
5. **The words that exist today as hover text** (about 40 numbers). Either they stay on mouse hover when the mode is off, or off removes those too.
6. **All brands or one.** The mode is one choice for the person across every brand, or one per brand.
