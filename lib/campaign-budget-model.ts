/**
 * The budget read model (2026-12) — pure, so its arithmetic is tested without
 * a database. `db/queries/campaign-budget.ts` fetches the observations and the
 * spend; this turns them into what the campaign page, the ad-set page, the
 * lists and the MCP show.
 *
 * Rules (docs/decisions/campaigns.md "Budgets"):
 * - A day's budget is the latest observation ON OR BEFORE it (carried
 *   forward); a day before the first observation has no budget and is left
 *   out of every ratio — never read as $0.
 * - Same owner, same date, two observations: the later `createdAt` wins.
 * - DAILY utilization = Σ spend ÷ Σ budget over the range's days on which the
 *   owner RAN (has a record) and had a budget — a paused day is neither
 *   under-delivery nor a gap in coverage. Spend is RAW (no exclusions): the
 *   budget is the platform's, and so is what it spent against it.
 * - LIFETIME utilization = spend to date ÷ the current lifetime budget, and
 *   its band reads the PACE: that share against the share of the flight
 *   elapsed (first spend day → end date).
 * - Component sums, always: a campaign's figure is Σ spend ÷ Σ budget over
 *   its owners, never a mean of their ratios.
 * - A STOPPED ad set's budget is not the campaign's (audit, 2026-12-05, user
 *   decision): the current total sums the LIVE owners only (the lists' own
 *   status), and on the daily line an owner's budget ends after its last
 *   spend day.
 */
import {
  utilization,
  utilizationBand,
  type BudgetLevel,
  type BudgetSetup,
  type BudgetType,
  type UtilizationBand,
} from "@/lib/campaign-budget";

export interface ObservationIn {
  /** "" = the campaign's own budget; else the ad-set name. */
  ownerName: string;
  date: string;
  amount: number;
  createdAt: string;
  /** The upload it came from (its file name), null for a batch-less upsert. */
  fileName: string | null;
}

export interface SpendIn {
  ownerName: string;
  date: string;
  spend: number;
}

export interface BudgetFigure {
  /** Σ spend over the counted days (lifetime: to date). */
  spend: number;
  /** Σ budget over the counted days (lifetime: the current budget). */
  budget: number;
  utilization: number | null;
  band: UtilizationBand | null;
}

export interface OwnerBudget extends BudgetFigure {
  ownerName: string;
  /** The latest recorded budget, and the date it was recorded for. */
  current: number | null;
  currentDate: string | null;
}

export interface BudgetChange {
  date: string;
  ownerName: string;
  from: number | null;
  to: number;
  fileName: string | null;
}

export interface BudgetDay {
  date: string;
  /** Σ the owners' carried budgets; null before any was recorded. */
  budget: number | null;
  spend: number;
}

export interface BudgetModel {
  setup: BudgetSetup;
  level: BudgetLevel | null;
  type: BudgetType | null;
  owners: OwnerBudget[];
  total: BudgetFigure & { current: number | null };
  /** One point per day of the range (when the range is bounded). */
  daily: BudgetDay[];
  /** Newest first: every recorded change, the first recording included. */
  changes: BudgetChange[];
  lastRecorded: string | null;
  /** Lifetime only: the share of the flight elapsed by `today`, 0..1. */
  elapsed: number | null;
}

/** Latest-per-(owner, date) observations, sorted by owner then date. */
function dedupe(obs: readonly ObservationIn[]): Map<string, ObservationIn[]> {
  const byKey = new Map<string, ObservationIn>();
  for (const o of obs) {
    const k = `${o.ownerName}\u0001${o.date}`;
    const prev = byKey.get(k);
    if (!prev || o.createdAt > prev.createdAt) byKey.set(k, o);
  }
  const byOwner = new Map<string, ObservationIn[]>();
  for (const o of byKey.values()) {
    const list = byOwner.get(o.ownerName) ?? [];
    list.push(o);
    byOwner.set(o.ownerName, list);
  }
  for (const list of byOwner.values()) list.sort((a, b) => a.date.localeCompare(b.date));
  return byOwner;
}

/** The carried budget on `date` — latest observation on or before it. */
function budgetOn(list: readonly ObservationIn[], date: string): number | null {
  let found: number | null = null;
  for (const o of list) {
    if (o.date > date) break;
    found = o.amount;
  }
  return found;
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end && out.length < 1000) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function figure(spend: number, budget: number, paceOf: number | null): BudgetFigure {
  const u = utilization(spend, budget);
  const forBand = paceOf === null ? u : u === null || paceOf <= 0 ? null : u / paceOf;
  return { spend, budget, utilization: u, band: utilizationBand(forBand) };
}

