/**
 * Explanation mode's words (2026-12-28): how each important number is worked
 * out, in one place. A number on a page is wrapped in `<Explain k="…">`
 * (components/explain/explain.tsx) and names its entry here by key; the panel
 * reads the title and the text from this file, so a rule that changes is
 * reworded ONCE, and `catalog.test.ts` fails on a key no page uses or a page
 * key that is not here.
 *
 * Every text states the rule the CODE follows (the file is named beside each
 * group). When that code changes, the text changes in the same commit.
 *
 * Two tiers, one list: the numbers a colleague is most likely to misread, then
 * the simpler ones a newcomer may still ask about. Plain counts are left out.
 */
export interface Explanation {
  /** The number's name, as the page calls it. */
  title: string;
  /** How it is worked out: what counts, what is left out. */
  text: string;
}

export const EXPLANATIONS = {
  // ── Home (lib/home.ts, db/queries/home.ts, db/queries/budget.ts) ─────────
  "home.adSpend": {
    title: "Ad spend",
    text: "Everything the ad platforms charged in these dates, plus the extra costs entered in Budget. Counts every uploaded record, excluded ones too. Leaves out the reserve.",
  },
  "home.storeRevenue": {
    title: "Store revenue",
    text: "The total of every order placed in these dates, as the customer was charged: VAT, shipping and cash-on-delivery fees included, cancelled and returned orders included.",
  },
  "home.roas": {
    title: "ROAS from store revenue",
    text: "Store revenue divided by ad spend (extra costs included), the dollars turned into riyals at the brand's rate. Both sides stop at the last day that the store and every platform have in common, so it is not the two cards beside it divided.",
  },
  "home.cml": {
    title: "CML",
    text: "CML is clean money left: what is left of net revenue after the cost of the products, the ads and the extra costs, as a share of net revenue. Only days with ad spend uploaded count. What the brand pays for shipping and payment fees are not in it. Hidden while a sold product has no cost.",
  },
  "home.netRevenue": {
    title: "Net revenue",
    text: "Store revenue before VAT, counting only the money expected to arrive: delivered orders in full, cancelled and returned ones at zero, open ones at the brand's delivery rate. Shipping and cash-on-delivery fees the customer paid are in it.",
  },
  "home.adCostPerOrder": {
    title: "Ad cost per order",
    text: "Ad spend, extra costs included, divided by every order the store took, over the days all platforms have uploaded. Every order counts, whatever brought it.",
  },
  "home.grossProfit": {
    title: "Gross profit",
    text: "Product sales before VAT, minus what those products cost. Ads are not taken off. Orders still on the way count in full; cancelled and returned orders, and products with no cost entered, are left out.",
  },
  "home.brandsTotals": {
    title: "All your brands: totals",
    text: "Orders and money are added up. A rate is worked out again from the added-up amounts, never as an average of the brands' own rates: ROAS is every brand's store revenue over every brand's ad spend with extra costs, each at its own rate. A brand missing one side is left out of both.",
  },

  // ── Ads (db/queries/performance.ts, lib/metrics.ts, lib/creative-status.ts,
  //    lib/rating.ts, lib/canvas.ts, db/queries/funnel.ts) ──────────────────
  "ads.platformClaims": {
    title: "ROAS, revenue, conversions, CPA",
    text: "What the ad platforms report for their own ads, in dollars. Two platforms can claim the same order. The store's own ROAS is on Home and Budget.",
  },
  "ads.funnelRates": {
    title: "Funnel rates",
    text: "Each rate is total over total, never an average of rows. Google is left out of all four because it does not report landing-page views. VOC is landing-page views over clicks; CvR is purchases over landing-page views.",
  },
  "ads.statusFlow": {
    title: "Status flow",
    text: "Creatives by status, from the day before these dates to their last day. Google is left out. A creative is active on a platform when it spent within the brand's active window, counted back from that platform's latest spend day.",
  },
  "ads.spendByAngle": {
    title: "Spend by angle",
    text: "A creative counts toward every angle it carries, so the angles add up to more than the total spend.",
  },
  "ads.status": {
    title: "Status",
    text: "Active: spent on a platform within the brand's active window, counted back from that platform's latest spend day. Pause: spent before that. New: never spent. Terminated: set by hand. The dates on the page do not change it.",
  },
  "ads.rate": {
    title: "Rate",
    text: "ROAS in these dates, as the platforms report it. A creative is rated only after a fair test: the minimum spend, on at least 5 different days. Otherwise N/A. The lines for Good and Decent are in Ads settings, Rate rules.",
  },
  "ads.blendedTotal": {
    title: "Blended total",
    text: "All creative platforms together, whichever columns are shown. Google is left out: it has no creatives.",
  },
  "ads.hookHold": {
    title: "Hook rate and hold rate",
    text: "Hook: 2-second views over impressions, video only. Hold: half-way views over 2-second views. Google does not report them.",
  },
  "ads.campaignTotals": {
    title: "A campaign's totals",
    text: "A campaign's numbers are worked out over all its ad sets' records together, never by adding or averaging the ad sets' own rates.",
  },
  "ads.budgetUsed": {
    title: "Budget used",
    text: "Spend over budget, on the days the ad set ran and had a budget recorded. The budget is the one in your last upload, carried forward. Under 80% is under-delivering; 95% or more is at its budget. Excluded records still count here.",
  },
  "ads.canvasLines": {
    title: "The live count and the lines",
    text: "A line is drawn when the creative spent there in these dates. It is solid when it is still spending now, dashed when it has stopped. 3/5 means three of the five are spending now.",
  },
  "ads.pairingRate": {
    title: "Rate of a pairing",
    text: "The Rate of this creative in this one place: its ROAS and fair test there, by that platform's rules. It can differ from the creative's own Rate.",
  },
  "ads.funnelTiles": {
    title: "Funnel rates",
    text: "ATC: add-to-carts over landing-page views. AP: payment details added over add-to-carts. CvR (AP): purchases over payment details added. CvR (LP): purchases over landing-page views. Google is left out of this whole page.",
  },
  "ads.vsAvg": {
    title: "Vs avg",
    text: "Each cell against the plain average of the rows shown: a small one counts as much as a large one.",
  },

  // ── Budget (lib/budget-range.ts, lib/budget.ts, lib/budget-costs.ts) ─────
  "budget.spend": {
    title: "Spend",
    text: "Ad money each platform has reported, plus extra costs through today. The plan beside it is the platforms' money and the extra costs, without the reserve. Exclusions do not apply in Budget.",
  },
  "budget.expected": {
    title: "Expected so far",
    text: "What the plan gives each platform up to that platform's own last uploaded day, following the plan's daily curve, plus the extra costs planned through today. A day nobody has uploaded is not reported, never zero.",
  },
  "budget.projected": {
    title: "Projected",
    text: "Where the month lands if the ads keep their pace so far: ad spend, scaled by plan over expected, plus the extra costs already spent and still planned.",
  },
  "budget.roas": {
    title: "ROAS",
    text: "Store revenue divided by ad spend and extra costs, the dollars turned into riyals at the brand's rate. Both sides stop at the earliest last day among the store and the platforms, so it is not the Revenue card over the Spend card.",
  },
  "budget.neededPerDay": {
    title: "Needed per day",
    text: "What a platform has to spend each remaining day to land exactly on its plan: plan minus spent, over the days left after its last uploaded day.",
  },
  "budget.platformResults": {
    title: "Results by platform",
    text: "What each platform reports for its own ads, over the same days and records as its spend. They are not the store's numbers. A dash means the platform does not report that figure.",
  },
  "budget.reserveUsed": {
    title: "Reserve used",
    text: "Money held back from the plan. It is used when a platform spends above its whole month's plan. An extra cost with no platform comes off the whole budget, so the reserve gives its share of it. Each platform is counted on its own: one under its plan never cancels another over it.",
  },
  "budget.totalBudget": {
    title: "Total budget",
    text: "The platforms' money, the reserve, and the extra costs paid on top. An extra cost paid from the plan is already inside the platforms' money and the reserve, so the tiles are not meant to be added.",
  },
  "budget.targetRoas": {
    title: "Target ROAS",
    text: "Revenue target over ad money and extra costs, at the brand's rate. The reserve is not expected to be spent. While editing, extra costs are not counted and the days you keep are added in, so the number can differ.",
  },
  "budget.costsSpent": {
    title: "Spent so far",
    text: "A cost counts as spent on its days. Until you enter what was really paid, it counts as planned.",
  },

  // ── Store (db/queries/store.ts, db/queries/store-insights.ts,
  //    lib/store-insights.ts, lib/store-attribution.ts) ─────────────────────
  "store.revenue": {
    title: "Revenue",
    text: "The total of every order, whatever its status, as the customer was charged: VAT and shipping included, cancelled and returned orders included.",
  },
  "store.revenueKept": {
    title: "Revenue kept",
    text: "Revenue without cancelled and returned orders. VAT and shipping are still in it, and orders on the way count in full.",
  },
  "store.deliveryRate": {
    title: "Delivery rate",
    text: "Delivered orders over delivered, cancelled or deleted, returned and on the way. Orders not shipped yet are left out. Orders on the way pull it down, so recent dates read low.",
  },
  "store.grossProfit": {
    title: "Gross profit",
    text: "Product sales before VAT, minus product cost, on orders not cancelled or returned. Only products with a cost count. Shipping, fees and ads are not in it.",
  },
  "store.returning": {
    title: "Returning customers",
    text: "Of the orders whose customer is known, the share placed by someone who had ordered from this brand before. It is a share of orders, not of people.",
  },
  "store.claimed": {
    title: "Claimed by platforms",
    text: "The purchases every platform says it brought, added up. Two platforms can claim the same order, so it can be more than the store's orders.",
  },
  "store.unattributed": {
    title: "Unattributed",
    text: "Orders with no source, orders whose source nobody has mapped, and orders from sources that are not ads.",
  },

  // ── Pricing (price-structure/engine/*, price-structure/actual/engine.ts) ─
  "pricing.revenueTarget": {
    title: "Revenue target",
    text: "What customers would pay for every placed order, VAT included, before undelivered orders drop out.",
  },
  "pricing.blendedRoas": {
    title: "Blended ROAS and accountant ROAS",
    text: "Blended: everything customers pay, VAT included, over the whole ad spend. Accountant: net revenue (before VAT, delivered only) over the same spend, so it is never higher.",
  },
  "pricing.realCml": {
    title: "CML",
    text: "CML is clean money left: what is left of net revenue after the cost of the products sold, the ads and the extra costs, as a share of net revenue. Only days with ad spend uploaded count. What the brand pays for shipping and payment fees are not in it.",
  },
  "pricing.netRevenue": {
    title: "Net revenue",
    text: "Store revenue before VAT, counting only the money expected to arrive: delivered orders in full, cancelled and returned ones at zero, open ones at the brand's delivery rate. Shipping and cash-on-delivery fees the customer paid are in it.",
  },
  "pricing.vsPlan": {
    title: "Against the plan",
    text: "With Plan at the time, each day is compared with the setup that was live on that day. With Current plan, every day is compared with the setup that is live now.",
  },
  "pricing.marketing": {
    title: "Marketing",
    text: "Ad spend on every platform, turned into riyals at the brand's rate, as a share of net revenue. Extra costs have their own share.",
  },
  "pricing.notFinal": {
    title: "Days without ad spend",
    text: "A day only counts toward CML once ad spend is uploaded for it. Orders and net revenue still show it, so the tiles do not divide into each other.",
  },
  "pricing.productCml": {
    title: "CML by product",
    text: "Net revenue minus product cost minus ads, for this product. Its ads are its share by revenue or its own ads, as the brand has set. Extra costs, the shipping fees customers paid, ads no product carries and orders with no products are in their own rows, so the products do not add up to the headline.",
  },

  // ── Second tier (2026-12-28): simpler numbers a newcomer may still ask about ─
  "home.orders": {
    title: "Orders",
    text: "Every order placed in these dates, up to the last day the store's orders reach, whatever happened to it afterwards.",
  },
  "home.averageOrder": {
    title: "Average order",
    text: "Store revenue divided by orders. Cancelled and returned orders are in both.",
  },
  "home.deliveryRate": {
    title: "Delivery rate",
    text: "Delivered orders over delivered, cancelled or deleted, returned and on the way. Orders on the way pull it down, so recent dates read low.",
  },
  "home.newCustomers": {
    title: "New customers",
    text: "Of the orders whose customer is known, the share that were that customer's first order with this brand. A share of orders, not of people.",
  },
  "home.runningAds": {
    title: "Running ads",
    text: "Creatives with spend inside the brand's active window, counted back from each platform's latest spend day. The dates on the page do not change it.",
  },
  "ads.spend": {
    title: "Spend",
    text: "Everything the ad platforms charged in these dates. Excluded records are left out unless they are shown, so it can be lower than Budget's spend.",
  },
  "ads.vsPrevious": {
    title: "Against the days before",
    text: "Against the same number of days just before these dates.",
  },
  "ads.topCreatives": {
    title: "Top creatives",
    text: "Only creatives that spent $300 or more in these dates are ranked.",
  },
  "ads.spend7d": {
    title: "Spend, last 7 days",
    text: "The 7 days before today, Saudi time. Follows the platform filter and the Excluded switch, not a date range.",
  },
  "ads.lifetimeSpend": {
    title: "Lifetime spend",
    text: "Every record the creative has, on the chosen platforms. Excluded records are left out unless they are shown.",
  },
  "ads.priority": {
    title: "Priority",
    text: "Set by hand by the team. Rate is the computed one.",
  },
  "ads.cvr": {
    title: "CvR",
    text: "Purchases over landing-page views. Google is left out of both sides.",
  },
  "ads.voc": {
    title: "VOC",
    text: "Landing-page views over clicks: how many clicks reached the page. Google is left out.",
  },
  "ads.viewerCurve": {
    title: "Viewer curve",
    text: "100% is the people who watched 2 seconds, not everyone who saw the ad.",
  },
  "ads.activeInactive": {
    title: "Active and inactive",
    text: "An ad set is active when it spent within the brand's active window of its platform's latest spend day. A campaign is active when any of its ad sets is.",
  },
  "ads.dailyBudgetAll": {
    title: "Daily budget, all ad sets",
    text: "The current budgets of the ad sets that are live now, added up.",
  },
  "ads.flightShare": {
    title: "Share of the flight",
    text: "The time gone between the first spend day and the end date.",
  },
  "ads.patterns": {
    title: "Patterns",
    text: "Losing everywhere: rated Bad in two or more ad sets and Good or Decent in none. Leans on one: one creative took 70% or more of the spend of an ad set that ran two or more. Winner: rated Good and still spending in one ad set, not running in any other yet.",
  },
  "ads.funnelOverall": {
    title: "Overall",
    text: "Purchases over impressions, start to end.",
  },
  "ads.funnelBest": {
    title: "Best in the table",
    text: "The best among the platforms shown, for that rate.",
  },
  "ads.mixBalance": {
    title: "Too little and too much",
    text: "Too little: ROAS above the weighted average and a share of spend below an equal share. Too much: the reverse.",
  },
  "ads.shareOfSpend": {
    title: "Share of spend",
    text: "Of the spend of every angle or product on the chosen platforms, not only the ones listed. A creative with two angles counts in both.",
  },
  "ads.compareChange": {
    title: "B vs A",
    text: "The change from A to B, in percent. Each side is worked out over its own dates.",
  },
  "ads.compareTick": {
    title: "The tick",
    text: "The better side: higher for rates, ROAS and average order, lower for costs. Volumes are not judged, and a tie gets no tick.",
  },
  "budget.dayOf": {
    title: "Day of the month",
    text: "The days the most up-to-date platform shown has uploaded, not today's date.",
  },
  "budget.gap": {
    title: "Gap",
    text: "Spend minus expected so far. Blue is ahead of the plan, amber is behind. On track when the gap rounds to zero dollars or to 0%.",
  },
  "budget.revenue": {
    title: "Revenue",
    text: "Every store order's total through the store's last day, for the whole brand. The plan is the month's revenue target. Days the plan has not reached yet are left out and shown under the card.",
  },
  "budget.platformGap": {
    title: "Gap by platform",
    text: "A platform's (or a stage's) ad spend minus what its plan expected up to its own last uploaded day. Ad money only.",
  },
  "budget.revenueTarget": {
    title: "Revenue target",
    text: "The target you typed, plus the revenue that on-top extra costs are meant to add.",
  },
  "budget.forAds": {
    title: "For ads",
    text: "The platforms' money as stored, minus what extra costs paid from the plan take from them. A cost on a platform comes off that platform; a cost with no platform comes off the whole budget, each platform and the reserve giving its share. Daily judges each platform by this.",
  },
  "budget.share": {
    title: "Share",
    text: "A platform's share is of the platforms and the reserve together. A stage's share is of its platform.",
  },
  "budget.reserveLeft": {
    title: "Reserve left",
    text: "The reserve, minus its share of the extra costs that name no platform, minus what platforms spent above their whole plan. Real spend, not the projection.",
  },
  "budget.costsPlanned": {
    title: "Planned",
    text: "Every live cost day, in dollars. A cost in riyals is divided by the brand's rate. Cancelled costs count for nothing.",
  },
  "budget.costsToCome": {
    title: "Still to come",
    text: "The cost days after today. Once a paid amount is entered, they are scaled by paid over planned.",
  },
  "budget.costsPaidVsPlanned": {
    title: "Paid vs planned",
    text: "What was really paid minus what was planned. A dash while the two are equal, as they are until a paid amount is entered.",
  },
  "store.ordersPerDay": {
    title: "Orders a day",
    text: "Orders divided by the days in these dates.",
  },
  "store.averageOrder": {
    title: "Average order",
    text: "Revenue over orders. Cancelled and returned orders are in both.",
  },
  "store.lostShare": {
    title: "Cancelled or returned",
    text: "Of all orders. A different base from Delivery rate, so the two do not add up to 100%.",
  },
  "store.sarLost": {
    title: "SAR lost",
    text: "The order totals of cancelled and returned orders, VAT and shipping included. Not cash lost.",
  },
  "store.discounts": {
    title: "Discounts and offers",
    text: "Three separate amounts, before VAT: coupon codes, Salla special offers, and sale prices (regular price minus sold price). Every order counts, lost ones too.",
  },
  "store.boughtTogether": {
    title: "Bought together: share",
    text: "Of the orders with the less-ordered product, how many also hold the other.",
  },
  "store.utmShares": {
    title: "With an ad UTM and without a UTM",
    text: "Orders whose link named an ad platform, and orders that arrived with no source at all. Each as a share of all orders.",
  },
  "store.claimDifference": {
    title: "Difference",
    text: "Claimed by the platform minus its UTM orders, over the whole range.",
  },
  "store.deltaApp": {
    title: "Gap with and without the app",
    text: "Claimed minus store orders, with and without app orders. The app keeps few UTMs, so the gap without the app is the fairer one.",
  },
  "store.scoreVs": {
    title: "Vs its past and vs the others",
    text: "Points above or below the same platform over the days just before, and the other platforms together.",
  },
  "pricing.labCustomerPays": {
    title: "Customer pays",
    text: "What the customer pays for the order, VAT included, after every discount.",
  },
  "pricing.labNetRevenue": {
    title: "Net revenue",
    text: "Customer pays, minus VAT.",
  },
  "pricing.labMarketing": {
    title: "Marketing",
    text: "Ad spend per placed order, divided by the offer's delivery rate: delivered orders carry the ads of the undelivered ones. With costs shown as a percentage, it is a share of net revenue.",
  },
  "pricing.labCml": {
    title: "CML",
    text: "Clean money left: net revenue minus product cost minus marketing, per delivered order.",
  },
  "pricing.labRoas": {
    title: "Platform ROAS and accountant ROAS",
    text: "Platform: customer pays, VAT included, over ad spend per placed order. Accountant: net revenue over marketing, delivered orders only, so never higher.",
  },
  "pricing.labRoasTargets": {
    title: "ROAS for A and B",
    text: "The platform ROAS that just reaches each CML target. A is the minimum, B is the goal.",
  },
  "pricing.spendTarget": {
    title: "Spend target",
    text: "The ad money the plan needs, in dollars: each offer's ad spend per placed order, times its orders. When the plan sets a CML goal, it is what that goal leaves for ads.",
  },
  "pricing.planOrders": {
    title: "Orders and delivered",
    text: "Orders are placed orders. Delivered is each offer's orders times its delivery rate: the brand's, or the offer's own when it has one.",
  },
  "pricing.planCml": {
    title: "CML",
    text: "After Budget's extra costs on the plan's dates. Delivered orders, before VAT.",
  },
  "pricing.planRoasNeeded": {
    title: "ROAS needed, A and B",
    text: "The platform ROAS the whole account needs for each target, after extra costs, so it can be higher than the Lab's.",
  },
  "pricing.cogs": {
    title: "COGS",
    text: "What the products in these orders cost, as a share of net revenue. Each unit at the cost in force on its order day. Cancelled and returned orders cost nothing, open ones count at the brand's delivery rate. Only days with ad spend uploaded count.",
  },
  "pricing.extraCosts": {
    title: "Extra costs",
    text: "Budget's extra costs on the days that have come and have ad spend uploaded, in riyals at the brand's rate, as a share of net revenue.",
  },
  "pricing.cmlSar": {
    title: "CML in riyals",
    text: "Net revenue minus cost of goods, ads and extra costs, on the days with ad spend uploaded. The same thing as the percentage, as money.",
  },
  "pricing.orders": {
    title: "Orders",
    text: "Every order placed in these dates, cancelled and returned ones included.",
  },
} as const satisfies Record<string, Explanation>;

export type ExplainKey = keyof typeof EXPLANATIONS;

/** One line of the working shown under the words: a part and its value. */
export interface ExplainStep {
  label: string;
  value: string;
}
