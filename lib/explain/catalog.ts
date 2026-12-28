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
 * This is the first tier: the numbers a colleague is most likely to misread.
 * Plain counts and sums are left out on purpose.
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
    text: "Money held back from the plan. It is used when a platform spends above its whole month's plan, or when an extra cost is paid from it. Each platform is counted on its own: one under its plan never cancels another over it.",
  },
  "budget.totalBudget": {
    title: "Total budget",
    text: "The platforms' money, the reserve, and the extra costs paid on top. An extra cost paid from the plan is already inside a platform's money or the reserve, so the tiles are not meant to be added.",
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
    text: "Blended: everything customers pay, VAT included, over the whole ad spend. Accountant: net revenue (before VAT, delivered only) over the same spend, so it is always lower.",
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
} as const satisfies Record<string, Explanation>;

export type ExplainKey = keyof typeof EXPLANATIONS;

/** One line of the working shown under the words: a part and its value. */
export interface ExplainStep {
  label: string;
  value: string;
}
