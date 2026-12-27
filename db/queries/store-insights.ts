import { and, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  storeChannelMappings,
  storeOrderItems,
  storeOrders,
  storeProducts,
  storeSourceMappings,
} from "@/db/schema";
import { getActiveAccountId } from "@/lib/tenant";
import { STORE_SOURCE_FIELD_KEY } from "@/store/fields";
import { STORE_CHANNEL_FIELD_KEY, UNMAPPED_CHANNEL } from "@/store/channels";
import { UNATTRIBUTED } from "@/store/sources";
import {
  CHANNEL_LENS,
  PLATFORM_LENS,
  SECTION_LENSES,
  SECTION_LENS_KEYS,
  type BreakdownValue,
  type CodSource,
  type HourCell,
  type LensSums,
  type LensValue,
  type PayDay,
  type PayKind,
  type ProductTotals,
  type SectionLens,
} from "@/lib/store-insights";
import { lineProductKey, lineStoreProductId, lineUnitCost } from "@/db/queries/store-costs";
import { SAUDI_VAT_RATE } from "@/store/vat";
import { ORDER_STATUS_FIELD_KEY } from "@/store/order-status";
import { CONNECTOR_CUSTOMER_KEYS } from "@/lib/connector/map-order";

/**
 * Store Insights queries — an analytical read over `store_orders` ALONE.
 *
 * STORE FACTS ONLY, SAR ONLY (standing decision, 2026-09): this module must
 * never touch `performance_records`. Claimed-vs-store is Reconciliation's job
 * and money plans are Budget's; mixing them here is what turns a clean fact
 * table into a second, disagreeing reconciliation.
 *
 * The trend and "Break down by" are TWO scans, both bounded by the resolved date range and both
 * account-scoped (§4.1): the per-day series, and ONE GROUP BY over the chosen
 * dimension. `lib/db.ts` is `max: 1`, so every extra query is a serial
 * round-trip — the breakdown is never fetched per value, and the page's KPIs
 * are summed from the series in JS rather than re-queried.
 *
 * The two mapping joins are LEFT JOINs on a UNIQUE `(account_id, raw_value)`,
 * so they cannot fan out a row and the bucket sums still reconcile with the
 * total by construction — the same guarantee Reconciliation relies on, using
 * the same mappings and the same sentinels.
 */

export interface StoreInsightsFilters {
  /** Platform buckets (`platformEnum` values + `UNATTRIBUTED`). */
  platforms?: readonly string[];
  /** Channel buckets (`website` | `application` | `UNMAPPED_CHANNEL`). */
  channels?: readonly string[];
}

/** `attributes ->> key`, blank normalized to NULL — the "no value" bucket. */
function attrExpr(key: string) {
  return sql<string | null>`NULLIF(${storeOrders.attributes} ->> ${key}, '')`;
}

/** The mapped platform of an order, unmapped/blank/"not an ad platform" → sentinel. */
const platformBucket = sql<string>`COALESCE(${storeSourceMappings.platform}, ${UNATTRIBUTED})`;
/** The mapped channel of an order, unmapped/blank → sentinel. */
const channelBucket = sql<string>`COALESCE(${storeChannelMappings.destination}, ${UNMAPPED_CHANNEL})`;

/**
 * Range + filter conditions, identical for BOTH scans — the trend and the
 * breakdown must describe the same set of orders or the shares lie.
 */
function insightsConds(
  acct: string,
  from: string,
  to: string,
  f: StoreInsightsFilters,
): SQL[] {
  const c: SQL[] = [
    eq(storeOrders.accountId, acct),
    gte(storeOrders.orderDate, from),
    lte(storeOrders.orderDate, to),
  ];
  if (f.platforms && f.platforms.length > 0) {
    c.push(inArray(platformBucket, [...f.platforms]));
  }
  if (f.channels && f.channels.length > 0) {
    c.push(inArray(channelBucket, [...f.channels]));
  }
  return c;
}

/**
 * Both mapping joins are applied to BOTH scans, always — the filters and the
 * two lenses each need one, joining a unique-keyed mapping table the query
 * doesn't read costs a lookup, and branching the query shape would cost a
 * second code path that can drift out of agreement with Reconciliation's
 * bucketing. These are the ON conditions; drizzle's builder types make the
 * chain itself easier to repeat than to abstract.
 */
function sourceJoinOn(acct: string) {
  return and(
    eq(storeSourceMappings.accountId, acct),
    sql`${storeSourceMappings.rawValue} = (${storeOrders.attributes} ->> ${STORE_SOURCE_FIELD_KEY})`,
  );
}

