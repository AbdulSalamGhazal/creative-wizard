import { z } from "zod";
import { platformEnum } from "@/lib/enums";
import { isValidIsoDate, round2 } from "@/lib/budget";
import { MONTH_KEY } from "@/validators/budget";
import { csvEnum } from "@/validators/shared";
import {
  COST_CURRENCIES,
  COST_FUNDINGS,
  COST_NO_PLATFORM,
  COST_STATUSES,
  RESERVE_SOURCE,
} from "@/lib/budget-costs";

/** Extra costs — input schemas and the stored jsonb shapes (lib/budget-costs.ts). */

/** A cost can be spread over at most a year of days. */
export const COST_MAX_DAYS = 366;
export const COST_NAME_MAX = 120;
export const COST_NOTE_MAX = 500;
const AMOUNT_MAX = 99_999_999;

const isoDate = z.string().refine(isValidIsoDate, "Pick a valid day.");
const amount = z.number().min(0).max(AMOUNT_MAX);

const costDaySchema = z.object({ date: isoDate, amount });
const platformPartSchema = z.object({ key: z.enum(platformEnum), amount });
const sourcePartSchema = z.object({
  key: z.enum([...platformEnum, RESERVE_SOURCE]),
  amount,
});

/** What the three jsonb columns hold — parsed on every read, so a hand-edited
 *  row fails to list rather than poisoning a total. */
export const extraCostPartsSchema = z.object({
  days: z.array(costDaySchema).min(1).max(COST_MAX_DAYS),
  platforms: z.array(platformPartSchema),
  sources: z.array(sourcePartSchema),
});

const sum = (rows: ReadonlyArray<{ amount: number }>) =>
  round2(rows.reduce((s, r) => s + r.amount, 0));

export const saveExtraCostSchema = z
  .object({
    /** Absent = a new cost. */
    id: z.string().uuid().optional(),
    /** The brand the page rendered under; the save refuses a moved one. */
    brand: z.string().optional(),
    name: z.string().trim().min(1, "Give the cost a name.").max(COST_NAME_MAX),
    note: z.string().trim().max(COST_NOTE_MAX).nullable().default(null),
    currency: z.enum(COST_CURRENCIES),
    funding: z.enum(COST_FUNDINGS),
    days: z
      .array(costDaySchema)
      .min(1, "Pick at least one day.")
      .max(COST_MAX_DAYS, "Spread it over a year at most."),
    platforms: z.array(platformPartSchema).default([]),
    sources: z.array(sourcePartSchema).default([]),
    /** `from_plan`: leave the days before today as planned. */
    keepPast: z.boolean().default(true),
    revenueSar: z.number().min(0).max(999_999_999_999).default(0),
    paid: amount.nullable().default(null),
  })
  .superRefine((cost, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const total = sum(cost.days);
    if (total <= 0) issue("Enter an amount.");
    if (new Set(cost.days.map((d) => d.date)).size !== cost.days.length) {
      issue("A day is listed twice.");
    }
    const unique = (rows: ReadonlyArray<{ key: string }>) =>
      new Set(rows.map((r) => r.key)).size === rows.length;
    if (!unique(cost.platforms)) issue("A platform is listed twice.");
    if (cost.platforms.length > 0 && Math.abs(sum(cost.platforms) - total) > 0.01) {
      issue("The platform split has to add up to the whole cost.");
    }
    if (cost.funding === "from_plan") {
      if (cost.sources.length === 0) issue("Choose what the money is taken from.");
      else if (!unique(cost.sources)) issue("A source is listed twice.");
      else if (Math.abs(sum(cost.sources) - total) > 0.01) {
        issue("What you take has to add up to the whole cost.");
      }
    }
  });
export type SaveExtraCostInput = z.input<typeof saveExtraCostSchema>;

/** Cancel, bring back or delete one cost. */
export const extraCostRefSchema = z.object({
  id: z.string().uuid(),
  brand: z.string().optional(),
});

/** What was really paid (null = back to "as planned"). */
export const extraCostPaidSchema = extraCostRefSchema.extend({ paid: amount.nullable() });

/** The Extra costs page's filters (`?coststatus=…`), every one optional. */
export const extraCostFiltersSchema = z.object({
  coststatus: csvEnum([...COST_STATUSES]),
  costplatforms: csvEnum([...platformEnum, COST_NO_PLATFORM]),
  costfunding: z.enum(COST_FUNDINGS).optional().catch(undefined),
  costmonth: z.string().regex(MONTH_KEY).optional().catch(undefined),
});
export type ExtraCostFilters = z.infer<typeof extraCostFiltersSchema>;
