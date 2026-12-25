import { createHash } from "node:crypto";
import { isolate } from "@/lib/bidi";
import { monthLabel } from "@/lib/budget";
import { monthDay, pct1, plural, usd0 } from "@/lib/format";
import type { HomeItem } from "@/lib/home-attention";
import { orderMoment } from "@/lib/order-moment";
import type { EventType } from "@/lib/notifications";
import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";

/**
 * The four alerts (2026-12-25, Admin list 4.11–4.16) as notifications. Each is
 * made of PARTS — a platform and its last day, a product, a month and a
 * direction, the last order — and a part is told once: a second product with
 * no cost is news, the first one still without is not. Pure.
 */
export type AlertEvent = Extract<EventType, `alert.${string}`>;

export interface AlertPart {
  /** Stable, short, free of `,` and `|`: it is stored in the dedupe key. */
  key: string;
  label: string;
}

export interface Alert {
  event: AlertEvent;
  parts: AlertPart[];
  /** Worded for the parts that are new. */
  text: (fresh: readonly AlertPart[]) => { title: string; body?: string };
}

const platformName = (p: string) => PLATFORM_LABEL[p as PlatformKey] ?? p;
/** Product names run long and a unique index entry can't. */
export const shortHash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const names = (parts: readonly AlertPart[]) =>
  parts.length <= 3
    ? parts.map((p) => p.label).join(", ")
    : `${parts.slice(0, 3).map((p) => p.label).join(", ")} and ${parts.length - 3} more`;

/** An item's alert, or null for the ones only Home lists. */
export function alertOf(item: HomeItem): Alert | null {
  switch (item.kind) {
    case "ads":
      return {
        event: "alert.ads_missing",
        parts: item.platforms.map((p) => ({
          key: `${p.platform}@${p.lastDay ?? "never"}`,
          label: `${platformName(p.platform)} (${p.lastDay ? `last ${monthDay(p.lastDay)}` : "never"})`,
        })),
        text: (fresh) => ({ title: `Ads not uploaded: ${names(fresh)}` }),
      };
    case "orders":
      return {
        event: "alert.orders_stopped",
        parts: [{ key: item.lastAt.replace(/\D/g, ""), label: orderMoment(item.lastAt) }],
        text: ([last]) => ({
          title: `No store orders for ${plural(item.hours, "hour")}`,
          body: `The last one came ${last!.label}. Check the Salla link.`,
        }),
      };
    case "off_plan": {
      const above = item.deviation > 0;
      return {
        event: "alert.off_plan",
        parts: [{ key: `${item.month}@${above ? "above" : "below"}`, label: item.month }],
        text: () => ({
          title: `${monthLabel(item.month)} spend is ${pct1(Math.abs(item.deviation), 0)} ${above ? "above" : "below"} plan`,
          body: `${usd0(Math.abs(item.delta))} ${above ? "more" : "less"} than planned so far.`,
        }),
      };
    }
    case "cost":
      return {
        event: "alert.cost_missing",
        parts: item.products.map((name) => ({ key: shortHash(name), label: isolate(name) })),
        text: (fresh) => ({ title: `Sold with no cost: ${names(fresh)}`, body: "CML is held back until each has one." }),
      };
    case "cml":
    case "share":
    case "tired":
      return null;
  }
}

/** What was told so far, out of the stored keys (`<event>|<part>,<part>:<user id>`). */
export function toldParts(keys: readonly string[]): Set<string> {
  return new Set(keys.flatMap((k) => k.slice(k.indexOf("|") + 1, k.lastIndexOf(":")).split(",")));
}
export const alertKey = (event: AlertEvent, parts: readonly AlertPart[]) =>
  `${event}|${parts.map((p) => p.key).join(",")}`;
