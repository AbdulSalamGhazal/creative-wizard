import { and, asc, eq, inArray, like } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, notificationRoutes, notifications } from "@/db/schema";
import { homeFacts } from "@/db/queries/home";
import { notifyRoutes } from "@/db/queries/notifications";
import { todayIso } from "@/lib/date-presets";
import { alertKey, alertOf, toldParts, type AlertEvent } from "@/lib/home-alerts";
import { HOME_ITEM_HREF, homeItems } from "@/lib/home-attention";
import { EVENT_TYPE_KEYS } from "@/lib/notifications";

/**
 * The daily alerts (2026-12-25): no user and no active brand, so every read
 * names its brand. The rules are Home's own (`lib/home-attention.ts`).
 */
const ALERT_EVENTS = EVENT_TYPE_KEYS.filter((k): k is AlertEvent => k.startsWith("alert."));

export interface AlertRun {
  brand: string;
  ok: boolean;
  sent: number;
  error?: string;
}

/** Check every brand that tells somebody; one brand's failure never stops the others. */
export async function sendAlerts(today: string = todayIso()): Promise<AlertRun[]> {
  const brands = await db
    .select({ id: accounts.id, slug: accounts.slug })
    .from(accounts)
    .orderBy(asc(accounts.createdAt));
  const out: AlertRun[] = [];
  for (const b of brands) {
    try {
      out.push({ brand: b.slug, ok: true, sent: await sendBrandAlerts(b.id, today) });
    } catch (err) {
      console.error(`alerts failed for ${b.slug}:`, err);
      out.push({ brand: b.slug, ok: false, sent: 0, error: err instanceof Error ? err.message : "unknown error" });
    }
  }
  return out;
}

async function sendBrandAlerts(brand: string, today: string): Promise<number> {
  const routed = await db
    .selectDistinct({ event: notificationRoutes.eventType })
    .from(notificationRoutes)
    .where(and(eq(notificationRoutes.accountId, brand), inArray(notificationRoutes.eventType, ALERT_EVENTS)));
  // Nobody to tell: nothing is worked out, and nothing counts as told.
  if (routed.length === 0) return 0;
  const on = new Set(routed.map((r) => r.event));
  const facts = await homeFacts(brand, today, {
    orders: on.has("alert.orders_stopped"),
    budget: on.has("alert.ads_missing") || on.has("alert.off_plan"),
    results: on.has("alert.cost_missing"),
    tired: false,
  });
  let sent = 0;
  for (const item of homeItems(facts)) {
    const alert = alertOf(item);
    if (!alert || !on.has(alert.event)) continue;
    const keys = await db
      .select({ key: notifications.dedupeKey })
      .from(notifications)
      .where(and(eq(notifications.accountId, brand), like(notifications.dedupeKey, `${alert.event}|%`)));
    const told = toldParts(keys.map((k) => k.key!));
    const fresh = alert.parts.filter((p) => !told.has(p.key));
    if (fresh.length === 0) continue;
    sent += await notifyRoutes(db, brand, alert.event, {
      ...alert.text(fresh),
      href: HOME_ITEM_HREF[item.kind],
      onceKey: alertKey(alert.event, fresh),
    });
  }
  return sent;
}
