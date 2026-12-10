import { z } from "zod";
import { platformEnum } from "@/lib/enums";
import { csvEnum } from "@/validators/shared";
import {
  BUDGET_OBJECTIVES,
  PLAN_MODES,
  WEIGHT_MAX,
  WEIGHT_DECIMALS,
  WEIGHT_MIN,
  clampRangeMonths,
  daysInMonth,
  isValidIsoDate,
  mergeAllocationsToBuckets,
  monthEndIso,
  monthKey,
  monthStartIso,
  type PlanMode,
} from "@/lib/budget";
import { RESULT_DIMENSIONS } from "@/lib/budget-results";

/**
 * Budget module input schemas. Spend is USD, revenue SAR (see lib/budget.ts for
 * the standing currency decisions). Allocations are keyed by Budget's OWN
 * objective buckets (`BUDGET_OBJECTIVES`), not the campaign vocabulary.
 */

/** `YYYY-MM` with a REAL month (01-12) — `2026-13` is not a month. */
export const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * The month a Budget page shows: the URL's `?month=` when it names a real
 * month, else the month `today` falls in. ONE resolver for every Budget
 * page (W3-7: each page hand-validated it).
 */
export function resolveBudgetMonth(raw: string | undefined, today: string): string {
  return raw && MONTH_KEY.test(raw) ? raw : monthKey(today);
}

/**
 * A range-based Budget page's window: an explicit valid
 * `from ≤ to` (clamped to `MAX_RANGE_MONTHS`), else the resolved month. A
 * hand-edited or stale URL degrades to the month rather than reaching the
 * database as a bad date literal.
 */
export function resolveBudgetRange(
  sp: { from?: string; to?: string; month?: string },
  today: string,
): { from: string; to: string; explicit: boolean } {
  if (isValidIsoDate(sp.from) && isValidIsoDate(sp.to) && sp.from <= sp.to) {
    return { ...clampRangeMonths(sp.from, sp.to), explicit: true };
  }
  const month = resolveBudgetMonth(sp.month, today);
  return { from: monthStartIso(month), to: monthEndIso(month), explicit: false };
}

/**
 * Day-weight bounds — defined ONCE in `lib/budget.ts` (0 = a day off … 1000)
 * and re-exported here, so the wire schema, the writer and the reader agree.
 * There is no grid: the editor stores exactly what was typed.
 */
export { WEIGHT_MAX, WEIGHT_MIN };

/** One day-grain cell of a daily-mode plan. */
export const planDayCellSchema = z.object({
  day: z.number().int().min(1).max(31),
  platform: z.enum(platformEnum),
  objective: z.enum(BUDGET_OBJECTIVES),
  plannedSpend: z.number().min(0).max(99_999_999),
});

/** Target ROAS bounds — SAR revenue per SAR of spend; 1000× is a fat finger. */
export const TARGET_ROAS_MAX = 1000;

/**
 * A month's whole plan — full-replace semantics (see replaceBudgetMonth).
 *
 * `mode` decides which half is the truth. `curve`: `allocations` + the day
 * weights, and `days` must be empty. `daily`: `days` (+ `targetRoas`), and
 * `allocations` is IGNORED — the writer derives it as the cells' sums, so a
 * client can never store allocations that disagree with its days.
 */
