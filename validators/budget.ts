import { z } from "zod";
import { platformEnum } from "@/lib/enums";
import {
  BUDGET_OBJECTIVES,
  PLAN_MODES,
  TARGET_ROAS_MAX,
  WEIGHT_MAX,
  WEIGHT_DECIMALS,
  WEIGHT_MIN,
  daysInMonth,
  mergeAllocationsToBuckets,
  monthKey,
  monthStartIso,
  type PlanMode,
} from "@/lib/budget";
import { REST_CHOICES } from "@/lib/budget-commit";
import { KEEP_MODES } from "@/lib/budget-edit";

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
 * Day-weight bounds — defined ONCE in `lib/budget.ts` (0 = a day off … 1000)
 * and re-exported here, so the wire schema, the writer and the reader agree.
 * There is no grid: the editor stores exactly what was typed.
 */
export { TARGET_ROAS_MAX, WEIGHT_MAX, WEIGHT_MIN };

/** SAR per day of an edited day-by-day month (index 0 = day 1). */
export const dayRevenueSchema = z
  .array(z.number().min(0).max(999_999_999_999))
  .max(31)
  .nullable();

/** Day numbers left for later (no plan, no verdict there). */
export const unplannedDaysSchema = z.array(z.number().int().min(1).max(31)).max(31);

/** One day-grain cell of a daily-mode plan. */
export const planDayCellSchema = z.object({
  day: z.number().int().min(1).max(31),
  platform: z.enum(platformEnum),
  objective: z.enum(BUDGET_OBJECTIVES),
  plannedSpend: z.number().min(0).max(99_999_999),
});

const planAllocationsSchema = z
  .array(
    z.object({
      platform: z.enum(platformEnum),
      objective: z.enum(BUDGET_OBJECTIVES),
      plannedSpend: z.number().min(0).max(99_999_999),
    }),
  )
  .max(platformEnum.length * BUDGET_OBJECTIVES.length);

const dayWeightsSchema = z
  .array(
    z.object({
      day: z.number().int().min(1).max(31),
      weight: z.number().min(WEIGHT_MIN).max(WEIGHT_MAX),
    }),
  )
  .max(31);

const EVERY_DAY_OFF = "Every day is off — leave at least one day on.";

/**
 * A day may be off (weight 0), but not the whole month: with every day at 0
 * the curve has nothing to divide and the plan would pace as nothing at all.
 * Judged at the decimals the save STORES (audit, 2026-12-06): 0.0000001 passed
 * as "on" here and was written as 0, an all-off month.
 */
function everyDayOff(month: string, weights: ReadonlyArray<{ day: number; weight: number }>) {
  const monthDays = daysInMonth(monthStartIso(month));
  const off = new Set(
    weights
      .filter((w) => Number(w.weight.toFixed(WEIGHT_DECIMALS)) === 0 && w.day <= monthDays)
      .map((w) => w.day),
  );
  return off.size >= monthDays;
}

/**
 * What the page had loaded when it started editing — the save answers with a
 * `conflict` when the month's plan has moved since, unless `overwrite` says
 * the planner has seen that and saves anyway. Absent = the caller doesn't track.
 */
