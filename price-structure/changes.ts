import { mechanicText } from "./engine/mechanics";
import { METRICS } from "./engine/metrics";
import { planDates } from "./engine/plan";
import type { Offer, Plan, Product, Target, VersionData } from "./engine/types";
import { DASH, formatMetric, money0, money2, num2, pct1, roas2, usd2 } from "./format";

/**
 * What differs between two setups, in the words the "Apply to live" and "Make
 * live" windows show before anyone confirms (2026-12-25). Pure. Products,
 * offers, targets and plans are matched by id: a scenario saved from another
 * setup keeps them.
 */
export interface Change {
  /** Stable key for the list. */
  key: string;
  /** The product, "Targets" or the plan. */
  where: string;
  what: string;
  from: string;
  to: string;
}

const ADDED = "Added";
const REMOVED = "Removed";
const text = (v: string) => v.trim() || DASH;

/** An offer's ad cost as one phrase. */
export function adCostText(o: Offer): string {
  switch (o.adMode) {
    case "cpa":
      return `${usd2(o.cpaUsd)} per order`;
    case "roas":
      return `ROAS ${roas2(o.platformRoas)}`;
    case "target":
      return `CML ${pct1(o.targetMargin)}`;
  }
}

function byId<T extends { id: string }>(before: readonly T[], after: readonly T[]) {
  const old = new Map(before.map((x) => [x.id, x]));
  const now = new Map(after.map((x) => [x.id, x]));
  return {
    kept: after.filter((x) => old.has(x.id)).map((x) => [old.get(x.id)!, x] as const),
    added: after.filter((x) => !old.has(x.id)),
    removed: before.filter((x) => !now.has(x.id)),
  };
}

/** The order changed among the items both sides have. */
function reordered(before: ReadonlyArray<{ id: string }>, after: ReadonlyArray<{ id: string }>): boolean {
  const a = new Set(before.map((x) => x.id));
  const b = new Set(after.map((x) => x.id));
  const was = before.filter((x) => b.has(x.id)).map((x) => x.id);
  const is = after.filter((x) => a.has(x.id)).map((x) => x.id);
  return was.join() !== is.join();
}

export function describeChanges(before: VersionData, after: VersionData): Change[] {
  const out: Change[] = [];
  const push = (where: string, what: string, from: string, to: string) => {
    if (from !== to) out.push({ key: `${out.length}:${where}:${what}`, where, what, from, to });
  };

  const products = byId(before.products, after.products);
  for (const p of products.added) push(text(p.name), "Product", DASH, `${ADDED} at ${money2(p.price)} SAR`);
  for (const p of products.removed) push(text(p.name), "Product", `${money2(p.price)} SAR`, REMOVED);
  for (const [a, b] of products.kept) productChanges(a, b, push);
  if (reordered(before.products, after.products)) push("Products", "Order", DASH, "Changed");

  const targets = byId(before.targets, after.targets);
  const levels = (t: Target) => `A ${formatMetric(t.metric, t.a)} · B ${formatMetric(t.metric, t.b)}`;
  for (const t of targets.added) push("Targets", METRICS[t.metric].label, DASH, levels(t));
  for (const t of targets.removed) push("Targets", METRICS[t.metric].label, levels(t), REMOVED);
  for (const [a, b] of targets.kept) {
    if (a.metric !== b.metric) push("Targets", "Number", METRICS[a.metric].label, METRICS[b.metric].label);
    push("Targets", METRICS[b.metric].label, levels(a), levels(b));
    push("Targets", METRICS[b.metric].label, a.enabled ? "On" : "Off", b.enabled ? "On" : "Off");
  }
  const roasTarget = (d: VersionData) => {
    const t = d.targets.find((x) => x.id === d.roasTargetId);
    return t ? METRICS[t.metric].label : "First CML target";
  };
  if (before.roasTargetId !== after.roasTargetId) push("Targets", "ROAS for A / B comes from", roasTarget(before), roasTarget(after));

  const plans = byId(before.plans, after.plans);
  for (const p of plans.added) push(text(p.name), "Plan", DASH, `${ADDED}, ${goalText(p)}`);
  for (const p of plans.removed) push(text(p.name), "Plan", goalText(p), REMOVED);
  for (const [a, b] of plans.kept) {
    const where = text(b.name);
    push(where, "Plan name", text(a.name), text(b.name));
    push(where, "Dates", datesText(a), datesText(b));
    push(where, "Starts from", goalText(a), goalText(b));
    push(where, "Ad spend from", adsText(a), adsText(b));
    push(where, "Other products", otherText(a), otherText(b));
    const share = (v: number | undefined, typed: number | undefined) => (typed === undefined ? pct1(v ?? 0) : `${num2(typed)} orders a day`);
    for (const p of after.products) {
      push(where, `Share of ${text(p.name)}`, share(a.productShare[p.id], a.productOrders?.[p.id]), share(b.productShare[p.id], b.productOrders?.[p.id]));
      for (const o of p.offers) {
        push(where, `Share of ${text(p.name)} · ${text(o.name)}`, share(a.offerShare[o.id], a.offerOrders?.[o.id]), share(b.offerShare[o.id], b.offerOrders?.[o.id]));
      }
    }
  }
  const active = (d: VersionData) => text(d.plans.find((p) => p.id === d.activePlanId)?.name ?? "");
  if (before.activePlanId !== after.activePlanId) push("Plan", "Plan in use", active(before), active(after));
  return out;
}