export const planSchema = z.object({
  month: z.string().regex(MONTH_KEY),
  allocations: z
    .array(
      z.object({
        platform: z.enum(platformEnum),
        objective: z.enum(BUDGET_OBJECTIVES),
        plannedSpend: z.number().min(0).max(99_999_999),
      }),
    )
    .max(platformEnum.length * BUDGET_OBJECTIVES.length),
  plannedRevenueSar: z.number().min(0).max(999_999_999_999).nullable(),
  /** The reserve (USD) — carved OUT of the total, not added on top of it, and
   *  outside the pacing curve (the curve paces the ALLOCATED plan only). */
  reserveSpendUsd: z.number().min(0).max(99_999_999).default(0),
  /** Only overridden days travel; weight 1 rows are dropped before persisting. */
  dayWeights: z
    .array(
      z.object({
        day: z.number().int().min(1).max(31),
        weight: z.number().min(WEIGHT_MIN).max(WEIGHT_MAX),
      }),
    )
    .max(31)
    .default([]),
  mode: z.enum(PLAN_MODES).default("curve"),
  days: z
    .array(planDayCellSchema)
    .max(31 * platformEnum.length * BUDGET_OBJECTIVES.length)
    .default([]),
  /** Daily mode's revenue link; must be null in curve mode. */
  targetRoas: z.number().positive().max(TARGET_ROAS_MAX).nullable().default(null),
}).superRefine((plan, ctx) => {
  if (plan.mode === "curve" && plan.days.length > 0) {
    ctx.addIssue({ code: "custom", message: "A curve-mode plan can't carry day cells." });
  }
  if (plan.mode === "curve" && plan.targetRoas !== null) {
    ctx.addIssue({ code: "custom", message: "A target ROAS is only for day-by-day plans." });
  }
  // A day may be off (weight 0), but not the whole month: with every day at 0
  // the curve has nothing to divide and the plan would pace as nothing at all.
  // Judged at the decimals the save STORES (audit, 2026-12-06): 0.0000001
  // passed as "on" here and was written as 0, an all-off month.
  if (plan.mode === "curve" && MONTH_KEY.test(plan.month)) {
    const monthDays = daysInMonth(monthStartIso(plan.month));
    const off = new Set(
      plan.dayWeights.filter((w) => Number(w.weight.toFixed(WEIGHT_DECIMALS)) === 0 && w.day <= monthDays).map((w) => w.day),
    );
    if (off.size >= monthDays) {
      ctx.addIssue({ code: "custom", message: "Every day is off — leave at least one day on." });
    }
  }
});


/** A one-line "what changed?" stored on the revision. Optional everywhere. */
export const planNoteSchema = z.string().trim().max(200).optional();

/**
 * A MOVE of planned money, posted from Today (`lib/budget-move.ts`): a source
 * (a platform or the reserve), a target platform and an amount. The server
 * applies it to the STORED plan — the page never sends the plan itself.
 */
export const movePlanMoneySchema = z.object({
  month: z.string().regex(MONTH_KEY),
  from: z.union([
    z.object({ kind: z.literal("reserve") }),
    z.object({ kind: z.literal("platform"), platform: z.enum(platformEnum) }),
  ]),
  to: z.enum(platformEnum),
  amount: z.number().positive().finite(),
  note: planNoteSchema,
  /** The brand the page rendered under; the save refuses a moved one. */
  brand: z.string().optional(),
});

/**
 * Where a save came from. The CSV upload is NOT a second writer — it goes
 * through `saveBudgetMonth` like the editor does, so it gets the same
 * `planSchema` validation, the same revision snapshot and the same audit row.
 * This field is the one thing that differs: it becomes the audit meta's `op`,
 * so the trail can still tell a typed plan from an uploaded one.
 *
 * `delete` (2026-09) is the Plan tab's Delete plan: an EMPTY full-replace
 * through the same writer — never a parallel DELETE — so it leaves a revision
 * like every other write and the removed plan stays restorable.
 */
export const planSourceSchema = z.enum(["editor", "upload", "delete"]).default("editor");

/**
 * Save = a plan plus the optional note that explains it, and where it came
 * from. The source PINS the mode: the editor writes curve plans, the upload
 * writes daily ones — so neither door can quietly open the other's mode.
 */
export const savePlanSchema = planSchema.and(
  z.object({
    note: planNoteSchema,
    source: planSourceSchema,
    /** The brand the page rendered under; the save refuses a moved one. */
    brand: z.string().optional(),
  }),
).superRefine((plan, ctx) => {
  if (plan.source === "delete") {
    // A delete carries NOTHING: the writer's empty full-replace is the whole
    // operation, so "delete" can't be used to smuggle a plan past the guards.
    const empty =
      plan.mode === "curve" &&
      plan.allocations.length === 0 &&
      plan.days.length === 0 &&
      plan.plannedRevenueSar === null &&
      plan.reserveSpendUsd === 0 &&
      plan.dayWeights.length === 0 &&
      plan.targetRoas === null;
    if (!empty) ctx.addIssue({ code: "custom", message: "A delete must be an empty plan." });
    return;
  }
  const expected: PlanMode = plan.source === "upload" ? "daily" : "curve";
  if (plan.mode !== expected) {
    ctx.addIssue({
      code: "custom",
      message:
        plan.source === "upload"
          ? "An uploaded plan is a day-by-day plan."
          : "The editor saves curve plans — upload a sheet to plan day by day.",
    });
  }
});

