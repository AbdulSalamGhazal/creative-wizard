/**
 * Budgets in an ads upload (2026-12) — Stage 3's budget check, pure.
 *
 * Every campaign the file carries must have a budget setup, and the file must
 * carry the budget its setup names: the campaign's own (`campaign_budget`)
 * under a campaign-level budget, the ad set's (`adset_budget`) otherwise. A
 * budget is recorded ONCE per owner — the campaign, or the ad-set NAME inside
 * it, so Meta's IG and FB rows of one ad set are one owner — and on ONE date:
 * the file's last, because an export states the budget as of the moment it
 * was exported, whatever range it covers. The contract is in
 * docs/decisions/campaigns.md ("Budgets").
 */
import { isEmptyMarker, parseNumber } from "@/csv/numeric";
import { toUsd, type UploadCurrency } from "@/csv/currency";
import type { ValidationError } from "@/csv/errors";
import { FIELD_META } from "@/csv/platforms/types";
import { parentKey, parentOfBuiltName, type AdNetwork } from "@/lib/campaign";
import {
  budgetFieldFor,
  budgetOwnerName,
  type BudgetLevel,
} from "@/lib/campaign-budget";

/** One accepted row, as far as budgets care. */
export interface BudgetRowInput {
  rowNumber: number;
  /** The BUILT ad-set name (`Campaign ➤ Ad set (IG)`). */
  campaignName: string;
  date: string;
  spend: number;
  /** Raw, trimmed cells; undefined when the file has no such column. */
  adsetBudget: string | undefined;
  campaignBudget: string | undefined;
  /** The row's currency (csv/currency.ts); a budget is recorded in USD.
   *  Omitted = USD. `spend` above is already USD. */
  currency?: UploadCurrency;
}

/** A budget the commit will record. */
export interface BudgetObservationDraft {
  network: AdNetwork;
  /** The campaign's name (the level above the ad set). */
  campaign: string;
  /** null = the campaign's own budget (level `campaign`). */
  adsetName: string | null;
  level: BudgetLevel;
  date: string;
  amount: number;
}

/** The setup of every registered campaign, keyed `parentKey(network, name)`.
 *  `null` = registered, but no budget setup yet. */
export type BudgetLevels = Map<string, BudgetLevel | null>;

const SEP = "\u0001";