const datesText = (p: Plan) => {
  const d = planDates(p);
  return d ? `${d.from} to ${d.to}` : "None";
};
const goalText = (p: Plan) => (p.goalBy === "revenue" ? `${money0(p.revenueGoal ?? 0)} SAR` : `${num2(p.ordersPerDay)} orders a day`);
const adsText = (p: Plan) => (p.adBy === "cml" ? `CML target ${pct1(p.cmlGoal ?? 0)}` : "Offers");
const otherText = (p: Plan) => (p.other ? `${money0(p.other.revenue)} SAR at ${pct1(p.other.margin)} CML` : "None");

function productChanges(a: Product, b: Product, push: (where: string, what: string, from: string, to: string) => void) {
  const where = text(b.name);
  push(where, "Price", `${money2(a.price)} SAR`, `${money2(b.price)} SAR`);
  // A cost typed over the Store's says so: the same figure from the Store is not the same choice.
  const cost = (p: Product) => `${money2(p.unitCost)} SAR${p.costTyped && p.storeProductId ? " (typed)" : ""}`;
  push(where, "Unit cost", cost(a), cost(b));
  if (a.storeProductId !== b.storeProductId) push(where, "Store product", a.storeProductId ? text(a.name) : DASH, text(b.name));
  push(where, "SKU", text(a.sku), text(b.sku));
  push(where, "Note", text(a.notes), text(b.notes));
  if (a.colorSlot !== b.colorSlot) push(where, "Colour", DASH, "Changed");
  const offers = byId(a.offers, b.offers);
  const terms = (o: Offer) => [mechanicText(o.mechanic), o.couponDiscount > 0 ? `coupon ${pct1(o.couponDiscount)}` : null].filter(Boolean).join(", ");
  for (const o of offers.added) push(where, `Offer ${text(o.name)}`, DASH, `${ADDED}: ${terms(o)}, ${adCostText(o)}`);
  for (const o of offers.removed) push(where, `Offer ${text(o.name)}`, terms(o), REMOVED);
  for (const [x, y] of offers.kept) {
    const name = text(y.name);
    push(where, "Offer name", text(x.name), name);
    push(where, name, terms(x), terms(y));
    push(where, `${name}, ad cost`, adCostText(x), adCostText(y));
    const rate = (o: Offer) => (o.deliveryRateOverride === null ? "Brand's rate" : pct1(o.deliveryRateOverride));
    push(where, `${name}, delivery rate`, rate(x), rate(y));
    push(where, `${name}, note`, text(x.notes), text(y.notes));
  }
  if (reordered(a.offers, b.offers)) push(where, "Offer order", DASH, "Changed");
}