const planBaseFields = {
  baseRevisionId: z.string().uuid().nullable().optional(),
  overwrite: z.boolean().optional(),
};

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
  allocations: planAllocationsSchema,
  plannedRevenueSar: z.number().min(0).max(999_999_999_999).nullable(),
  /** The reserve (USD) — carved OUT of the total, not added on top of it, and
   *  outside the pacing curve (the curve paces the ALLOCATED plan only). */
  reserveSpendUsd: z.number().min(0).max(99_999_999).default(0),
  /** Only overridden days travel; weight 1 rows are dropped before persisting. */
  dayWeights: dayWeightsSchema.default([]),
  mode: z.enum(PLAN_MODES).default("curve"),
  days: z
    .array(planDayCellSchema)
    .max(31 * platformEnum.length * BUDGET_OBJECTIVES.length)
    .default([]),
  /** Daily mode's revenue link; must be null in curve mode. */
  targetRoas: z.number().positive().max(TARGET_ROAS_MAX).nullable().default(null),
  /** Daily mode, edited in the planner: SAR per day. Wins over the ROAS. */
  dayRevenue: dayRevenueSchema.default(null),
  unplannedDays: unplannedDaysSchema.default([]),
}).superRefine((plan, ctx) => {
  if (plan.mode === "curve" && plan.days.length > 0) {
    ctx.addIssue({ code: "custom", message: "A curve-mode plan can't carry day cells." });
  }
  if (plan.mode === "curve" && plan.targetRoas !== null) {
    ctx.addIssue({ code: "custom", message: "A target ROAS is only for day-by-day plans." });
  }
  if (plan.mode === "curve" && plan.dayRevenue !== null) {
    ctx.addIssue({ code: "custom", message: "A target per day is only for day-by-day plans." });
  }
  if (plan.mode === "curve" && MONTH_KEY.test(plan.month) && everyDayOff(plan.month, plan.dayWeights)) {
    ctx.addIssue({ code: "custom", message: EVERY_DAY_OFF });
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
  /** The first day the move may change (1 = the whole month). */
  openFrom: z.number().int().min(1).max(31).default(1),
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
    ...planBaseFields,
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
      plan.unplannedDays.length === 0 &&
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

/**
 * The planner's save (`editBudgetMonth`): the money of the days the edit may
 * change. `openFrom` 1 = the whole month; later = the days before it stay, and
 * every amount here is for the days from it on. The reserve is the month's
 * either way — it has no days.
 */
export const editPlanSchema = z
  .object({
    month: z.string().regex(MONTH_KEY),
    openFrom: z.number().int().min(1).max(31).default(1),
    keep: z.enum(KEEP_MODES).default("planned"),
    allocations: planAllocationsSchema,
    plannedRevenueSar: z.number().min(0).max(999_999_999_999).nullable(),
    reserveSpendUsd: z.number().min(0).max(99_999_999).default(0),
    dayWeights: dayWeightsSchema.default([]),
    /** The curve was redrawn: every line follows it over the open days. */
    curveChanged: z.boolean().default(false),
    /** Open days left for later (the kept ones stay as stored). */
    unplannedDays: unplannedDaysSchema.default([]),
    note: planNoteSchema,
    /** The brand the page rendered under; the save refuses a moved one. */
    brand: z.string().optional(),
    ...planBaseFields,
  })
  .superRefine((edit, ctx) => {
    if (edit.openFrom === 1 && MONTH_KEY.test(edit.month) && everyDayOff(edit.month, edit.dayWeights)) {
      ctx.addIssue({ code: "custom", message: EVERY_DAY_OFF });
    }
  });

/** A plan longer than this is a mistake, not a commit. */
export const COMMIT_MAX_MONTHS = 6;

export const previewCommitSchema = z.object({ versionId: z.string().uuid(), brand: z.string().optional() });

/** Commit to Budget: the choice per month, and what the preview showed (the server refuses if either moved). */
export const commitPlanSchema = previewCommitSchema.extend({
  total: z.object({ spendUsd: z.number(), revenueSar: z.number() }),
  months: z
    .array(
      z.object({
        month: z.string().regex(MONTH_KEY),
        rest: z.enum(REST_CHOICES),
        baseRevisionId: z.string().uuid().nullable(),
      }),
    )
    .min(1)
    .max(COMMIT_MAX_MONTHS),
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
  dayRevenue: z.array(z.number()).nullable().default(null),
  unplannedDays: z.array(z.number()).default([]),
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
    dayRevenue: snapshot.mode === "daily" ? snapshot.dayRevenue : null,
    unplannedDays: snapshot.unplannedDays,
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
  dayRevenue?: number[] | null;
  unplannedDays?: number[];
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
    dayRevenue: plan.mode === "daily" ? (plan.dayRevenue ?? null) : null,
    unplannedDays: plan.unplannedDays ?? [],
  };
}

// ── Daily's view state ──────────────────────────────────────────────────────
// Remembered per user per brand (0049), never in the URL. The STORED KEY NAMES
// are the Tracker's (`board`, `rank`, `group`) and so are the values, so a
// choice made on an older page carries over. They dodge keys other pages own:
// `board` and `dayview` (not `view`, which the preference layer never persists
// and Library uses for grid/table), `rank` (not `order`, Campaigns' COLUMN order).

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

/** Daily's remembered view controls — an unknown value falls back to the default. */
export const dailyViewSchema = z.object({
  dayview: z.enum(DAILY_VIEWS).catch("calendar"),
  board: z.enum(PACING_BOARDS).catch("bars"),
  rank: z.enum(PACING_RANKS).catch("plan"),
  group: z.enum(PACING_GROUPS).catch("platform"),
});