/** Collapse a daily month back to editor planning (see convertPlanToCurve). */
export const convertPlanSchema = z.object({
  month: z.string().regex(MONTH_KEY),
  note: planNoteSchema,
  /** The brand the page rendered under; the write refuses a moved one. */
  brand: z.string().optional(),
});

/** Copy a plan from ANY month that has one (not just the previous month). */
export const copyPlanSchema = z
  .object({
    month: z.string().regex(MONTH_KEY),
    from: z.string().regex(MONTH_KEY),
    brand: z.string().optional(),
  })
  .refine((v) => v.from !== v.month, {
    message: "Pick a different month to copy from.",
  });

export const restoreRevisionSchema = z.object({
  revisionId: z.string().uuid(),
  brand: z.string().optional(),
});

/**
 * The stored shape of a plan revision's `snapshot` jsonb. Deliberately
 * STRUCTURAL only — platform/objective are plain strings here so that an old
 * snapshot carrying a retired objective still PARSES, and then fails loudly at
 * `planSchema` when someone tries to restore it (rather than being silently
 * dropped, or half-applied).
 */
export const storedSnapshotSchema = z.object({
  allocations: z
    .array(
      z.object({
        platform: z.string(),
        objective: z.string(),
        plannedSpend: z.number(),
      }),
    )
    .default([]),
  plannedRevenueSar: z.number().nullable().default(null),
  reserveSpendUsd: z.number().default(0),
  /** `{ "15": 2 }` — only overridden days, same convention as the table. */
  dayWeights: z.record(z.string(), z.number()).default({}),
  /**
   * Plan mode (2026-09). Absent on every snapshot written before modes
   * existed — those were all curve plans, so the default IS the truth.
   */
  mode: z.enum(PLAN_MODES).default("curve"),
  /** Daily mode's cells; structural (strings) for the same reason as above. */
  days: z
    .array(
      z.object({
        day: z.number(),
        platform: z.string(),
        objective: z.string(),
        plannedSpend: z.number(),
      }),
    )
    .default([]),
  targetRoas: z.number().nullable().default(null),
});

export type BudgetPlanSnapshot = z.infer<typeof storedSnapshotSchema>;

/**
 * The snapshot re-shaped as a `planSchema` input, for validation + restore.
 *
 * Allocations are folded onto Budget's objective buckets on the way through: a
 * snapshot taken before the 2026-09 bucket change carries campaign objectives
 * (Sales, Prospecting, …), and restoring one must bring the money back as
 * "Other" rather than failing validation. Rows that collapse together are
 * SUMMED, so the restored month's planned total matches the snapshot's.
 */
export function snapshotToPlanInput(
  snapshot: BudgetPlanSnapshot,
  month: string,
): unknown {
  return {
    month,
    allocations: mergeAllocationsToBuckets(snapshot.allocations),
    plannedRevenueSar: snapshot.plannedRevenueSar,
    reserveSpendUsd: snapshot.reserveSpendUsd,
    dayWeights: Object.entries(snapshot.dayWeights).map(([day, weight]) => ({
      day: Number(day),
      weight,
    })),
    // The mode travels with the snapshot, so a restore re-applies the plan
    // the way it was planned.
    mode: snapshot.mode,
    days: snapshot.days,
    targetRoas: snapshot.mode === "daily" ? snapshot.targetRoas : null,
  };
}

/**
 * The plan as it stands after a write — what gets stored on the revision. Takes
 * the shape `replaceBudgetMonth` is given (day weights keyed by day), so the
 * snapshot and the rows written in the same transaction can't disagree.
 */
export function planInputToSnapshot(plan: {
  allocations: Array<{ platform: string; objective: string; plannedSpend: number }>;
  plannedRevenueSar: number | null;
  reserveSpendUsd?: number;
  dayWeights?: Record<number | string, number>;
  mode?: PlanMode;
  days?: Array<{ day: number; platform: string; objective: string; plannedSpend: number }>;
  targetRoas?: number | null;
}): BudgetPlanSnapshot {
  return {
    allocations: plan.allocations.map((a) => ({
      platform: a.platform,
      objective: a.objective,
      plannedSpend: a.plannedSpend,
    })),
    plannedRevenueSar: plan.plannedRevenueSar,
    reserveSpendUsd: plan.reserveSpendUsd ?? 0,
    dayWeights: Object.fromEntries(
      Object.entries(plan.dayWeights ?? {})
        .filter(([, w]) => w !== 1)
        .map(([day, w]) => [String(day), w]),
    ),
    mode: plan.mode ?? "curve",
    days: (plan.days ?? []).map((d) => ({
      day: d.day,
      platform: d.platform,
      objective: d.objective,
      plannedSpend: d.plannedSpend,
    })),
    targetRoas: plan.mode === "daily" ? (plan.targetRoas ?? null) : null,
  };
}