function channelJoinOn(acct: string) {
  return and(
    eq(storeChannelMappings.accountId, acct),
    sql`${storeChannelMappings.rawValue} = (${storeOrders.attributes} ->> ${STORE_CHANNEL_FIELD_KEY})`,
  );
}

export interface StoreInsightsDay {
  day: string;
  orders: number;
  revenue: number;
}

/** Per-day orders + revenue (SAR) over the range — feeds the trend AND the KPIs. */
export async function storeInsightsDaily(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<StoreInsightsDay[]> {
  const acct = await getActiveAccountId();
  const rows = await db
    .select({
      day: storeOrders.orderDate,
      orders: sql<number>`count(*)::int`,
      revenue: sql<string>`COALESCE(SUM(${storeOrders.totalAmount}), 0)`,
    })
    .from(storeOrders)
    .leftJoin(storeSourceMappings, sourceJoinOn(acct))
    .leftJoin(storeChannelMappings, channelJoinOn(acct))
    .where(and(...insightsConds(acct, from, to, f)))
    .groupBy(storeOrders.orderDate)
    .orderBy(storeOrders.orderDate);
  return rows.map((r) => ({
    day: r.day,
    orders: Number(r.orders),
    revenue: Number(r.revenue ?? 0),
  }));
}

/**
 * How many GROUPS one breakdown may return. A free-text custom field ("coupon
 * code", an email) can have as many distinct values as there are orders, and
 * every row crosses the wire to the client — so the tail past this cap is
 * folded into ONE remainder row by the caller (which knows the range totals),
 * keeping the sum invariant exact without an unbounded payload.
 */
export const BREAKDOWN_GROUP_CAP = 1000;

export interface StoreInsightsBreakdown {
  rows: BreakdownValue[];
  /** Distinct values in range BEFORE the cap — `> rows.length` when truncated. */
  totalValues: number;
}

/**
 * ONE GROUP BY over the chosen dimension: a field's own values (blank → the
 * NULL bucket), or one of the two MAPPED lenses. The lens buckets are
 * `COALESCE(mapping, sentinel)` over the same unique mappings Reconciliation
 * uses, so "Unattributed" and "Unmapped" mean exactly what they mean there.
 */
export async function storeInsightsBreakdown(
  dimension: string,
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<StoreInsightsBreakdown> {
  const acct = await getActiveAccountId();
  const bucket =
    dimension === PLATFORM_LENS
      ? platformBucket
      : dimension === CHANNEL_LENS
        ? channelBucket
        : attrExpr(dimension);

  const rows = await db
    .select({
      value: bucket,
      orders: sql<number>`count(*)::int`,
      revenue: sql<string>`COALESCE(SUM(${storeOrders.totalAmount}), 0)`,
      firstOrder: sql<string | null>`MIN(${storeOrders.orderDate})::text`,
      lastOrder: sql<string | null>`MAX(${storeOrders.orderDate})::text`,
      // Groups before the LIMIT — window functions run after grouping, so this
      // is the honest distinct-value count and costs no second scan.
      totalValues: sql<number>`count(*) OVER ()::int`,
    })
    .from(storeOrders)
    .leftJoin(storeSourceMappings, sourceJoinOn(acct))
    .leftJoin(storeChannelMappings, channelJoinOn(acct))
    .where(and(...insightsConds(acct, from, to, f)))
    // GROUP BY ordinal: the bucket expressions carry bind params drizzle would
    // re-serialize, which breaks GROUP BY matching (same note as the
    // reconciliation scans).
    .groupBy(sql`1`)
    .orderBy(sql`2 DESC`)
    .limit(BREAKDOWN_GROUP_CAP);

  return {
    rows: rows.map((r) => ({
      value: r.value === null ? null : String(r.value),
      orders: Number(r.orders),
      revenue: Number(r.revenue ?? 0),
      firstOrder: r.firstOrder ?? null,
      lastOrder: r.lastOrder ?? null,
    })),
    totalValues: rows.length > 0 ? Number(rows[0]!.totalValues) : 0,
  };
}

// ── The decision sections (2026-11-27) ───────────────────────────────────────
//
// Every scan below runs over the SAME filtered set as the two above — the
// range, the platform and channel buckets, the same two LEFT JOINs — so a
// section's rows add up to the KPI tiles. Every order counts whatever its
// status (store.md); a status only ever adds a RATE beside the totals.

/** The filtered order set as a FROM … WHERE fragment, for the raw scans. */
function filteredOrders(
  acct: string,
  from: string,
  to: string,
  f: StoreInsightsFilters,
  extraJoin: SQL = sql``,
): SQL {
  return sql`${storeOrders}
    LEFT JOIN ${storeSourceMappings} ON ${sourceJoinOn(acct)}
    LEFT JOIN ${storeChannelMappings} ON ${channelJoinOn(acct)}
    ${extraJoin}
    WHERE ${and(...insightsConds(acct, from, to, f))}`;
}

/** A numeric attribute, or NULL when absent or not a plain number. */
export function attrNum(key: string): SQL {
  const v = sql`(${storeOrders.attributes} ->> ${key})`;
  return sql`CASE WHEN ${v} ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN ${v}::numeric END`;
}

/**
 * The Salla status by STAGE, in SQL — the same loose match as
 * `orderStatusTone` (cancelled is tested first, as there), pinned against it
 * in `tests/db/store-insights.test.ts`. A status is a flag, never a filter.
 */
const statusSlug = sql`LOWER(COALESCE(${storeOrders.attributes} ->> ${ORDER_STATUS_FIELD_KEY}, ''))`;
export const IS_CANCELLED_SQL = sql`(${statusSlug} LIKE '%cancel%' OR ${statusSlug} = 'deleted')`;
export const IS_REFUNDED_SQL = sql`(NOT ${IS_CANCELLED_SQL} AND (${statusSlug} LIKE '%refund%' OR ${statusSlug} LIKE '%restor%'))`;
export const IS_LOST_SQL = sql`(${IS_CANCELLED_SQL} OR ${IS_REFUNDED_SQL})`;
const IS_DELIVERED_SQL = sql`${statusSlug} = 'delivered'`;
/** Shipped or out for delivery — `orderStatusStage`'s `on_the_way`. */
const IS_ON_THE_WAY_SQL = sql`(NOT ${IS_LOST_SQL} AND (${statusSlug} = 'shipped' OR ${statusSlug} LIKE '%delivering%'))`;

/**
 * COD or prepaid: Salla's own `payment_type`, else read off the method (an
 * upload may carry only that). NULL = neither says, or nothing is paid yet.
 */
const payKindSql = sql`CASE
  WHEN LOWER(${storeOrders.attributes} ->> 'payment_type') IN ('cod', 'prepaid') THEN LOWER(${storeOrders.attributes} ->> 'payment_type')
  WHEN LOWER(${storeOrders.attributes} ->> 'payment_method') = 'cod' THEN 'cod'
  WHEN COALESCE(LOWER(${storeOrders.attributes} ->> 'payment_method'), '') NOT IN ('', 'waiting') THEN 'prepaid'
END`;

/**
 * Who placed an order, for new-vs-returning: the phone (the feed writes it
 * `+<digits>`, the export's own form, so an uploaded and a fed order of one
 * person match), else Salla's customer id. Never shown anywhere — it is a
 * join key, not a value.
 */
const customerKey = sql`COALESCE(
  NULLIF(${storeOrders.attributes} ->> ${CONNECTOR_CUSTOMER_KEYS.phone}, ''),
  'id:' || NULLIF(${storeOrders.attributes} ->> 'salla_customer_id', '')
)`;

/** Days from order to delivery, when Salla sent a delivered day. */
const deliveryDays = sql`CASE
  WHEN (${storeOrders.attributes} ->> 'delivered_date') ~ '^\\d{4}-\\d{2}-\\d{2}'
  THEN LEFT(${storeOrders.attributes} ->> 'delivered_date', 10)::date - ${storeOrders.orderDate}
END`;

export interface StoreInsightsKpis {
  orders: number;
  revenue: number;
  /** Revenue without cancelled, deleted and returned orders ("Revenue kept"). */
  keptRevenue: number;
  cancelled: number;
  refunded: number;
  delivered: number;
  onTheWay: number;
  /** Orders whose customer had ordered before (ANY earlier order of the brand). */
  returningOrders: number;
  returningRevenue: number;
  /** A customer's first order with this brand. */
  newOrders: number;
  newRevenue: number;
  /** Orders with neither a phone nor a Salla customer id. */
  unknownCustomerOrders: number;
  /** Distinct customers in range, and those with 2+ orders in range. */
  customers: number;
  repeatCustomers: number;
  couponOrders: number;
  couponDiscount: number;
  offerOrders: number;
  offerDiscount: number;
  /** The brand's first order ever — "returning" can't see before it. */
  historyFrom: string | null;
}

/**
 * The range's headline facts in ONE scan. "Returning" ranks every order the
 * brand ever had per customer (date, then arrival) — an order is returning
 * when it is not its customer's first, so a range never mistakes a loyal
 * customer for a new one because their first order fell outside it.
 */
export async function storeInsightsKpis(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
  /** A brand the CALLER may open (Home's brand); omitted = the active one. */
  brand?: string,
): Promise<StoreInsightsKpis> {
  const acct = brand ?? (await getActiveAccountId());
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    WITH seq AS MATERIALIZED (
      SELECT s.id, ROW_NUMBER() OVER (PARTITION BY s.ck ORDER BY s.order_date, s.created_at, s.id) AS n
        FROM (
          SELECT ${storeOrders.id} AS id, ${storeOrders.orderDate} AS order_date,
                 ${storeOrders.createdAt} AS created_at, ${customerKey} AS ck
            FROM ${storeOrders}
           WHERE ${storeOrders.accountId} = ${acct}
             -- An order's rank needs only the orders BEFORE it, so nothing
             -- after the range, and only the customers the range has (audit,
             -- 2026-12-05: it ranked every order the brand ever had).
             AND ${storeOrders.orderDate} <= ${to}
        ) s
       WHERE s.ck IS NOT NULL
         AND s.ck IN (
           SELECT ${customerKey} FROM ${storeOrders}
            WHERE ${storeOrders.accountId} = ${acct}
              AND ${storeOrders.orderDate} >= ${from}
              AND ${storeOrders.orderDate} <= ${to}
         )
    ), base AS MATERIALIZED (
      SELECT ${storeOrders.totalAmount} AS t,
             ${IS_CANCELLED_SQL} AS cancelled,
             ${IS_REFUNDED_SQL} AS refunded,
             ${IS_DELIVERED_SQL} AS delivered,
             ${IS_ON_THE_WAY_SQL} AS on_the_way,
             ${customerKey} AS ck,
             seq.n,
             ${attrExpr("coupon_code")} AS coupon,
             ${attrNum("coupon_discount")} AS coupon_disc,
             ${attrExpr("offers")} AS offer,
             ${attrNum("offers_discount")} AS offer_disc
        FROM ${filteredOrders(acct, from, to, f, sql`LEFT JOIN seq ON seq.id = ${storeOrders.id}`)}
    )
    SELECT count(*)::int AS orders,
           COALESCE(SUM(t), 0) AS revenue,
           count(*) FILTER (WHERE cancelled)::int AS cancelled,
           count(*) FILTER (WHERE refunded)::int AS refunded,
           COALESCE(SUM(t) FILTER (WHERE NOT cancelled AND NOT refunded), 0) AS kept_revenue,
           count(*) FILTER (WHERE delivered)::int AS delivered,
           count(*) FILTER (WHERE on_the_way)::int AS on_the_way,
           count(*) FILTER (WHERE n > 1)::int AS returning_orders,
           COALESCE(SUM(t) FILTER (WHERE n > 1), 0) AS returning_revenue,
           count(*) FILTER (WHERE n = 1)::int AS new_orders,
           COALESCE(SUM(t) FILTER (WHERE n = 1), 0) AS new_revenue,
           count(*) FILTER (WHERE ck IS NULL)::int AS unknown_orders,
           count(DISTINCT ck)::int AS customers,
           (SELECT count(*) FROM (SELECT 1 FROM base WHERE ck IS NOT NULL GROUP BY ck HAVING count(*) > 1) r)::int AS repeat_customers,
           count(*) FILTER (WHERE coupon IS NOT NULL)::int AS coupon_orders,
           COALESCE(SUM(coupon_disc), 0) AS coupon_discount,
           count(*) FILTER (WHERE offer IS NOT NULL)::int AS offer_orders,
           COALESCE(SUM(offer_disc), 0) AS offer_discount,
           (SELECT MIN(${storeOrders.orderDate})::text FROM ${storeOrders} WHERE ${storeOrders.accountId} = ${acct}) AS history_from
      FROM base
  `);
  const r = rows[0] ?? {};
  const n = (k: string) => Number(r[k] ?? 0);
  return {
    orders: n("orders"),
    revenue: n("revenue"),
    keptRevenue: n("kept_revenue"),
    cancelled: n("cancelled"),
    refunded: n("refunded"),
    delivered: n("delivered"),
    onTheWay: n("on_the_way"),
    returningOrders: n("returning_orders"),
    returningRevenue: n("returning_revenue"),
    newOrders: n("new_orders"),
    newRevenue: n("new_revenue"),
    unknownCustomerOrders: n("unknown_orders"),
    customers: n("customers"),
    repeatCustomers: n("repeat_customers"),
    couponOrders: n("coupon_orders"),
    couponDiscount: n("coupon_discount"),
    offerOrders: n("offer_orders"),
    offerDiscount: n("offer_discount"),
    historyFrom: r.history_from == null ? null : String(r.history_from),
  };
}

/** Values one section lens may return before its tail is folded. */
export const SECTION_VALUE_CAP = 60;

export interface StoreInsightsSections {
  lenses: Record<SectionLens, LensValue[]>;
  /** The filtered range's own sums — what every section's rows add up to. */
  total: LensSums;
}

/**
 * The six decision sections in ONE scan: the filtered orders are read once
 * (a MATERIALIZED CTE) and grouped six ways, each lens capped at
 * `SECTION_VALUE_CAP` values by orders — the caller folds the tail into
 * "Other" from the range total, so a section never stops adding up.
 */
export async function storeInsightsSections(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<StoreInsightsSections> {
  const acct = await getActiveAccountId();
  const lensCols = SECTION_LENS_KEYS.map(
    (k) => sql`${attrExpr(SECTION_LENSES[k])} AS ${sql.identifier(`l_${k}`)}`,
  );
  const measures = sql`count(*)::int AS orders,
           COALESCE(SUM(t), 0) AS revenue,
           count(*) FILTER (WHERE lost)::int AS lost,
           COALESCE(SUM(coupon_disc), 0) AS coupon_discount,
           COALESCE(SUM(offer_disc), 0) AS offer_discount,
           count(dd)::int AS delivered,
           COALESCE(SUM(dd), 0)::int AS delivery_days`;
  const perLens = SECTION_LENS_KEYS.map(
    (k) => sql`SELECT ${k}::text AS lens, ${sql.identifier(`l_${k}`)} AS value, ${measures}
                 FROM base GROUP BY 2`,
  );
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    WITH base AS MATERIALIZED (
      SELECT ${storeOrders.totalAmount} AS t,
             ${IS_LOST_SQL} AS lost,
             ${attrNum("coupon_discount")} AS coupon_disc,
             ${attrNum("offers_discount")} AS offer_disc,
             ${deliveryDays} AS dd,
             ${sql.join(lensCols, sql`, `)}
        FROM ${filteredOrders(acct, from, to, f)}
    ), grouped AS (
      ${sql.join(perLens, sql` UNION ALL `)}
      UNION ALL SELECT '__total__' AS lens, NULL AS value, ${measures} FROM base
    )
    SELECT * FROM (
      SELECT grouped.*,
             ROW_NUMBER() OVER (PARTITION BY lens ORDER BY (value IS NULL) DESC, orders DESC, value) AS rn
        FROM grouped
    ) ranked
    WHERE rn <= ${SECTION_VALUE_CAP + 1}
  `);
  const toValue = (r: Record<string, string | number | null>): LensValue => ({
    value: r.value === null ? null : String(r.value),
    orders: Number(r.orders ?? 0),
    revenue: Number(r.revenue ?? 0),
    lost: Number(r.lost ?? 0),
    couponDiscount: Number(r.coupon_discount ?? 0),
    offerDiscount: Number(r.offer_discount ?? 0),
    delivered: Number(r.delivered ?? 0),
    deliveryDays: Number(r.delivery_days ?? 0),
  });
  const lenses = Object.fromEntries(SECTION_LENS_KEYS.map((k) => [k, [] as LensValue[]])) as Record<
    SectionLens,
    LensValue[]
  >;
  let total: LensSums = {
    orders: 0,
    revenue: 0,
    lost: 0,
    couponDiscount: 0,
    offerDiscount: 0,
    delivered: 0,
    deliveryDays: 0,
  };
  for (const r of rows) {
    const lens = String(r.lens);
    if (lens === "__total__") {
      const v = toValue(r);
      total = {
        orders: v.orders,
        revenue: v.revenue,
        lost: v.lost,
        couponDiscount: v.couponDiscount,
        offerDiscount: v.offerDiscount,
        delivered: v.delivered,
        deliveryDays: v.deliveryDays,
      };
    } else if (lens in lenses) {
      lenses[lens as SectionLens].push(toValue(r));
    }
  }
  return { lenses, total };
}

// ── COD vs prepaid, when customers order, bought together (2026-12-24) ───────

/** Cities / platforms the COD section lists. */
const COD_SOURCE_CAP = 8;

export interface StoreInsightsPayment {
  days: PayDay[];
  /** Orders that are neither (no payment method, or not paid yet). */
  unknownOrders: number;
  /** COD orders by city and by mapped platform, most LOST first. */
  codCities: CodSource[];
  codPlatforms: CodSource[];
}

/** COD against prepaid per day, and where the lost COD orders come from — one scan. */
export async function storeInsightsPayment(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<StoreInsightsPayment> {
  const acct = await getActiveAccountId();
  const measures = sql`count(*)::int AS orders,
           COALESCE(SUM(t), 0) AS revenue,
           count(*) FILTER (WHERE lost)::int AS lost,
           COALESCE(SUM(t) FILTER (WHERE lost), 0) AS lost_revenue,
           count(*) FILTER (WHERE delivered)::int AS delivered,
           count(*) FILTER (WHERE on_the_way)::int AS on_the_way`;
  const codBy = (part: string, col: SQL) => sql`(
    SELECT ${part}::text AS part, 'cod'::text AS kind, ${col} AS value, ${measures}
      FROM base WHERE kind = 'cod' GROUP BY ${col}
    HAVING count(*) FILTER (WHERE lost) > 0
     ORDER BY count(*) FILTER (WHERE lost) DESC, count(*) DESC, 3 LIMIT ${COD_SOURCE_CAP})`;
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    WITH base AS MATERIALIZED (
      SELECT ${storeOrders.orderDate}::text AS day,
             ${payKindSql} AS kind,
             ${storeOrders.totalAmount} AS t,
             ${IS_LOST_SQL} AS lost,
             ${IS_DELIVERED_SQL} AS delivered,
             ${IS_ON_THE_WAY_SQL} AS on_the_way,
             ${attrExpr("city")} AS city,
             ${platformBucket} AS platform
        FROM ${filteredOrders(acct, from, to, f)}
    )
    (SELECT 'day'::text AS part, kind, day AS value, ${measures} FROM base GROUP BY kind, day)
    UNION ALL ${codBy("city", sql`city`)}
    UNION ALL ${codBy("platform", sql`platform`)}
  `);
  const out: StoreInsightsPayment = { days: [], unknownOrders: 0, codCities: [], codPlatforms: [] };
  for (const r of rows) {
    const n = (k: string) => Number(r[k] ?? 0);
    if (r.part === "day") {
      if (r.kind === null) out.unknownOrders += n("orders");
      else {
        out.days.push({
          day: String(r.value),
          kind: String(r.kind) as PayKind,
          orders: n("orders"),
          revenue: n("revenue"),
          lost: n("lost"),
          lostRevenue: n("lost_revenue"),
          delivered: n("delivered"),
          onTheWay: n("on_the_way"),
        });
      }
    } else {
      (r.part === "city" ? out.codCities : out.codPlatforms).push({
        value: r.value === null ? null : String(r.value),
        orders: n("orders"),
        lost: n("lost"),
        lostRevenue: n("lost_revenue"),
      });
    }
  }
  out.days.sort((a, b) => a.day.localeCompare(b.day));
  const byLost = (a: CodSource, b: CodSource) => b.lost - a.lost || b.orders - a.orders;
  out.codCities.sort(byLost);
  out.codPlatforms.sort(byLost);
  return out;
}

/** Orders per weekday and hour, Riyadh time. An uploaded order has no time and is not in it. */
export async function storeInsightsHours(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<HourCell[]> {
  const acct = await getActiveAccountId();
  const at = sql`(${storeOrders.orderedAt} AT TIME ZONE 'Asia/Riyadh')`;
  const rows = await db.execute<Record<string, number>>(sql`
    SELECT EXTRACT(DOW FROM ${at})::int AS dow, EXTRACT(HOUR FROM ${at})::int AS hour, count(*)::int AS orders
      FROM ${filteredOrders(acct, from, to, f)}
       AND ${storeOrders.orderedAt} IS NOT NULL
     GROUP BY 1, 2
  `);
  return rows.map((r) => ({ dow: Number(r.dow), hour: Number(r.hour), orders: Number(r.orders) }));
}

/** How many pairs "Bought together" lists (user decision: the top ten). */
export const PAIR_LIMIT = 10;

export interface ProductPair {
  /** The less-ordered of the two: the share below is of ITS orders. */
  key: string;
  name: string;
  withKey: string;
  withName: string;
  /** Orders that hold both. */
  together: number;
  /** Orders that hold `key`. */
  orders: number;
}

/**
 * A line's PRODUCT for grouping: its Store product, else its own SKU (or
 * name). Two colours of one product are one product, never a pair.
 */
const lineGroupKey = sql`COALESCE(${lineStoreProductId}::text, 'sku:' || ${lineProductKey})`;
const lineGroupName = sql`COALESCE(
  (SELECT p.name FROM ${storeProducts} p WHERE p.id = ${lineStoreProductId}),
  ${storeOrderItems.name}, ${storeOrderItems.sku})`;

/** The product pairs most often in one order, over the filtered range. */
export async function storeInsightsPairs(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
): Promise<ProductPair[]> {
  const acct = await getActiveAccountId();
  const rows = await db.execute<Record<string, string | number>>(sql`
    WITH l AS MATERIALIZED (
      SELECT ${storeOrderItems.storeOrderId} AS oid, ${lineGroupKey} AS g, MAX(${lineGroupName}) AS name
        FROM ${storeOrderItems},
             ${filteredOrders(acct, from, to, f)}
         AND ${storeOrderItems.storeOrderId} = ${storeOrders.id}
         AND ${storeOrderItems.accountId} = ${acct}
         AND ${lineProductKey} IS NOT NULL
       GROUP BY 1, 2
    ), n AS (SELECT g, MAX(name) AS name, count(*)::int AS orders FROM l GROUP BY g),
    pairs AS (
      SELECT a.g AS ga, b.g AS gb, count(*)::int AS together
        FROM l a JOIN l b ON b.oid = a.oid AND a.g < b.g
       GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2 LIMIT ${PAIR_LIMIT}
    )
    SELECT ga, gb, together, x.name AS na, x.orders AS oa, y.name AS nb, y.orders AS ob
      FROM pairs JOIN n x ON x.g = ga JOIN n y ON y.g = gb
     ORDER BY together DESC, ga, gb
  `);
  return rows.map((r) => {
    const a = { key: String(r.ga), name: String(r.na ?? r.ga), orders: Number(r.oa) };
    const b = { key: String(r.gb), name: String(r.nb ?? r.gb), orders: Number(r.ob) };
    const [less, more] = a.orders <= b.orders ? [a, b] : [b, a];
    return { ...less, withKey: more.key, withName: more.name, together: Number(r.together) };
  });
}

export interface StoreInsightsProduct {
  /** The product's group key (its Store product, else its SKU), or a SKU's own key. */
  key: string;
  sku: string | null;
  name: string | null;
  units: number;
  orders: number;
  /** Line totals incl. VAT, SAR. */
  sales: number;
  /** Units in orders later cancelled, deleted or returned. */
  lostUnits: number;
  markdown: number;
  /** The SKUs it holds, most sold first; empty for a SKU row. */
  skus: StoreInsightsProduct[];
}

export interface StoreInsightsProducts {
  rows: StoreInsightsProduct[];
  total: ProductTotals;
  /** Orders in the filtered range with no product lines (uploads). */
  ordersWithoutProducts: number;
}

/**
 * Products over the FILTERED range — the same orders as the tiles, unlike
 * `storeTopProducts` (unfiltered, for the MCP). Rows are the user's own
 * products (Store → Products), each holding its SKUs; a SKU no product holds
 * is a row of its own (2026-12-24). Rows, SKUs and the grand total come from
 * one scan. The table shows no costs, so they are read only when asked
 * (`costs`, the MCP): each is a subquery per line. The profit tile has its own
 * scan, `storeInsightsProfit`.
 */
export async function storeInsightsProducts(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
  { limit = 20, costs = false }: { limit?: number; costs?: boolean } = {},
): Promise<StoreInsightsProducts> {
  const acct = await getActiveAccountId();
  const unitCost = costs ? lineUnitCost : sql`NULL::numeric`;
  const rows = await db.execute<Record<string, string | number | null>>(sql`
    WITH lines AS MATERIALIZED (
      SELECT li.*,
             CASE WHEN uc IS NOT NULL THEN sales / ${1 + SAUDI_VAT_RATE} END AS costed_ex,
             q * uc AS cogs
        FROM (
          SELECT ${lineGroupKey} AS g,
                 ${lineGroupName} AS gname,
                 ${lineProductKey} AS k,
                 ${storeOrderItems.sku} AS sku,
                 ${storeOrderItems.name} AS name,
                 ${storeOrderItems.storeOrderId} AS oid,
                 ${storeOrderItems.quantity} AS q,
                 COALESCE(${storeOrderItems.lineTotalSar}, 0) AS sales,
                 ${IS_LOST_SQL} AS lost,
                 ${unitCost} AS uc,
                 GREATEST(COALESCE(${storeOrderItems.originalUnitPriceSar} - ${storeOrderItems.unitPriceSar}, 0), 0) * ${storeOrderItems.quantity} AS markdown
            -- A comma join: the filtered set's own LEFT JOINs bind to store_orders,
            -- and the line ↔ order condition rides its WHERE.
            FROM ${storeOrderItems},
                 ${filteredOrders(acct, from, to, f)}
             AND ${storeOrderItems.storeOrderId} = ${storeOrders.id}
             AND ${storeOrderItems.accountId} = ${acct}
        ) li
    ), top AS (
      SELECT g FROM lines GROUP BY g ORDER BY SUM(q) DESC NULLS LAST, g LIMIT ${limit}
    )
    SELECT * FROM (
      SELECT GROUPING(g, k) AS lvl, g, k, MAX(sku) AS sku, MAX(name) AS name, MAX(gname) AS gname,
             COALESCE(SUM(q), 0)::int AS units,
             count(DISTINCT oid)::int AS orders,
             COALESCE(SUM(sales), 0) AS sales,
             COALESCE(SUM(q) FILTER (WHERE lost), 0)::int AS lost_units,
             COALESCE(SUM(costed_ex), 0) AS costed_ex,
             COALESCE(SUM(cogs), 0) AS cogs,
             COALESCE(SUM(q) FILTER (WHERE costed_ex IS NULL), 0)::int AS units_without_cost,
             COALESCE(SUM(markdown), 0) AS markdown
        FROM lines
       GROUP BY GROUPING SETS ((g, k), (g), ())
    ) x
     WHERE lvl = 3 OR g IN (SELECT g FROM top) OR (g IS NULL AND EXISTS (SELECT 1 FROM top WHERE top.g IS NULL))
     ORDER BY lvl DESC, units DESC, k
  `);
  const [bare] = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM ${filteredOrders(acct, from, to, f)}
       AND NOT EXISTS (SELECT 1 FROM ${storeOrderItems} WHERE ${storeOrderItems.storeOrderId} = ${storeOrders.id})
  `);
  const num = (v: string | number | null | undefined) => Number(v ?? 0);
  const text = (v: string | number | null | undefined) => (v == null ? null : String(v));
  let total: ProductTotals = {
    units: 0,
    sales: 0,
    costedSalesExVat: 0,
    cogs: 0,
    unitsWithoutCost: 0,
    markdown: 0,
  };
  const out: StoreInsightsProduct[] = [];
  const byGroup = new Map<string | null, StoreInsightsProduct>();
  // Rows arrive total → products → SKUs (`lvl` 3, 1, 0), most sold first.
  for (const r of rows) {
    const line = {
      units: num(r.units),
      sales: num(r.sales),
      markdown: num(r.markdown),
    };
    const g = text(r.g);
    if (Number(r.lvl) === 3) {
      total = {
        ...line,
        costedSalesExVat: Math.round(num(r.costed_ex) * 100) / 100,
        cogs: num(r.cogs),
        unitsWithoutCost: num(r.units_without_cost),
      };
    } else if (Number(r.lvl) === 1) {
      const row: StoreInsightsProduct = {
        key: g ?? "(no SKU or name)",
        sku: null,
        name: text(r.gname),
        orders: num(r.orders),
        lostUnits: num(r.lost_units),
        ...line,
        skus: [],
      };
      byGroup.set(g, row);
      out.push(row);
    } else {
      byGroup.get(g)?.skus.push({
        key: `${g ?? ""}|${text(r.k) ?? ""}`,
        sku: text(r.sku),
        name: text(r.name),
        orders: num(r.orders),
        lostUnits: num(r.lost_units),
        ...line,
        skus: [],
      });
    }
  }
  return { rows: out, total, ordersWithoutProducts: Number(bare?.n ?? 0) };
}

/**
 * The profit tile (2026-12-27): line sales before VAT minus product cost, over
 * the orders that were NOT lost, so it sits beside Revenue kept. Only costed
 * lines count, on both sides; the rest are named by `unitsWithoutCost`. The
 * unit cost is a subquery per line, so this is its own scan and only the
 * tile (and its comparison) pays for it.
 */
export async function storeInsightsProfit(
  from: string,
  to: string,
  f: StoreInsightsFilters = {},
  /** As in `storeInsightsKpis`. */
  brand?: string,
): Promise<Pick<ProductTotals, "units" | "costedSalesExVat" | "cogs" | "unitsWithoutCost">> {
  const acct = brand ?? (await getActiveAccountId());
  const [r] = await db.execute<Record<string, string | number | null>>(sql`
    SELECT COALESCE(SUM(q), 0)::int AS units,
           COALESCE(SUM(sales) FILTER (WHERE uc IS NOT NULL), 0) / ${1 + SAUDI_VAT_RATE} AS costed_ex,
           COALESCE(SUM(q * uc), 0) AS cogs,
           COALESCE(SUM(q) FILTER (WHERE uc IS NULL), 0)::int AS units_without_cost
      FROM (
        SELECT ${storeOrderItems.quantity} AS q,
               COALESCE(${storeOrderItems.lineTotalSar}, 0) AS sales,
               ${lineUnitCost} AS uc
          FROM ${storeOrderItems},
               ${filteredOrders(acct, from, to, f)}
           AND ${storeOrderItems.storeOrderId} = ${storeOrders.id}
           AND ${storeOrderItems.accountId} = ${acct}
           AND NOT ${IS_LOST_SQL}
      ) li
  `);
  const n = (k: string) => Number(r?.[k] ?? 0);
  return {
    units: n("units"),
    costedSalesExVat: Math.round(n("costed_ex") * 100) / 100,
    cogs: n("cogs"),
    unitsWithoutCost: n("units_without_cost"),
  };
}