export function readBudgets(
  rows: readonly BudgetRowInput[],
  platform: string,
  levels: BudgetLevels,
  /** The brand's USD→SAR rate, for a row whose currency is SAR. */
  sarPerUsd: number,
): { errors: ValidationError[]; observations: BudgetObservationDraft[] } {
  const errors: ValidationError[] = [];
  const notSetUp = new Map<string, { network: AdNetwork; name: string; rows: number[] }>();
  const missingColumn = new Map<"adset_budget" | "campaign_budget", Set<string>>();
  interface Owner {
    network: AdNetwork;
    campaign: string;
    adsetName: string | null;
    level: BudgetLevel;
    /** amount → the rows that said it */
    amounts: Map<number, number[]>;
    dates: Set<string>;
    shown: string;
  }
  const owners = new Map<string, Owner>();
  let lastDate = "";

  for (const r of rows) {
    if (r.date > lastDate) lastDate = r.date;
    const parent = parentOfBuiltName(r.campaignName, platform);
    if (!parent) continue;
    const key = parentKey(parent.network, parent.campaign);
    if (!levels.has(key)) continue; // unregistered — already E061/E062
    const level = levels.get(key) ?? null;
    if (level === null) {
      const entry = notSetUp.get(key) ?? { network: parent.network, name: parent.campaign, rows: [] };
      entry.rows.push(r.rowNumber);
      notSetUp.set(key, entry);
      continue;
    }
    const field = budgetFieldFor(level);
    const raw = field === "campaign_budget" ? r.campaignBudget : r.adsetBudget;
    if (raw === undefined) {
      const names = missingColumn.get(field) ?? new Set<string>();
      names.add(parent.campaign);
      missingColumn.set(field, names);
      continue;
    }
    if (isEmptyMarker(raw)) {
      // A row that didn't spend may leave it blank — nothing was running.
      if (r.spend > 0) {
        errors.push({
          code: "E073",
          severity: "ERROR",
          message: `Row ${r.rowNumber}: ${FIELD_META[field].label.toLowerCase()} is blank for ad set \`'${r.campaignName}'\`, which spent. Every running ${level === "campaign" ? "campaign" : "ad set"} needs its budget in the file.`,
          row: r.rowNumber,
          field,
        });
      }
      continue;
    }
    const parsed = parseNumber(raw);
    const amount = parsed === null ? null : toUsd(parsed, r.currency ?? "USD", sarPerUsd);
    if (amount === null || amount < 0) {
      const cbo = level === "adset" && /campaign budget/i.test(raw);
      errors.push({
        code: "E074",
        severity: "ERROR",
        message: cbo
          ? `Row ${r.rowNumber}: \`'${raw}'\` — campaign \`'${parent.campaign}'\` runs on a campaign budget, but it's set up with a budget per ad set. Change its budget setup to Campaign.`
          : `Row ${r.rowNumber}: ${FIELD_META[field].label.toLowerCase()} \`'${raw}'\` is not a valid amount.`,
        row: r.rowNumber,
        field,
        value: raw,
      });
      continue;
    }
    const ownerName = budgetOwnerName(level, parent.adset);
    const okey = `${key}${SEP}${ownerName}`;
    const owner =
      owners.get(okey) ??
      ({
        network: parent.network,
        campaign: parent.campaign,
        adsetName: ownerName === "" ? null : ownerName,
        level,
        amounts: new Map(),
        dates: new Set(),
        shown: ownerName === "" ? parent.campaign : `${parent.campaign} › ${ownerName}`,
      } satisfies Owner);
    const list = owner.amounts.get(amount) ?? [];
    list.push(r.rowNumber);
    owner.amounts.set(amount, list);
    owner.dates.add(r.date);
    owners.set(okey, owner);
  }

  for (const c of notSetUp.values()) {
    errors.push({
      code: "E070",
      severity: "ERROR",
      message: `Campaign \`'${c.name}'\` has no budget setup (${c.rows.length} ${c.rows.length === 1 ? "row" : "rows"}). Set its budget on the campaign's page, then upload again.`,
      rows: c.rows,
      value: c.name,
      budgetSetup: { network: c.network, name: c.name },
    });
  }
  for (const [field, names] of missingColumn) {
    const list = [...names].sort();
    errors.push({
      code: "E072",
      severity: "ERROR",
      message: `The file has no ${FIELD_META[field].label.toLowerCase()} column, which ${list.length === 1 ? "campaign" : "campaigns"} ${list.map((n) => `\`'${n}'\``).join(", ")} ${list.length === 1 ? "needs" : "need"}. Add it to the export, or map its header in Configuration → CSV mapping.`,
      field,
    });
  }

  const observations: BudgetObservationDraft[] = [];
  for (const o of owners.values()) {
    if (o.amounts.size > 1) {
      const said = [...o.amounts]
        .map(([amount, rs]) => `${amount} (row${rs.length === 1 ? "" : "s"} ${rs.join(", ")})`)
        .join(" vs ");
      errors.push({
        code: "E071",
        severity: "ERROR",
        message: `\`'${o.shown}'\` shows two different budgets in this file: ${said}. One budget belongs to it on one day — fix the export.`,
        rows: [...o.amounts.values()].flat().sort((a, b) => a - b),
        value: o.shown,
      });
      continue;
    }
    // The file's LAST date only — an owner with no row on it wasn't running.
    if (!o.dates.has(lastDate)) continue;
    observations.push({
      network: o.network,
      campaign: o.campaign,
      adsetName: o.adsetName,
      level: o.level,
      date: lastDate,
      amount: [...o.amounts.keys()][0]!,
    });
  }
  observations.sort(
    (a, b) =>
      a.campaign.localeCompare(b.campaign) ||
      (a.adsetName ?? "").localeCompare(b.adsetName ?? ""),
  );
  return { errors, observations };
}