export function buildBudgetModel(input: {
  setup: BudgetSetup;
  /** Every owner the campaign has ("" alone under CBO; its ad-set names otherwise). */
  ownerNames: readonly string[];
  observations: readonly ObservationIn[];
  /** ALL-TIME spend per owner per day (raw); the model filters by range. */
  spend: readonly SpendIn[];
  range: { from?: string; to?: string };
  /** YYYY-MM-DD, for a lifetime campaign's elapsed share. */
  today: string;
  /**
   * The owners that are live now (ad-set level: the ad sets the lists show
   * Active). Only they make up the current total; absent = every owner.
   */
  liveOwners?: ReadonlySet<string>;
}): BudgetModel {
  const { setup, range } = input;
  const byOwner = dedupe(input.observations);
  const inRange = (d: string) =>
    (!range.from || d >= range.from) && (!range.to || d <= range.to);

  const spendByOwnerDay = new Map<string, Map<string, number>>();
  /** Each owner's last day with real spend: its budget line ends there. */
  const lastSpendDay = new Map<string, string>();
  let firstSpendDay: string | null = null;
  for (const s of input.spend) {
    const m = spendByOwnerDay.get(s.ownerName) ?? new Map<string, number>();
    m.set(s.date, (m.get(s.date) ?? 0) + s.spend);
    spendByOwnerDay.set(s.ownerName, m);
    if (firstSpendDay === null || s.date < firstSpendDay) firstSpendDay = s.date;
    if (s.spend > 0 && s.date > (lastSpendDay.get(s.ownerName) ?? "")) lastSpendDay.set(s.ownerName, s.date);
  }

  const lifetime = setup.type === "lifetime";
  let elapsed: number | null = null;
  if (lifetime && setup.endDate && firstSpendDay) {
    const start = Date.parse(`${firstSpendDay}T00:00:00Z`);
    const end = Date.parse(`${setup.endDate}T00:00:00Z`);
    const now = Date.parse(`${input.today}T00:00:00Z`);
    elapsed = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 1;
  }

  const names = [...new Set([...input.ownerNames, ...byOwner.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  const owners: OwnerBudget[] = names.map((ownerName) => {
    const list = byOwner.get(ownerName) ?? [];
    const last = list[list.length - 1] ?? null;
    const days = spendByOwnerDay.get(ownerName) ?? new Map<string, number>();
    let spend = 0;
    let budget = 0;
    if (lifetime) {
      for (const v of days.values()) spend += v;
      budget = last?.amount ?? 0;
    } else {
      for (const [d, v] of days) {
        if (!inRange(d)) continue;
        const b = budgetOn(list, d);
        if (b === null) continue;
        spend += v;
        budget += b;
      }
    }
    return {
      ownerName,
      current: last?.amount ?? null,
      currentDate: last?.date ?? null,
      ...figure(spend, budget, lifetime ? elapsed : null),
    };
  });

  const tSpend = owners.reduce((s, o) => s + o.spend, 0);
  const tBudget = owners.reduce((s, o) => s + o.budget, 0);
  const live = input.liveOwners;
  const currents = owners.filter((o) => o.current !== null && (!live || live.has(o.ownerName)));
  const total = {
    ...figure(tSpend, tBudget, lifetime ? elapsed : null),
    current: currents.length ? currents.reduce((s, o) => s + (o.current ?? 0), 0) : null,
  };

  const daily: BudgetDay[] = [];
  if (range.from && range.to) {
    for (const d of daysBetween(range.from, range.to)) {
      let b: number | null = null;
      let s = 0;
      for (const name of names) {
        const ran = lastSpendDay.get(name);
        const carried = ran !== undefined && d <= ran ? budgetOn(byOwner.get(name) ?? [], d) : null;
        if (carried !== null) b = (b ?? 0) + carried;
        s += spendByOwnerDay.get(name)?.get(d) ?? 0;
      }
      daily.push({ date: d, budget: b, spend: s });
    }
  }

  const changes: BudgetChange[] = [];
  for (const [ownerName, list] of byOwner) {
    let prev: number | null = null;
    for (const o of list) {
      if (prev === null || o.amount !== prev) {
        changes.push({ date: o.date, ownerName, from: prev, to: o.amount, fileName: o.fileName });
      }
      prev = o.amount;
    }
  }
  changes.sort((a, b) => b.date.localeCompare(a.date) || a.ownerName.localeCompare(b.ownerName));

  const lastRecorded = owners.reduce<string | null>(
    (m, o) => (o.currentDate !== null && (m === null || o.currentDate > m) ? o.currentDate : m),
    null,
  );

  return {
    setup,
    level: setup.level,
    type: setup.type,
    owners,
    total,
    daily,
    changes,
    lastRecorded,
    elapsed,
  };
}