// ── Pacing view state (2026-10; the Tracker's controls merged in 2026-10-19) ──
// Everything here is REMEMBERED per user per brand (0049, FilterShell
// persistKeys) and OPT-IN — the bare page reads without a decision. The STORED
// KEY NAMES are the Tracker's (`board`, `rank`, `group`, `buckets`, `offpace`)
// and its values (`bars` | `table`), so a choice remembered on the old page
// carries over; only the constants were renamed with the merge. The names
// dodge keys other pages own: `buckets` (not `objectives` — Campaigns'
// vocabulary is a different axis), `board` (not `view`, which the preference
// layer never persists and Library uses for grid/table), `rank` (not `order`,
// Campaigns' COLUMN order), `split` (not `group`, the board's table grouping)
// and `shape` (not `view`).

/** The board's two readings of the same rows: the bars, or a table. */
export const PACING_BOARDS = ["bars", "table"] as const;
export type PacingBoard = (typeof PACING_BOARDS)[number];

/** Row order on the board. `plan` is the default: predictable beats dramatic. */
export const PACING_RANKS = ["plan", "offpace"] as const;
export type PacingRank = (typeof PACING_RANKS)[number];

/**
 * How the board's TABLE groups the same rows: platform → its buckets (the
 * default), or objective → its platforms — the allocation check's reading.
 * Only the table has a grouping; the bars are always per platform.
 */
export const PACING_GROUPS = ["platform", "objective"] as const;
export type PacingGroup = (typeof PACING_GROUPS)[number];

/** Budget → Daily's three views of the same day cells (remembered as `dayview`). */
export const DAILY_VIEWS = ["calendar", "bars", "table"] as const;
export type DailyView = (typeof DAILY_VIEWS)[number];

/** How the chart series and the period table blocks are split: not at all,
 *  per platform, or per objective bucket. A platform split LOCKS the metric
 *  to Spend — revenue has no platform attribution anywhere in Budget. */
export const PACING_SPLITS = ["none", "platform", "objective"] as const;
export type PacingSplit = (typeof PACING_SPLITS)[number];

/** The chart's shape: running totals, per-period amounts, or per-period
 *  actual − plan around zero (not available for ROAS). */
export const PACING_SHAPES = ["cumulative", "period", "deviation"] as const;
export type PacingShape = (typeof PACING_SHAPES)[number];

/** Budget → Review's two views of the months (remembered as `reviewview`). */
export const REVIEW_VIEWS = ["scorecard", "table"] as const;
export type ReviewView = (typeof REVIEW_VIEWS)[number];
/** How many months Review looks back over. */
export const REVIEW_SPANS = ["6", "12", "24"] as const;
export type ReviewSpan = (typeof REVIEW_SPANS)[number];

/** Analysis's two lenses: is the money going out on plan, and what did it buy. */
export const ANALYSIS_LENSES = ["pacing", "results"] as const;
export type AnalysisLens = (typeof ANALYSIS_LENSES)[number];

/** The results lens's cut (`lib/budget-results.ts` owns the list). */
export const RESULT_BYS = RESULT_DIMENSIONS;

export const pacingViewSchema = z.object({
  lens: z.enum(ANALYSIS_LENSES).catch("pacing"),
  by: z.enum(RESULT_BYS).catch("platform"),
  split: z.enum(PACING_SPLITS).catch("none"),
  shape: z.enum(PACING_SHAPES).catch("cumulative"),
  /** The board's tier-2 bucket slice. */
  buckets: csvEnum([...BUDGET_OBJECTIVES]),
  /** "Off-pace only": hide rows whose |deviation| is under the warn threshold
   *  — including the ones with no verdict at all. */
  offpace: z
    .string()
    .optional()
    .transform((s) => s === "1"),
  board: z.enum(PACING_BOARDS).catch("bars"),
  rank: z.enum(PACING_RANKS).catch("plan"),
  group: z.enum(PACING_GROUPS).catch("platform"),
});
export type PacingViewInput = z.infer<typeof pacingViewSchema>;
