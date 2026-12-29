"use client";

import { useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowRightLeft,
  ChevronRight,
  CopyPlus,
  Download,
  MoreHorizontal,
  Trash2,
  Upload,
  Pencil,
  Scale,
  Split,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { displayValueFontSize } from "@/components/overview/metric-card";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { InfoTip } from "@/components/ui/info-tip";
import { Explain, ExplainSign } from "@/components/explain/explain";
import type { ExplainKey, ExplainStep } from "@/lib/explain/catalog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PlatformLogo, PlatformName } from "@/components/platform/platform-logo";
import { ALL_PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL, onFill } from "@/lib/palette";
import {
  int,
  intCompact,
  monthDay,
  pct1,
  plural,
  roas as fmtRoas,
  sar,
  usd,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BUDGET_OBJECTIVES,
  MUTED_TONE,
  buildPlanSeries,
  monthEndIso,
  planSeriesSourceOf,
  allocatableFromTotal,
  amountsFromShares,
  budgetComboKey,
  daysInMonth,
  distributePlatformsEvenly,
  distributeShareEvenly,
  monthLabel,
  moveMoney,
  normalizeShares,
  planGateProblems,
  monthStartIso,
  reserveUsed,
  spendInDisplayCurrency,
  pctShare,
  prevMonthKey,
  roasThroughRate,
  round2,
  sendRemainderToReserve,
  shareFromAmount,
  shareRemainder,
  sharesComplete,
  sharesFromStoredPlan,
  splitTotalByShares,
  toBudgetObjective,
  validateWeight,
  type BudgetObjective,
  WEIGHT_MAX,
  WEIGHT_MIN,
} from "@/lib/budget";
import {
  saveBudgetMonth,
  copyBudgetFromMonth,
  editBudgetMonth,
  type BudgetActionResult,
  type PlanConflict,
} from "@/app/actions/budget";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type { BudgetMonthData, PlanRevisionSummary } from "@/db/queries/budget";
import {
  BEHIND_STRONG,
  BudgetMonthBar,
  CARD_TITLE,
  CurrencyToggle,
  FactTile,
  PaceBar,
  UnitInput,
  formatSpend,
  platformAnchorId,
  platformLabel,
  useBudgetCurrency,
  useFieldFlow,
} from "@/components/budget/budget-shared";
import { BudgetPlanRevisions } from "@/components/budget/budget-plan-revisions";
import {
  BudgetPlanUpload,
  downloadPlanSheet,
  type UploadedPlan,
} from "@/components/budget/budget-plan-upload";
import { ExtraCostsPanel } from "@/components/budget/extra-costs-panel";
import { PlanConflictDialog } from "@/components/budget/plan-conflict-dialog";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import {
  openDayFor,
  rebaseOpen,
  splitPlanAt,
  weightsOfPlan,
  type KeepMode,
  type OpenAmount,
  type SpentCells,
} from "@/lib/budget-edit";
import { PLAN_SOURCE, RESERVE_SOURCE, buildCostSeries, costLinesBySource, exact, netPlanOf, type CostablePlan, type SourceCostLine } from "@/lib/budget-costs";
import type { CostWindow, ExtraCostRow } from "@/db/queries/budget-costs";
import { EmptyState } from "@/components/ui/empty-state";
import { Callout } from "@/components/ui/callout";
import { panelClass } from "@/components/ui/panel";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes-guard";
import { CURVE_TITLE, PlanCurveEditor } from "@/components/budget/plan-curve-editor";
import type { PastFigures, PastResults, PastWindow } from "@/lib/budget-past-results";

/** An objective's share of its platform colour, in BUDGET_OBJECTIVES order. */
const OBJECTIVE_SHADE = [100, 60, 35, 20] as const;
const NOTE_MAX = 200;

const numeric = (raw: string) => raw.replace(/[^0-9.]/g, "");
const parse = (raw: string | undefined) => {
  const n = Number(raw ?? "");
  return Number.isFinite(n) ? n : 0;
};

/**
 * The editor's draft: shares are primary, amounts are derived from them. Since
 * 2026-10-17 the RESERVE IS ONE OF THE SHARES — "the reserve should be within
 * the percentages" — so the first level is reserve + platforms = 100% of the
 * total, and the reserve's USD figure is derived like any platform's.
 */
interface Draft {
  /** Total spend budget, USD — the number everything else is a share of. */
  total: string;
  /** The reserve's share of the TOTAL, as typed. Held back, not paced. */
  reserveShare: string;
  revenue: string;
  /** platform → share of the TOTAL, as typed. */
  platformShares: Record<string, string>;
  /** `platform|objective` → share of THAT platform's amount. */
  objectiveShares: Record<string, string>;
}

/** Draft, day weights and the days left for later as one comparable string (the dirty check). */
function draftKey(draft: Draft, weights: Record<number, number>, unplanned: readonly number[]): string {
  return JSON.stringify([draft, weights, [...unplanned].sort((a, b) => a - b)]);
}

const emptyDraft: Draft = {
  total: "",
  reserveShare: "",
  revenue: "",
  platformShares: {},
  objectiveShares: {},
};

/** What the draft was loaded with: which days are kept, and as what. */
interface Keep {
  /** The first day this edit may change; 1 = the whole month. */
  openFrom: number;
  mode: KeepMode;
}
const WHOLE_MONTH: Keep = { openFrom: 1, mode: "planned" };

/** Amounts → the cascade's shares, exact to the cent on the way back. */
function draftFrom(
  open: ReadonlyArray<OpenAmount>,
  reserve: number,
  revenueSar: number | null,
): Draft {
  const stored = sharesFromStoredPlan(open, reserve);
  return {
    total: stored.total > 0 ? String(stored.total) : "",
    reserveShare: stored.reserveShare > 0 ? String(stored.reserveShare) : "",
    revenue: revenueSar === null ? "" : String(revenueSar),
    platformShares: Object.fromEntries(
      Object.entries(stored.platformShares).map(([p, share]) => [p, String(share)]),
    ),
    objectiveShares: Object.fromEntries(
      Object.entries(stored.objectiveShares).map(([k, share]) => [k, String(share)]),
    ),
  };
}

/** The reserve's shareCell key — it sits beside the platforms' `p:<key>`. */
const RESERVE_KEY = "reserve";

/**
 * The Plan page body — a PURE PLANNING surface, edited TOP-DOWN (2026-09).
 *
 * Edit mode is a cascade: a total spend budget and a revenue target, then
 * percentage shares OF THE TOTAL — the reserve first (money deliberately not
 * decided yet, held back and never paced), then each platform — and inside a
 * platform, each objective's share of it. Percentages are the primary input
 * and the dollar amounts are derived from them cents-exactly, which is what
 * makes "change the total" a clean rescale: every share holds (the reserve's
 * too), every amount follows.
 *
 * Save is blocked until the shares add to 100% at both levels — at the one
 * decimal the inputs show (`SHARE_EPSILON`), so a split every counter reads as
 * "100.0% of 100%" saves (2026-11-07). Money you don't want to commit belongs
 * in the reserve, not in a gap, and "Send the rest to reserve" does exactly
 * that in one click. Moving money out of the
 * reserve later is a separate, explicit operation that leaves every other
 * platform's dollars alone.
 *
 * View mode is a VISUAL read of the plan (2026-10): the targets beside the
 * reserve and the extra costs, the split as a composition bar (platforms in
 * their colours, the reserve as a dashed outline) over one row per platform
 * with its stages, the plan curve (one line while every day is equal), and the
 * plan's revisions.
 *
 * A RUNNING month (2026-12-24): the planner chooses, per edit, whether past
 * days are KEPT — as planned, or as what was really spent. Kept, every amount
 * in the cascade is for the days left and the month's total is shown beside
 * it; off, the whole month re-spreads. Changing that choice holds the MONTH's
 * amounts (`rebaseOpen`). The save posts the open days only: the server takes
 * the kept ones from the stored plan (`editBudgetMonth`), and answers with a
 * conflict when a colleague saved the month in between.
 *
 * The editor edits the plan as STORED. What extra costs take from it is
 * carved out when it is read (`netPlanOf`), so it is said beside a platform,
 * never subtracted from the number being typed.
 */
export function BudgetPlanEditor({
  month,
  today,
  data,
  plannedMonths,
  seedMonth,
  revisions,
  firstRevision,
  costs,
  costMonths,
  spent,
  past,
  me,
  canManage,
  brand,
}: {
  month: string; // YYYY-MM
  today: string; // ISO date
  data: BudgetMonthData;
  /** Months that already have a plan — the Copy dialog's options. */
  plannedMonths: string[];
  /**
   * The most recent planned month BEFORE this one — the empty state's "Copy
   * <month>'s plan". A month NAME only: the plan itself is fetched by the copy,
   * server side.
   */
  seedMonth: string | null;
  revisions: PlanRevisionSummary[];
  /** The month's first plan, marked in its history. */
  firstRevision: PlanRevisionSummary | null;
  /** The month's extra costs, cancelled ones included. */
  costs: ExtraCostRow[];
  /** What the planned months still hold, for the cost form. */
  costMonths: CostWindow;
  /** The running month's real spend per day; null for any other month. */
  spent: SpentCells | null;
  /** What each platform reported lately, beside its share while editing; null when nobody can edit. */
  past: Record<PastWindow, PastResults> | null;
  /** Whoever is editing, for the unsaved line of the history. */
  me: { name: string; avatarUrl: string | null } | null;
  canManage: boolean;
  /** The brand this page rendered under — every save is pinned to it. */
  brand: string;
}) {
  const [isPending, setIsPending] = useState(false);

  const [currency, pickCurrency] = useBudgetCurrency();
  const rate = data.usdToSarRate;
  const fmtSpend = (usdAmount: number) => formatSpend(usdAmount, currency, rate);

  const totalDays = daysInMonth(monthStartIso(month));

  // ── Edit state ─────────────────────────────────────────────────────────────
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [weightsDraft, setWeightsDraft] = useState<Record<number, number>>({});
  /** Days left for later, over the whole month. */
  const [laterDraft, setLaterDraft] = useState<number[]>([]);
  const [note, setNote] = useState("");
  /** The draft as it was loaded, to tell an untouched edit from a changed one
   *  (UnsavedChangesGuard, R-013). */
  const [baseline, setBaseline] = useState<string | null>(null);
  /** The share cell being typed in — raw text, so a keystroke isn't reformatted
   *  out from under the caret by the recomputed value. */
  const [shareEdit, setShareEdit] = useState<{ key: string; raw: string } | null>(null);
  /** Platforms whose stages are open for editing. */
  const [openPlatforms, setOpenPlatforms] = useState<string[]>([]);
  const [pastWindow, setPastWindow] = useState<PastWindow>("month");
  const [totalFocused, setTotalFocused] = useState(false);
  /** The funnel stages under each platform, in view mode. Off until asked for. */
  const [showStages, setShowStages] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [copyFrom, setCopyFrom] = useState<string>("");
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveAmount, setMoveAmount] = useState("");
  const [movePlatform, setMovePlatform] = useState<string>(ALL_PLATFORMS[0]);
  /** "reserve" · "new" · a platform key. */
  const [moveFrom, setMoveFrom] = useState<string>("reserve");
  const [keep, setKeep] = useState<Keep>(WHOLE_MONTH);
  /** The amounts the last switch of kept days started from (`changeKeep`). */
  const [keepAnchor, setKeepAnchor] = useState<{
    open: ReadonlyArray<OpenAmount>;
    kept: ReadonlyArray<OpenAmount>;
    key: string;
  } | null>(null);
  /** The curve as this edit opened it — a difference means it was redrawn. */
  const [loadedWeights, setLoadedWeights] = useState<Record<number, number>>({});
  /** A colleague's save this page hadn't seen, and what "Save mine" repeats. */
  const [clash, setClash] = useState<{
    conflict: PlanConflict;
    again: () => Promise<boolean>;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteNote, setDeleteNote] = useState("");
  /** The upload dialog is controlled, and REMOUNTED per opening (`key`) so
   *  its draft always starts from the month as it stands. */
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadKey, setUploadKey] = useState(0);
  const openUpload = () => {
    setUploadKey((k) => k + 1);
    setUploadOpen(true);
  };

  const isDaily = data.planMode === "daily";
  const source = useMemo(() => planSeriesSourceOf(data, month), [data, month]);
  const dayAmounts = useMemo(() => buildPlanSeries(source).spendDays(), [source]);
  /** Today, when the month is running past its first day: the days before it can be kept. */
  const todayDay = openDayFor(month, today);
  const dayIso = (day: number) => `${month}-${String(day).padStart(2, "0")}`;
  const splitFor = (k: Keep) => splitPlanAt(source, k.openFrom, k.mode, spent ?? undefined);
  const kept = useMemo(
    () => splitPlanAt(source, keep.openFrom, keep.mode, spent ?? undefined),
    [source, keep, spent],
  );
  const keepsDays = keep.openFrom > 1;
  /** The plan as this page loaded it — what the history and a conflict compare with. */
  const loadedPlan = useMemo(
    () => ({
      allocations: data.allocations.map((a) => ({
        platform: a.platform,
        objective: a.objective,
        plannedSpend: a.plannedSpend,
      })),
      plannedRevenueSar: data.plannedRevenueSar,
      reserveSpendUsd: data.reserveSpendUsd,
      dayWeights: data.dayWeightOverrides,
      mode: data.planMode,
      days: data.planDays,
      targetRoas: data.targetRoas,
      dayRevenue: data.dayRevenue,
      unplannedDays: data.unplannedDays,
    }),
    [data],
  );
  const baseRevisionId = revisions[0]?.id ?? null;

  // Phone + keyboard flow for every numeric field in the cascade (useFieldFlow).
  const { formRef, fieldProps } = useFieldFlow();
  const totalRef = useRef<HTMLInputElement>(null);

  /** The curve this edit starts from, within what a save accepts. */
  const curveFrom = (openFrom: number): Record<number, number> =>
    Object.fromEntries(
      Object.entries(weightsOfPlan(source, openFrom)).map(([day, w]) => [
        Number(day),
        Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, w)),
      ]),
    );

  /**
   * Rebuild the cascade from what's stored (`draftFrom`): the total is the open
   * days' money plus the reserve, and every share is its amount over its
   * parent at full precision, so deriving straight back gives the same cents.
   * A running month opens with its past days kept.
   */
  const startEditing = () => {
    const next: Keep =
      todayDay !== null && storedAllocated > 0
        ? { openFrom: todayDay, mode: "planned" }
        : WHOLE_MONTH;
    const at = splitFor(next);
    const nextDraft = draftFrom(at.openAllocations, data.reserveSpendUsd, at.openRevenueSar);
    const nextWeights = curveFrom(next.openFrom);
    setKeep(next);
    setKeepAnchor(null);
    setDraft(nextDraft);
    setWeightsDraft(nextWeights);
    setLoadedWeights(nextWeights);
    setLaterDraft(data.unplannedDays);
    setBaseline(draftKey(nextDraft, nextWeights, data.unplannedDays));
    setNote("");
    setShareEdit(null);
    // The first planned platform opens on its stages, so the second level is
    // seen without hunting for it; the rest open on a click.
    const first = ALL_PLATFORMS.find((p) => nextDraft.platformShares[p] !== undefined);
    setOpenPlatforms(first ? [first] : []);
    setEditing(true);
  };
  const stopEditing = () => {
    setBaseline(null);
    setEditing(false);
    setDraft(emptyDraft);
    setKeep(WHOLE_MONTH);
    setWeightsDraft({});
    setLaterDraft([]);
    setLoadedWeights({});
    setNote("");
    setShareEdit(null);
  };

  // ── Derivation ─────────────────────────────────────────────────────────────
  const total = round2(parse(draft.total));
  const reserveShareValue = parse(draft.reserveShare);

  /** Platforms carrying a share — the ones the cascade is actually planning. */
  const activePlatforms: string[] = useMemo(
    () =>
      ALL_PLATFORMS.filter(
        (p) => draft.platformShares[p] !== undefined && draft.platformShares[p] !== "",
      ),
    [draft.platformShares],
  );

  const platformShareList = activePlatforms.map((p) => parse(draft.platformShares[p]));
  // ONE split of the total: the reserve and the platforms are rounded together.
  const split = splitTotalByShares(total, reserveShareValue, platformShareList);
  const reserve = split.reserve;
  const platformAmounts = split.platforms;
  const allocatable = allocatableFromTotal(total, reserve);
  /** The first level as a whole — what the header counter and the gate judge. */
  const totalShareList = [reserveShareValue, ...platformShareList];
  const totalShareSum = totalShareList.reduce((s, v) => s + v, 0);
  const totalSharesOk = sharesComplete(totalShareList);
  const amountOf = (platform: string) =>
    platformAmounts[activePlatforms.indexOf(platform)] ?? 0;
  /**
   * Revenue target ÷ (ALLOCATED spend × rate): the reserve is not expected to
   * be spent, so the ROAS the plan implies is over what is — exactly how
   * Daily's `roasFigures` derives its target, so the two pages agree.
   */
  const draftRevenue = parse(draft.revenue);
  const impliedRoas =
    draftRevenue + kept.keptRevenueSar > 0 && allocatable + kept.kept > 0
      ? roasThroughRate(draftRevenue + kept.keptRevenueSar, allocatable + kept.kept, rate)
      : null;

  const objectiveSharesOf = (platform: string) =>
    BUDGET_OBJECTIVES.map((o) => parse(draft.objectiveShares[budgetComboKey(platform, o)]));
  const objectiveAmountsOf = (platform: string) =>
    amountsFromShares(amountOf(platform), objectiveSharesOf(platform));

  /** The draft as the open days' platform × stage amounts. */
  const openAmounts = (): Array<{
    platform: string;
    objective: BudgetObjective;
    plannedSpend: number;
  }> =>
    activePlatforms.flatMap((platform) => {
      const amounts = objectiveAmountsOf(platform);
      return BUDGET_OBJECTIVES.flatMap((objective, i) => {
        const plannedSpend = amounts[i] ?? 0;
        return plannedSpend > 0 ? [{ platform, objective, plannedSpend }] : [];
      });
    });
  const curveChanged = JSON.stringify(weightsDraft) !== JSON.stringify(loadedWeights);

  // The MONTH, when some of its days are kept.
  const monthRevenue = draftRevenue + kept.keptRevenueSar;
  const monthTotal = round2(total + kept.kept);

  /**
   * Keep other days, or keep them differently. The month's amounts hold and
   * the open days take what the kept ones leave; a redrawn curve stays on the
   * days that are open either way.
   */
  const changeKeep = (next: Keep) => {
    const wasDirty = dirty;
    const after = splitFor(next);
    // Nothing typed since the last switch: start again from the same amounts,
    // so going there and back lands exactly where it began.
    const from =
      keepAnchor?.key === draftKey(draft, weightsDraft, laterDraft)
        ? keepAnchor
        : { open: openAmounts(), kept: kept.keptAllocations };
    const open = rebaseOpen(from.open, from.kept, after.keptAllocations);
    const hasRevenue = draft.revenue.trim() !== "" || kept.keptRevenueSar > 0;
    const nextDraft = draftFrom(
      open,
      reserve,
      hasRevenue ? Math.max(0, round2(monthRevenue - after.keptRevenueSar)) : null,
    );
    const base = curveFrom(next.openFrom);
    const nextWeights = { ...base };
    if (curveChanged) {
      for (let day = Math.max(next.openFrom, keep.openFrom); day <= totalDays; day++) {
        const w = weightsDraft[day] ?? 1;
        if (w === 1) delete nextWeights[day];
        else nextWeights[day] = w;
      }
    }
    setKeep(next);
    setKeepAnchor({ open: from.open, kept: from.kept, key: draftKey(nextDraft, nextWeights, laterDraft) });
    setDraft(nextDraft);
    setWeightsDraft(nextWeights);
    setLoadedWeights(base);
    setShareEdit(null);
    // Looking at the month another way is not an edit; keeping what was spent is.
    if (!wasDirty && next.mode === "planned") setBaseline(draftKey(nextDraft, nextWeights, laterDraft));
  };

  // ── Validation: 100% or no save ────────────────────────────────────────────
  const problems = useMemo(() => {
    if (!editing) return [];
    return planGateProblems({
      total,
      reserveShare: reserveShareValue,
      hasRevenueTarget: draft.revenue.trim() !== "",
      keepsDays: keepsDays && kept.kept > 0,
      platforms: activePlatforms.map((platform) => ({
        label: platformLabel(platform),
        share: parse(draft.platformShares[platform]),
        objectiveShares: objectiveSharesOf(platform),
      })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, draft, total, reserveShareValue, activePlatforms, kept]);

  const canSave = editing && problems.length === 0;
  const keepLocked = problems.length > 0 && total > 0;
  const openSpan =
    keep.openFrom === totalDays
      ? monthDay(dayIso(totalDays))
      : `${monthDay(dayIso(keep.openFrom))} – ${totalDays}`;

  // ── Draft mutations ────────────────────────────────────────────────────────
  const setField = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const setPlatformShare = (platform: string, raw: string) =>
    setDraft((d) => ({
      ...d,
      platformShares: { ...d.platformShares, [platform]: raw },
      // A platform joining the cascade starts with an empty objective split.
      objectiveShares: d.objectiveShares,
    }));

  const setObjectiveShare = (platform: string, objective: string, raw: string) =>
    setDraft((d) => ({
      ...d,
      objectiveShares: { ...d.objectiveShares, [budgetComboKey(platform, objective)]: raw },
    }));

  /** A typed dollar amount becomes a share of its parent, parent held fixed. */
  const setPlatformAmount = (platform: string, rawAmount: string) =>
    setPlatformShare(platform, String(shareFromAmount(parse(rawAmount), total)));
  const setReserveShare = (raw: string) => setField({ reserveShare: raw });
  const setReserveAmount = (rawAmount: string) =>
    setReserveShare(String(shareFromAmount(parse(rawAmount), total)));
  const setObjectiveAmount = (platform: string, objective: string, rawAmount: string) =>
    setObjectiveShare(
      platform,
      objective,
      String(shareFromAmount(parse(rawAmount), amountOf(platform))),
    );

  const togglePlatform = (platform: string) => {
    // A platform switched on opens its stages and keeps them open: without this
    // they folded away under the typist the moment their shares reached 100%.
    setOpenPlatforms((cur) =>
      draft.platformShares[platform] === undefined
        ? [...cur.filter((p) => p !== platform), platform]
        : cur.filter((p) => p !== platform),
    );
    setDraft((d) => {
      const next = { ...d.platformShares };
      const objectives = { ...d.objectiveShares };
      if (next[platform] === undefined) {
        next[platform] = "";
      } else {
        delete next[platform];
        for (const o of BUDGET_OBJECTIVES) delete objectives[budgetComboKey(platform, o)];
      }
      return { ...d, platformShares: next, objectiveShares: objectives };
    });
  };

  /**
   * Scale the first level to exactly 100%, keeping proportions — the reserve
   * and the platforms TOGETHER, since the reserve is one of the shares.
   */
  const normalizeTotalShares = () => {
    const [fixedReserve = 0, ...fixed] = normalizeShares(totalShareList);
    setDraft((d) => {
      const next = { ...d.platformShares };
      activePlatforms.forEach((p, i) => (next[p] = String(fixed[i] ?? 0)));
      return {
        ...d,
        reserveShare: fixedReserve > 0 ? String(fixedReserve) : "",
        platformShares: next,
      };
    });
  };
  /** The whole gap into the reserve; platforms untouched. */
  const sendRestToReserve = () => {
    const next = sendRemainderToReserve(reserveShareValue, platformShareList);
    if (next === null) return;
    setField({ reserveShare: next > 0 ? String(next) : "" });
  };
  const canSendToReserve =
    !totalSharesOk && sendRemainderToReserve(reserveShareValue, platformShareList) !== null;
  const normalizeObjectives = (platform: string) => {
    const fixed = normalizeShares(objectiveSharesOf(platform));
    setDraft((d) => {
      const next = { ...d.objectiveShares };
      BUDGET_OBJECTIVES.forEach(
        (o, i) => (next[budgetComboKey(platform, o)] = String(fixed[i] ?? 0)),
      );
      return { ...d, objectiveShares: next };
    });
  };

  /** The gap spread across the ACTIVE platforms — never into the reserve. */
  const distributePlatforms = () => {
    const fixed = distributePlatformsEvenly(reserveShareValue, platformShareList);
    setDraft((d) => {
      const next = { ...d.platformShares };
      activePlatforms.forEach((p, i) => (next[p] = String(fixed[i] ?? 0)));
      return { ...d, platformShares: next };
    });
  };

  const distributeObjectives = (platform: string) => {
    const fixed = distributeShareEvenly(objectiveSharesOf(platform));
    setDraft((d) => {
      const next = { ...d.objectiveShares };
      BUDGET_OBJECTIVES.forEach(
        (o, i) => (next[budgetComboKey(platform, o)] = String(fixed[i] ?? 0)),
      );
      return { ...d, objectiveShares: next };
    });
  };

  /**
   * Move money out of the reserve into one platform. Deliberately NOT a
   * re-plan: the other platforms keep their dollars and only their displayed
   * shares move, because the allocatable grew beneath them.
   */
  const doMove = () => {
    const amount = round2(parse(moveAmount));
    const toIndex = activePlatforms.indexOf(movePlatform);
    if (toIndex < 0) {
      toast.error(`${platformLabel(movePlatform)} has no share to move money into.`);
      return;
    }
    const fromIndex = activePlatforms.indexOf(moveFrom);
    const source =
      moveFrom === "reserve"
        ? ({ kind: "reserve" } as const)
        : moveFrom === "new"
          ? ({ kind: "new" } as const)
          : ({ kind: "platform", index: fromIndex } as const);

    // Amounts domain, against the editor's OWN allocatable (total − reserve) —
    // never Σ amounts, which is smaller while the split is incomplete.
    const result = moveMoney({
      amounts: platformAmounts,
      toIndex,
      amount,
      source,
      reserve,
      total,
      allocatable,
    });
    if (!result) {
      toast.error(moveError(amount));
      return;
    }

    // moveMoney speaks in AMOUNTS (and shares of the allocatable, which this
    // draft no longer stores); the dollars it returns are cents-exact, so each
    // platform's share of the NEW total — and the reserve's — is its amount
    // over that total at full precision, and the derived amounts come back
    // identical (the stored-plan round-trip rule).
    setDraft((d) => {
      const shares = { ...d.platformShares };
      activePlatforms.forEach(
        (p, i) => (shares[p] = String(shareFromAmount(result.amounts[i] ?? 0, result.total))),
      );
      const nextReserve = shareFromAmount(result.reserve, result.total);
      return {
        ...d,
        total: String(result.total),
        reserveShare: nextReserve > 0 ? String(nextReserve) : "",
        platformShares: shares,
      };
    });
    // Pre-fill the revision note — a money move is worth recording, and the
    // author can still edit or clear it before saving.
    if (note.trim() === "") setNote(moveNote(amount));
    setMoveOpen(false);
    setMoveAmount("");
    toast.success(moveNote(amount));
  };

  /** Both ends of the move, in one sentence. */
  const moveNote = (amount: number) =>
    moveFrom === "new"
      ? `Added ${usd(amount)} new money to ${platformLabel(movePlatform)}`
      : moveFrom === "reserve"
        ? `Moved ${usd(amount)} from reserve to ${platformLabel(movePlatform)}`
        : `Moved ${usd(amount)} ${platformLabel(moveFrom)} → ${platformLabel(movePlatform)}`;

  const moveError = (amount: number) => {
    if (amount <= 0) return "Enter an amount to move.";
    if (moveFrom === "reserve") return `The reserve only holds ${usd(reserve)}.`;
    if (moveFrom === movePlatform) return "Pick a different platform to move from.";
    if (moveFrom !== "new") {
      return `${platformLabel(moveFrom)} only holds ${usd(amountOf(moveFrom))}.`;
    }
    return "That move isn't possible.";
  };

  /** How much the chosen source can give — shown under the amount input. */
  const moveSourceCap =
    moveFrom === "reserve"
      ? reserve
      : moveFrom === "new"
        ? null
        : amountOf(moveFrom);

  // ── View-mode model ────────────────────────────────────────────────────────
  const storedAllocated = round2(
    data.allocations.reduce((s, a) => s + a.plannedSpend, 0),
  );
  const storedTotal = round2(storedAllocated + data.reserveSpendUsd);
  /** The plan less what extra costs take from it, and what the costs add. */
  const extra = useMemo(() => {
    const stored: CostablePlan = {
        month,
        allocations: data.allocations.map((a) => ({
          ...a,
          objective: toBudgetObjective(a.objective),
        })),
        plannedRevenueSar: data.plannedRevenueSar,
        reserveSpendUsd: data.reserveSpendUsd,
        dayWeights: data.dayWeightOverrides,
        planMode: data.planMode,
        planDays: data.planDays,
        targetRoas: data.targetRoas,
        dayRevenue: data.dayRevenue,
    };
    const net = netPlanOf(stored, costs, rate);
    const range = { from: monthStartIso(month), to: monthEndIso(month), today, rate };
    const all = buildCostSeries({ costs, ...range });
    const onTop = buildCostSeries({ costs: costs.filter((c) => c.funding === "on_top"), ...range });
    return {
      net,
      lines: costLinesBySource(stored, costs, rate),
      adPlan: round2(net.allocations.reduce((s, a) => s + a.plannedSpend, 0)),
      planned: all.total.plan,
      onTop: onTop.total.plan,
      onTopRevenue: round2([...onTop.revenue.values()].reduce((s, v) => s + v, 0)),
    };
  }, [costs, data, month, rate, today]);
  /** The month's money and target with its extra costs in. */
  const fullTotal = exact(storedTotal + extra.onTop);
  const fullRevenue =
    data.plannedRevenueSar === null && extra.onTopRevenue <= 0
      ? null
      : round2((data.plannedRevenueSar ?? 0) + extra.onTopRevenue);
  /** The reserve less what costs took and what platforms spent past their plan. */
  const reserveLeft = round2(
    data.reserveSpendUsd -
      extra.net.reserveTaken -
      reserveUsed(extra.net.allocations, data.actualSpendByCombo),
  );
  /** What platforms spent past their own plan, which the reserve covers. */
  const reserveOver = reserveUsed(extra.net.allocations, data.actualSpendByCombo);
  /** Ad money spent in the month so far, per platform. */
  const spentBy = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of data.actualSpendByCombo) {
      out[c.platform] = round2((out[c.platform] ?? 0) + c.actualSpend);
    }
    return out;
  }, [data.actualSpendByCombo]);
  /** Planned platforms in ALL_PLATFORMS order, each with its objective rows. */
  const viewPlatforms = useMemo(
    () =>
      ALL_PLATFORMS.flatMap((platform) => {
        const mine = data.allocations.filter((a) => a.platform === platform);
        if (mine.length === 0) return [];
        const amount = round2(mine.reduce((s, a) => s + a.plannedSpend, 0));
        return [
          {
            platform,
            amount,
            objectives: BUDGET_OBJECTIVES.flatMap((objective, i) => {
              const row = mine.find((a) => a.objective === objective);
              // Objectives are SHADES of the card's own platform colour (R-064):
              // generic series hues collided with the other platforms' identity
              // colours (Instagram's bar drew Facebook blue). Fixed per objective.
              const shade = OBJECTIVE_SHADE[i] ?? 20;
              const color = `color-mix(in srgb, ${PLATFORM_COLOR[platform]} ${shade}%, transparent)`;
              return row ? [{ objective, amount: row.plannedSpend, color }] : [];
            }),
          },
        ];
      }),
    [data.allocations],
  );
  /** The ROAS the month aims at: its target over its ad money and its costs. */
  const storedImpliedRoas =
    fullRevenue !== null && extra.adPlan + extra.planned > 0
      ? roasThroughRate(fullRevenue, extra.adPlan + extra.planned, rate)
      : null;

  // ── Actions ────────────────────────────────────────────────────────────────
  /**
   * Every save from this page: run it, and when a colleague saved the month
   * since it loaded, ask first — `again` repeats the same save over theirs.
   */
  const runSave = async (
    action: (overwrite: boolean) => ReturnType<typeof safeAction<BudgetActionResult>>,
    done: string,
    failed: string,
    onSaved: () => void,
    overwrite = false,
  ): Promise<boolean> => {
    setIsPending(true);
    try {
      const res = await action(overwrite);
      if (!res.ok) {
        if ("conflict" in res && res.conflict) {
          setClash({
            conflict: res.conflict,
            again: () => runSave(action, done, failed, onSaved, true),
          });
          return false;
        }
        // Still editing: every typed cell and the note survive a failure.
        toastActionFailure(res, failed);
        return false;
      }
      // ONE render: the action revalidated, so the saved plan arrived with it.
      toast.success(done);
      setClash(null);
      onSaved();
      return true;
    } finally {
      setIsPending(false);
    }
  };

  const save = () => {
    const rev = draft.revenue.trim();
    const plan = {
      month,
      brand,
      openFrom: keep.openFrom,
      keep: keep.mode,
      allocations: openAmounts(),
      plannedRevenueSar: rev === "" ? null : Number(rev),
      reserveSpendUsd: reserve,
      // A sheet month whose curve wasn't touched keeps its own days: no curve to send.
      dayWeights:
        curveChanged || !isDaily
          ? Object.entries(weightsDraft)
              .filter(([, w]) => w !== 1)
              .map(([d, w]) => ({ day: Number(d), weight: w }))
          : [],
      curveChanged,
      unplannedDays: laterDraft.filter((d) => weightsDraft[d] === 0),
      note: note.trim() === "" ? undefined : note.trim(),
      baseRevisionId,
    };
    return runSave(
      (overwrite) => safeAction(() => editBudgetMonth({ ...plan, overwrite })),
      "Plan saved",
      "Couldn't save the plan",
      stopEditing,
    );
  };

  const saveUpload = ({ fileName, ...plan }: UploadedPlan) =>
    runSave(
      (overwrite) =>
        safeAction(() =>
          saveBudgetMonth({
            ...plan,
            month,
            brand,
            mode: "daily",
            source: "upload",
            // Derived by the writer from the days; sent empty on purpose.
            allocations: [],
            dayWeights: [],
            baseRevisionId,
            overwrite,
          }),
        ),
      `${monthLabel(month)}'s plan now comes from ${fileName}`,
      "Couldn't apply the uploaded plan",
      () => setUploadOpen(false),
    );

  /** Drop this page's version and show the colleague's. */
  const takeTheirs = () => {
    setClash(null);
    setUploadOpen(false);
    setDeleteOpen(false);
    stopEditing();
  };

  const copyOptions = plannedMonths.filter((m) => m !== month);
  /** Open the Copy dialog already pointed at a month. */
  const openCopyFrom = (from: string) => {
    setCopyFrom(from);
    setCopyOpen(true);
  };

  /**
   * DELETE = an EMPTY full-replace through the one writer (saveBudgetMonth,
   * source "delete") — never a parallel DELETE. So it leaves a revision like
   * every other write, and the plan it removed stays restorable.
   */
  const doDelete = () =>
    runSave(
      (overwrite) =>
        safeAction(() =>
          saveBudgetMonth({
            month,
            brand,
            mode: "curve",
            source: "delete",
            allocations: [],
            plannedRevenueSar: null,
            reserveSpendUsd: 0,
            dayWeights: [],
            note: deleteNote.trim() === "" ? undefined : deleteNote.trim(),
            baseRevisionId,
            overwrite,
          }),
        ),
      `${monthLabel(month)}'s plan deleted. It's in the history of plan changes if you need it back`,
      "Couldn't delete the plan",
      () => {
        setDeleteOpen(false);
        setDeleteNote("");
      },
    );
  const openCopy = () => {
    const prev = prevMonthKey(month);
    setCopyFrom(copyOptions.includes(prev) ? prev : (copyOptions[0] ?? ""));
    setCopyOpen(true);
  };
  const doCopy = async () => {
    if (!copyFrom) return;
    setIsPending(true);
    try {
      const res = await safeAction(() => copyBudgetFromMonth({ month, from: copyFrom, brand }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't copy");
        return;
      }
      toast.success(
        `Copied ${plural(res.copied ?? 0, "allocation")} from ${monthLabel(copyFrom)}`,
      );
      setCopyOpen(false);
      stopEditing();
    } finally {
      setIsPending(false);
    }
  };

  // A reserve-only month IS planned — Today and the delete check both
  // count it; this used to show it as "No plan" with Delete disabled (W1-13).
  const hasPlan =
    data.allocations.length > 0 ||
    data.plannedRevenueSar !== null ||
    data.reserveSpendUsd > 0 ||
    isDaily;

  // ── Day-weight editing ─────────────────────────────────────────────────────
  const viewWeights = useMemo(() => weightsOfPlan(source), [source]);
  const activeWeights = editing ? weightsDraft : viewWeights;
  const overrideCount = Object.values(activeWeights).filter(
    (w) => w !== 1 && validateWeight(w),
  ).length;
  const curveEditor = (
    <PlanCurveEditor
      month={month}
      totalDays={totalDays}
      weights={activeWeights}
      /** The pot the curve divides: the draft's allocated amount while
       *  editing, the stored allocated total otherwise. */
      plannedTotal={editing ? allocatable : storedAllocated}
      fmtSpend={fmtSpend}
      fmtCompact={(v) => {
        // A BARE number — the unit is printed once, in the header's "Normal
        // day ≈" (a cell is ~44px wide at 375px; "1,525 SAR" did not fit).
        // Whole units below 1K ("581"), compact above ("1.2K").
        const shown = spendInDisplayCurrency(v, currency, rate);
        return shown < 1000 ? int(shown) : intCompact(shown);
      }}
      currencyUnit={currency}
      toUsd={(display) => (currency === "SAR" && rate > 0 ? display / rate : display)}
      fromUsd={(v) => spendInDisplayCurrency(v, currency, rate)}
      editing={editing}
      onChange={setWeightsDraft}
      openFrom={editing ? keep.openFrom : 1}
      kept={editing ? kept.keptDays : undefined}
      amounts={editing ? undefined : dayAmounts}
      unplanned={editing ? laterDraft : data.unplannedDays}
      onUnplanned={setLaterDraft}
    />
  );

  /**
   * A share input + the amount it derives — the cascade's one repeated unit.
   * `lock` names why a field can't take input right now; a locked field is
   * disabled (so Enter-advance skips it) rather than silently swallowing
   * keystrokes into a zero parent.
   */
  const shareCell = (
    key: string,
    value: number,
    amount: number,
    onShare: (raw: string) => void,
    onAmount: (raw: string) => void,
    ariaShare: string,
    ariaAmount: string,
    lock: { share?: string; amount?: string } = {},
  ) => (
    <div className="flex items-center gap-1.5">
      <UnitInput
        unit="%"
        wrapperClassName="w-20 shrink-0"
        {...fieldProps}
        value={shareEdit?.key === key ? shareEdit.raw : value === 0 ? "" : value.toFixed(1)}
        onChange={(e) => {
          const raw = numeric(e.target.value);
          setShareEdit({ key, raw });
          onShare(raw);
        }}
        onBlur={() => setShareEdit(null)}
        placeholder="0"
        className="h-8"
        aria-label={ariaShare}
        disabled={lock.share !== undefined}
        title={lock.share}
      />
      <div className="w-28 shrink-0" title={lock.amount}>
        <Input
          {...fieldProps}
          value={amount === 0 ? "" : String(amount)}
          onChange={(e) => {
            setShareEdit(null);
            onAmount(numeric(e.target.value));
          }}
          placeholder="0"
          className="h-8 text-right tabular-nums text-ink-2"
          aria-label={ariaAmount}
          disabled={lock.amount !== undefined}
        />
      </div>
    </div>
  );

  // An explicit-Save editor mounts the guard (ui-system.md, R-013): a sidebar
  // click, a Budget tab or a tab close mid-edit no longer drops the plan.
  const dirty =
    editing &&
    (note.trim() !== "" || (baseline !== null && draftKey(draft, weightsDraft, laterDraft) !== baseline));

  const extraCosts = (
    <ExtraCostsPanel
      month={month}
      today={today}
      rate={rate}
      costs={costs}
      window={costMonths}
      brand={brand}
      canManage={canManage}
      fmtSpend={fmtSpend}
    />
  );
  /** The column beside the targets has something in it. */
  const sideCards = data.reserveSpendUsd > 0 || costs.length > 0 || canManage;
  const pastOf = past?.[pastWindow] ?? null;
  const hasPast = past !== null && Object.values(past).some((w) => Object.keys(w.platforms).length > 0);
  const pastName =
    past === null ? "" : pastWindow === "month" ? monthLabel(past.month.from.slice(0, 7)) : "Last 30 days";
  const allocatedDraft = activePlatforms.reduce((sum, p) => sum + amountOf(p), 0);
  const copyBlocked = copyOptions.length === 0 ? "No other month has a plan to copy." : undefined;
  const openMove = () => {
    setMoveFrom(reserve > 0 ? "reserve" : "new");
    setMoveOpen(true);
  };

  return (
    <div className="space-y-6" ref={formRef}>
      <UnsavedChangesGuard
        dirty={dirty}
        onDiscard={stopEditing}
        description="Your edits to this month's plan have not been saved."
      />
      <PageHeader
        eyebrow="Budget"
        title="Plan"
        rightSlot={
          canManage && !editing ? (
            <div className="flex flex-wrap items-center gap-2">
              {/* Everything a planner does less often: buttons where there is
                  room for them, one ⋯ menu where there isn't. */}
              <div className="hidden items-center gap-2 @4xl/main:flex">
                <DisabledReason disabled={!!copyBlocked} reason={copyBlocked ?? ""}>
                  <Button type="button" variant="outline" onClick={openCopy} disabled={!!copyBlocked || isPending}>
                    <CopyPlus className="h-4 w-4" />
                    Copy a month
                  </Button>
                </DisabledReason>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => downloadPlanSheet(month, data)}
                  disabled={isPending}
                >
                  <Download className="h-4 w-4" />
                  Download sheet
                </Button>
                <Button type="button" variant="outline" onClick={openUpload} disabled={isPending}>
                  <Upload className="h-4 w-4" />
                  Upload a sheet
                </Button>
                {hasPlan && (
                  <Button
                    type="button"
                    variant="outline"
                    className="text-neg hover:text-neg"
                    onClick={() => setDeleteOpen(true)}
                    disabled={isPending}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete plan
                  </Button>
                )}
              </div>
              <Button type="button" onClick={startEditing} disabled={isPending}>
                <Pencil className="h-4 w-4" />
                Edit plan
              </Button>
              {/* modal={false}: a menu item opens a Dialog, and a MODAL menu
                  closing underneath it can leave the body's pointer lock behind. */}
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="@4xl/main:hidden"
                    aria-label="More plan actions"
                    disabled={isPending}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={openUpload}>
                    <Upload />
                    Upload a sheet…
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => downloadPlanSheet(month, data)}>
                    <Download />
                    Download sheet
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={openCopy} disabled={!!copyBlocked} title={copyBlocked}>
                    <CopyPlus />
                    Copy a month…
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setDeleteOpen(true)}
                    disabled={!hasPlan}
                  >
                    <Trash2 />
                    Delete plan
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : undefined
        }
      />
      <div className="space-y-4">
        <BudgetMonthBar month={month} today={today} locked={editing}>
          <CurrencyToggle currency={currency} onChange={pickCurrency} />
        </BudgetMonthBar>

        {editing && (
          <section
            aria-label={`Editing ${monthLabel(month)}`}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-module-soft-2 px-4 py-3"
          >
            <h2 className="inline-flex items-center gap-2 text-sm font-bold text-ink">
              <Pencil className="h-4 w-4 text-module-ink" aria-hidden />
              Editing {monthLabel(month)}
            </h2>
            {dirty && <Chip tone="warn">Unsaved changes</Chip>}
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
              placeholder="What changed? (optional)"
              maxLength={NOTE_MAX}
              className="h-9 w-full bg-surface sm:ml-auto sm:w-56"
              aria-label="Revision note"
              dir="auto"
            />
            <div className="flex flex-wrap items-center gap-2">
              {activePlatforms.length > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={openMove}>
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Move money
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={stopEditing} disabled={isPending}>
                Discard
              </Button>
              <DisabledReason disabled={problems.length > 0} reason={problems[0] ?? ""}>
                <Button type="button" size="sm" onClick={() => void save()} disabled={!canSave || isPending}>
                  Save plan
                </Button>
              </DisabledReason>
            </div>
          </section>
        )}

        {/* What stops the save, with the ways out of it. */}
        {problems.length > 0 && (
          <Callout tone="warn">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-sm font-semibold text-ink">This plan can&rsquo;t be saved yet</p>
                <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
                  {problems.map((p) => (
                    <li key={p} className="tabular-nums">
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
              {!totalSharesOk && activePlatforms.length > 0 && (
                // Three different intents: pad the gap across the platforms, park
                // the whole gap in the reserve, or scale everything (reserve
                // included) so the ratios survive.
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={distributePlatforms}>
                    <Split className="h-3.5 w-3.5" />
                    Distribute remaining evenly
                  </Button>
                  {canSendToReserve && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={sendRestToReserve}
                      title={
                        shareRemainder(totalShareList) > 0
                          ? "Put everything not yet assigned into the reserve"
                          : "Take the over-assigned share back out of the reserve"
                      }
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Send the rest to reserve
                    </Button>
                  )}
                  {totalShareSum > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={normalizeTotalShares}
                      title="Scale the reserve and every platform proportionally so they total 100%"
                    >
                      <Scale className="h-3.5 w-3.5" />
                      Normalize to 100%
                    </Button>
                  )}
                </div>
              )}
            </div>
          </Callout>
        )}

        {editing ? (
          <>
            {todayDay !== null && (
              <section className={cn(panelClass(), "flex flex-wrap items-center gap-x-5 gap-y-3")} aria-label="Past days">
                {/* An unfinished split has no month amounts to hold yet. */}
                <DisabledReason disabled={keepLocked} reason="Finish the split below first.">
                  <label className="flex items-center gap-2 text-sm font-medium text-ink">
                    <Switch
                      aria-label="Keep past days"
                      checked={keepsDays}
                      disabled={keepLocked}
                      onCheckedChange={(on) =>
                        changeKeep(on ? { openFrom: todayDay, mode: "planned" } : WHOLE_MONTH)
                      }
                    />
                    Keep past days
                  </label>
                </DisabledReason>
                {keepsDays ? (
                  <>
                    <span className="inline-flex items-center gap-2 text-sm text-ink-2">
                      Change from
                      <Select
                        value={String(keep.openFrom)}
                        disabled={keepLocked}
                        onValueChange={(d) => changeKeep({ ...keep, openFrom: Number(d) })}
                      >
                        <SelectTrigger className="h-8 w-40 tabular-nums" aria-label="First day this edit changes">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Array.from({ length: totalDays - 1 }, (_, i) => i + 2).map((day) => (
                            <SelectItem key={day} value={String(day)}>
                              {monthDay(dayIso(day))}
                              {day === todayDay && " · today"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </span>
                    <span className="inline-flex items-center gap-2 text-sm text-ink-2">
                      Days before it
                      <SegmentedControl<KeepMode>
                        ariaLabel="What the kept days carry"
                        value={keep.mode}
                        onChange={(mode) => changeKeep({ ...keep, mode })}
                        options={[
                          { value: "planned", label: "As planned", disabled: keepLocked },
                          {
                            value: "spent",
                            label: "As spent",
                            disabled: keepLocked,
                            title: "Take what was really spent; the days left get the difference",
                          },
                        ]}
                      />
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-ink-2">Changes spread over the whole month</span>
                )}
              </section>
            )}

            <div className="grid gap-4 @4xl/main:grid-cols-12">
              {/* ── 1. Targets ─────────────────────────────────────────────── */}
              <section className={cn(panelClass(), "space-y-4 @4xl/main:col-span-7")}>
                <h2 className={CARD_TITLE}>{keepsDays ? `Targets for ${openSpan}` : "Targets"}</h2>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="min-w-0 space-y-1.5">
                    <span className="block truncate text-xs text-ink-2">Total budget</span>
                    <UnitInput
                      unit="USD"
                      {...fieldProps}
                      value={draft.total}
                      onChange={(e) => setField({ total: numeric(e.target.value) })}
                      placeholder="e.g. 50000"
                      aria-label="Total budget (USD)"
                      className="h-12 text-lg font-bold"
                      ref={totalRef}
                      // The rescale note shows while this field has focus, so it
                      // wraps the shared handler rather than replacing it.
                      onFocus={(e) => {
                        setTotalFocused(true);
                        e.currentTarget.select();
                      }}
                      onBlur={() => setTotalFocused(false)}
                    />
                  </label>
                  <label className="min-w-0 space-y-1.5">
                    <span className="block truncate text-xs text-ink-2">Revenue target</span>
                    <UnitInput
                      unit="SAR"
                      {...fieldProps}
                      value={draft.revenue}
                      onChange={(e) => setField({ revenue: numeric(e.target.value) })}
                      placeholder="e.g. 250000"
                      aria-label="Planned monthly revenue (SAR)"
                      className="h-12 text-lg font-bold"
                    />
                  </label>
                </div>
                {/* Live, read-only: what the two inputs imply, against ALLOCATED
                    spend (the reserve is held back, not spent). */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-live="polite">
                  <FactTile
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        Target ROAS
                        <InfoTip label="How the implied ROAS target is computed">
                          Revenue target ÷ (allocated spend × the brand&rsquo;s USD → SAR rate). The reserve is not expected to be
                          spent.
                        </InfoTip>
                      </span>
                    }
                  >
                    <Explain k="budget.targetRoas" value={fmtRoas(impliedRoas)}>
                      {fmtRoas(impliedRoas)}
                    </Explain>
                  </FactTile>
                  <FactTile label="Planned for platforms">{usd(allocatable)}</FactTile>
                  <FactTile label="Reserve">{usd(reserve)}</FactTile>
                  {keepsDays && (
                    <>
                      <FactTile label={`Kept before ${monthDay(dayIso(keep.openFrom))}`}>{usd(kept.kept)}</FactTile>
                      <FactTile label={`All of ${monthLabel(month)}`}>{usd(monthTotal)}</FactTile>
                      {monthRevenue > 0 && <FactTile label="Month revenue target">{sar(monthRevenue)}</FactTile>}
                    </>
                  )}
                  {todayDay !== null && (
                    <FactTile label="Spent so far">
                      {usd(Object.values(spentBy).reduce((sum, v) => sum + v, 0))}
                    </FactTile>
                  )}
                  {extra.onTop > 0 && <FactTile label="Extra costs on top">{usd(extra.onTop)}</FactTile>}
                </div>
                {totalFocused && (
                  <p className="text-xs text-ink-2">
                    Changing the total rescales every amount through the shares below —
                    the reserve and each platform keep their percentages. To hand money
                    to ONE platform, use Move money instead.
                  </p>
                )}
              </section>

              {/* ── 2. The reserve: the same share-primary pair a platform has, no
                  objectives beneath it, and it may be 0. In DOM order it precedes
                  the platforms, so Enter-advance reaches it right after the
                  targets. ─────────────────────────────────────────────────── */}
              <section className={cn(panelClass(), "space-y-3 @4xl/main:col-span-5")}>
                <h2 className={cn(CARD_TITLE, "inline-flex items-center gap-1.5")}>
                  Reserve
                  <InfoTip label="What the reserve is">
                    Held back from the total and not paced. Spend beyond a platform&rsquo;s plan draws
                    on it. Money you don&rsquo;t want to commit yet belongs here.
                  </InfoTip>
                </h2>
                {shareCell(
                  RESERVE_KEY,
                  reserveShareValue,
                  reserve,
                  setReserveShare,
                  setReserveAmount,
                  "Reserve share of the total budget",
                  "Reserve amount in USD",
                  total <= 0 ? { amount: "Set a total budget first" } : {},
                )}
              </section>
            </div>

            {/* ── 3. Platform shares → objective shares ──────────────────── */}
            <section className={cn(panelClass(), "space-y-4")}>
              <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h2 className={CARD_TITLE}>Split by platform</h2>
                <Chip tone={totalSharesOk ? "pos" : "warn"} className="tabular-nums">
                  {pct1(totalShareSum / 100)} of 100%
                </Chip>
                {past && hasPast && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:ml-auto">
                    <span className="text-[13px] text-ink-2">Beside each platform</span>
                    <SegmentedControl<PastWindow>
                      ariaLabel="Which results to show beside each platform"
                      value={pastWindow}
                      onChange={setPastWindow}
                      options={[
                        { value: "month", label: "Last full month", title: monthLabel(past.month.from.slice(0, 7)) },
                        {
                          value: "30d",
                          label: "Last 30 days",
                          title: `${monthDay(past["30d"].from)} – ${monthDay(past["30d"].to)}`,
                        },
                      ]}
                    />
                  </div>
                )}
              </header>
              <CompositionBar
                total={Math.max(total, round2(allocatedDraft + reserve))}
                platforms={ALL_PLATFORMS.filter((p) => amountOf(p) > 0).map((platform) => ({
                  platform,
                  amount: amountOf(platform),
                }))}
                reserve={reserve}
                fmt={usd}
              />
              {/* DOM order is the visual order, so Enter-advance walks platform by
                  platform, through the open one's stages. */}
              <div className="@container">
              <div
                className={cn(EDIT_ROW, "hidden rounded-md bg-surface-2 py-2 text-xs font-semibold text-ink-2 @3xl:grid")}
                aria-hidden
              >
                <span className="pl-2">On</span>
                <span className="pl-6">Platform</span>
                <span className="flex gap-1.5">
                  <span className="w-20 pl-3">Share</span>
                  <span className="pl-3">Amount</span>
                </span>
                <span />
                {hasPast && ["Share", "ROAS", "CPA", "Purch."].map((h) => <span key={h} className="text-right">{h}</span>)}
              </div>
              <ul className="divide-y divide-line">
                {ALL_PLATFORMS.map((platform) => {
                  const was = pastOf?.platforms[platform];
                  const on = draft.platformShares[platform] !== undefined;
                  const label = PLATFORM_LABEL[platform];
                  const objectiveShares = objectiveSharesOf(platform);
                  const objectiveAmounts = objectiveAmountsOf(platform);
                  const objectivesOk = sharesComplete(objectiveShares);
                  const objectiveSum = objectiveShares.reduce((s, v) => s + v, 0);
                  // One with no money yet can take its split but has no parent for
                  // a typed dollar amount to be a share of.
                  const objectiveLock =
                    amountOf(platform) <= 0 ? { amount: `Give ${label} a share first` } : {};
                  // A split that isn't finished stays open: it is what stops the save.
                  const open = on && (!objectivesOk || openPlatforms.includes(platform));
                  const stagesId = `stages-${platform}`;
                  return (
                    <li key={platform} className="py-3 last:pb-0">
                      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", EDIT_ROW)}>
                        <Switch
                          checked={on}
                          onCheckedChange={() => togglePlatform(platform)}
                          aria-label={`Plan ${label} this month`}
                        />
                        <button
                          type="button"
                          className="inline-flex min-w-0 items-center gap-2 rounded-sm py-1 text-left text-sm font-semibold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:text-ink-2"
                          disabled={!on || !objectivesOk}
                          aria-expanded={open}
                          aria-controls={stagesId}
                          aria-label={`${label} stages`}
                          onClick={() =>
                            setOpenPlatforms((cur) =>
                              cur.includes(platform) ? cur.filter((x) => x !== platform) : [...cur, platform],
                            )
                          }
                        >
                          <ChevronRight
                            aria-hidden
                            className={cn(
                              "h-4 w-4 shrink-0 text-ink-2 transition-transform",
                              open && "rotate-90",
                              !on && "invisible",
                            )}
                          />
                          <PlatformLogo platform={platform} />
                          {label}
                        </button>
                        {on ? (
                          <div className="@min-[26rem]:ml-auto @3xl:ml-0">
                            {shareCell(
                              `p:${platform}`,
                              parse(draft.platformShares[platform]),
                              amountOf(platform),
                              (raw) => setPlatformShare(platform, raw),
                              (raw) => setPlatformAmount(platform, raw),
                              `${label} share of the total budget`,
                              `${label} amount in USD`,
                              total <= 0 ? { amount: "Set a total budget first" } : {},
                            )}
                          </div>
                        ) : (
                          <span className="ml-auto text-xs text-ink-2 @3xl:ml-0">Not planned this month</span>
                        )}
                        {on ? (
                          <ShareBar
                            share={pctShare(amountOf(platform), total) ?? 0}
                            color={PLATFORM_COLOR[platform]}
                            className="hidden @3xl:block"
                          />
                        ) : (
                          <span className="hidden @3xl:block" />
                        )}
                        {hasPast && (
                          <>
                            {/* Under the header's four columns where there is room… */}
                            <PastCell name="Share of spend" window={pastName}>
                              {was?.share == null ? "—" : pct1(was.share / 100)}
                            </PastCell>
                            <PastCell name="ROAS" window={pastName}>{fmtRoas(was?.roas ?? null)}</PastCell>
                            <PastCell name="CPA" window={pastName}>{was?.cpa == null ? "—" : usd(was.cpa)}</PastCell>
                            <PastCell name="Purchases" window={pastName}>
                              {was?.purchases == null ? "—" : int(was.purchases)}
                            </PastCell>
                          </>
                        )}
                      </div>
                      {/* …and named, on a line of their own, where there isn't. */}
                      {hasPast && was && (
                        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 @3xl:hidden">
                          <span className="w-full text-xs text-ink-2">{pastName}</span>
                          <Figure label="Share" value={was.share === null ? "—" : pct1(was.share / 100)} strong />
                          <Figure label="ROAS" value={fmtRoas(was.roas)} strong />
                          <Figure label="CPA" value={was.cpa === null ? "—" : usd(was.cpa)} strong />
                          <Figure label="Purchases" value={was.purchases === null ? "—" : int(was.purchases)} strong />
                        </p>
                      )}

                      {todayDay !== null && (on || (spentBy[platform] ?? 0) > 0) && (
                        <div className="mt-2 sm:pl-12">
                          <PlatformSoFar
                            kept={keepsDays ? (kept.keptByPlatform[platform] ?? 0) : null}
                            month={round2(amountOf(platform) + (kept.keptByPlatform[platform] ?? 0))}
                            spent={spentBy[platform] ?? 0}
                            taken={extra.net.takenByPlatform[platform] ?? 0}
                          />
                        </div>
                      )}

                      {open && (
                        <div id={stagesId} className="mt-3 space-y-2 rounded-md bg-module-soft px-3 py-3 sm:ml-12 sm:px-4">
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            <span className="text-xs font-semibold text-ink-2">Stages</span>
                            <Chip tone={objectivesOk ? "pos" : "warn"} className="tabular-nums">
                              {pct1(objectiveSum / 100)} of 100%
                            </Chip>
                            {!objectivesOk && (
                              <div className="ml-auto flex flex-wrap items-center gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  onClick={() => distributeObjectives(platform)}
                                >
                                  <Split className="h-3 w-3" />
                                  Distribute remaining evenly
                                </Button>
                                {objectiveSum > 0 && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    onClick={() => normalizeObjectives(platform)}
                                    title="Scale these shares proportionally so they total 100%"
                                  >
                                    <Scale className="h-3 w-3" />
                                    Normalize to 100%
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                          <div className={cn(STAGE_ROW, "hidden text-xs font-semibold text-ink-2 @3xl:grid")} aria-hidden>
                            <span>Funnel stage</span>
                            <span className="flex gap-1.5">
                              <span className="w-20 pl-3">Share</span>
                              <span className="pl-3">Amount</span>
                            </span>
                            <span className="truncate">
                              of {label}&rsquo;s {usd(amountOf(platform))}
                            </span>
                            {hasPast && (
                              <span className="text-right">
                                {pastWindow === "month" ? "last month" : "last 30 days"}: ROAS · CPA · purchases
                              </span>
                            )}
                          </div>
                          {BUDGET_OBJECTIVES.map((objective, i) => (
                            <div
                              key={objective}
                              className={cn(
                                "flex flex-col gap-1 @min-[22rem]:flex-row @min-[22rem]:items-center @min-[22rem]:justify-between @min-[22rem]:gap-3",
                                STAGE_ROW,
                              )}
                            >
                              <span className="min-w-0 text-sm text-ink">
                                {objective}
                                {hasPast && was?.stages[objective] && (
                                  <span className="block text-xs tabular-nums text-ink-2 @3xl:hidden">
                                    <span className="sr-only">{pastName}: </span>
                                    {stagePast(was.stages[objective])}
                                  </span>
                                )}
                              </span>
                              {shareCell(
                                `o:${platform}:${objective}`,
                                objectiveShares[i] ?? 0,
                                objectiveAmounts[i] ?? 0,
                                (raw) => setObjectiveShare(platform, objective, raw),
                                (raw) => setObjectiveAmount(platform, objective, raw),
                                `${objective} share of ${label}`,
                                `${objective} amount on ${label} in USD`,
                                objectiveLock,
                              )}
                              <ShareBar
                                share={objectiveShares[i] ?? 0}
                                color={PLATFORM_COLOR[platform]}
                                small
                                className="hidden @3xl:block"
                              />
                              {hasPast && (
                                <span className="hidden text-right text-xs tabular-nums text-ink-2 @3xl:block">
                                  <span className="sr-only">{pastName}, ROAS, CPA and purchases: </span>
                                  {stagePast(was?.stages[objective])}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              </div>
              <p className="text-xs text-ink-2">
                Typing a share fills the amount, and the other way round.
                {hasPast && " Past results are what each platform reported."}
              </p>
            </section>
          </>
        ) : (
          <>
            {/* View mode — the calm read of what's planned. On a month with no
                plan at all we show ONE empty state: not a strip of dashes, a
                hint card, AND an empty table stacked on top of each other. */}
            {hasPlan ? (
              <>
                <div className="grid gap-4 @4xl/main:grid-cols-12">
                  {/* 1. The two numbers the month is planned from, and what they imply */}
                  <section className={cn(panelClass(), "space-y-4", sideCards ? "@4xl/main:col-span-7" : "@4xl/main:col-span-12")}>
                    <h2 className={CARD_TITLE}>Targets</h2>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <BigFigure
                        label="Total budget"
                        value={fmtSpend(fullTotal)}
                        explain={{
                          k: "budget.totalBudget",
                          steps: [
                            { label: "Planned for platforms", value: fmtSpend(storedAllocated) },
                            { label: "Reserve", value: fmtSpend(data.reserveSpendUsd) },
                            { label: "Extra costs paid on top", value: fmtSpend(extra.onTop) },
                          ],
                        }}
                      />
                      <BigFigure
                        label="Revenue target"
                        value={fullRevenue !== null ? sar(fullRevenue) : "—"}
                        explain={{
                          k: "budget.revenueTarget",
                          steps:
                            fullRevenue !== null && extra.onTopRevenue > 0
                              ? [
                                  { label: "Target typed", value: sar(data.plannedRevenueSar ?? 0) },
                                  { label: "From extra costs on top", value: sar(extra.onTopRevenue) },
                                ]
                              : undefined,
                        }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <FactTile
                        label={
                          <span className="inline-flex items-center gap-1.5">
                            Target ROAS
                            <InfoTip label="How the target ROAS is computed">
                              Revenue target ÷ (ad money and extra costs × the brand&rsquo;s USD → SAR rate).
                              The reserve is not expected to be spent.
                            </InfoTip>
                          </span>
                        }
                      >
                        <Explain
                          k="budget.targetRoas"
                          value={fmtRoas(storedImpliedRoas)}
                          steps={
                            fullRevenue !== null
                              ? [
                                  { label: "Revenue target", value: sar(fullRevenue) },
                                  { label: "Ad money", value: fmtSpend(extra.adPlan) },
                                  { label: "Extra costs", value: fmtSpend(extra.planned) },
                                ]
                              : undefined
                          }
                        >
                          {fmtRoas(storedImpliedRoas)}
                        </Explain>
                      </FactTile>
                      <FactTile label="For ads">
                        <Explain
                          k="budget.forAds"
                          value={fmtSpend(extra.adPlan)}
                          steps={[
                            { label: "Planned for platforms", value: fmtSpend(storedAllocated) },
                            { label: "Extra costs taken from them", value: fmtSpend(round2(storedAllocated - extra.adPlan)) },
                          ]}
                        >
                          {fmtSpend(extra.adPlan)}
                        </Explain>
                      </FactTile>
                      <FactTile label="Extra costs">{extra.planned > 0 ? fmtSpend(extra.planned) : "—"}</FactTile>
                    </div>
                  </section>
                  {sideCards && (
                    <div className="space-y-4 @4xl/main:col-span-5">
                      {/* 2. The reserve and what is left of it */}
                      {data.reserveSpendUsd > 0 && (
                        <section className={cn(panelClass(), "space-y-3")}>
                          <h2 className={cn(CARD_TITLE, "inline-flex items-center gap-1.5")}>
                            Reserve
                            <InfoTip label="What the reserve is">
                              Held back from the total and not paced. Spend beyond a platform&rsquo;s plan
                              draws on it, and so do extra costs paid from it.
                            </InfoTip>
                          </h2>
                          {/* The big number is what is LEFT; the plan it came from sits beside it. */}
                          <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <span
                              className={cn(
                                "font-display text-2xl tabular-nums",
                                reserveLeft < 0 ? "text-behind" : "text-ink",
                              )}
                            >
                              {reserveLeft === data.reserveSpendUsd ? (
                                fmtSpend(data.reserveSpendUsd)
                              ) : (
                                <Explain k="budget.reserveLeft">
                                  {reserveLeft < 0 ? `${fmtSpend(-reserveLeft)} over` : fmtSpend(reserveLeft)}
                                </Explain>
                              )}
                            </span>
                            {reserveLeft !== data.reserveSpendUsd && (
                              <span className="text-[13px] tabular-nums text-ink-2">
                                {reserveLeft < 0 ? "of" : "left of"} {fmtSpend(data.reserveSpendUsd)}
                              </span>
                            )}
                          </p>
                          {reserveLeft !== data.reserveSpendUsd && (
                            <PaceBar
                              bar={{
                                key: "reserve",
                                label: "Reserve",
                                plan: data.reserveSpendUsd,
                                actual: round2(data.reserveSpendUsd - reserveLeft),
                                planToDate: 0,
                                delta: 0,
                                deviation: null,
                              }}
                              fmt={fmtSpend}
                              name="Reserve"
                              tone={reserveLeft < 0 ? BEHIND_STRONG : MUTED_TONE}
                              words={`Reserve: ${fmtSpend(round2(data.reserveSpendUsd - reserveLeft))} used of ${fmtSpend(data.reserveSpendUsd)}`}
                            />
                          )}
                          <CostSum
                            lines={extra.lines[RESERVE_SOURCE] ?? []}
                            fmt={fmtSpend}
                            more={
                              reserveOver > 0
                                ? [{ amount: reserveOver, name: "platforms over their plan" }]
                                : undefined
                            }
                          />
                        </section>
                      )}
                      {extraCosts}
                    </div>
                  )}
                </div>

                {extra.net.short.length > 0 && (
                  <Callout tone="warn">
                    {extra.net.short.map((x) => (
                      <p key={x.source}>
                        Extra costs take {fmtSpend(x.amount)} more than{" "}
                        {x.source === PLAN_SOURCE ? "the plan" : platformLabel(x.source)} holds.
                      </p>
                    ))}
                  </Callout>
                )}

                {/* 3. How the total is split: the bar, then a row per platform with
                    its stages. "Edit plan" turns these same rows into inputs. */}
                {storedTotal > 0 && (
                  <section className={cn(panelClass(), "space-y-4")}>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                      <h2 className={CARD_TITLE}>
                        Split by platform
                        <ExplainSign k="budget.share" className="ml-1.5 align-middle" />
                      </h2>
                      {viewPlatforms.length > 0 && (
                        <label className="flex items-center gap-2 text-xs font-medium text-ink-2">
                          <Switch
                            aria-label="Show funnel stages"
                            checked={showStages}
                            onCheckedChange={setShowStages}
                          />
                          Funnel stages
                        </label>
                      )}
                    </div>
                    <CompositionBar
                      total={storedTotal}
                      platforms={viewPlatforms}
                      reserve={data.reserveSpendUsd}
                      taken={extra.net.takenByPlatform}
                      reserveTaken={extra.net.reserveTaken}
                      onTop={extra.onTop}
                      fmt={fmtSpend}
                    />
                    {viewPlatforms.length > 0 && (
                      <ul className="divide-y divide-line">
                        <li className={cn(PLAN_ROW, "pb-2 text-xs font-semibold text-ink-2")} aria-hidden>
                          <span>Platform</span>
                          <span className="hidden sm:block" />
                          <span className="text-right">For ads</span>
                        </li>
                        {viewPlatforms.map((p) => {
                          const share = pctShare(p.amount, storedTotal) ?? 0;
                          const taken = extra.net.takenByPlatform[p.platform] ?? 0;
                          const ads = round2(p.amount - taken);
                          return (
                            <li
                              key={p.platform}
                              id={platformAnchorId(p.platform)}
                              className="scroll-mt-24 space-y-2 py-3 last:pb-0"
                            >
                              {/* The big number is what is left FOR ADS, the figure
                                  Daily judges the platform by; the line under the
                                  bar writes the sum out: plan − its extra costs. */}
                              <div className={PLAN_ROW}>
                                <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
                                  <PlatformLogo platform={p.platform} />
                                  {PLATFORM_LABEL[p.platform]}
                                </span>
                                <PlanBar
                                  ads={ads}
                                  taken={taken}
                                  of={viewPlatforms.reduce((m, x) => Math.max(m, x.amount), 0)}
                                  color={PLATFORM_COLOR[p.platform]}
                                  className="order-3 col-span-2 sm:order-none sm:col-span-1"
                                />
                                <span className="text-right text-base font-bold tabular-nums text-ink">
                                  <span className="sr-only">For ads: </span>
                                  {fmtSpend(ads)}
                                </span>
                                <CostSum
                                  className="order-4 col-span-2 sm:order-none sm:col-start-2"
                                  lines={extra.lines[p.platform] ?? []}
                                  fmt={fmtSpend}
                                  plan={taken > 0 ? fmtSpend(p.amount) : undefined}
                                  share={pct1(share / 100)}
                                />
                              </div>
                              {showStages && (
                                <ul className="space-y-1.5">
                                  {p.objectives.map((o) => {
                                    const of = pctShare(o.amount, p.amount) ?? 0;
                                    return (
                                      <li key={o.objective} className={cn(SPLIT_ROW, "text-xs text-ink-2")}>
                                        <span className="truncate pl-7">{o.objective}</span>
                                        <ShareBar share={of} color={o.color} small className="hidden sm:block" />
                                        <span className="text-right tabular-nums">{pct1(of / 100)}</span>
                                        <span className="text-right tabular-nums">{fmtSpend(o.amount)}</span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                )}
              </>
            ) : (
              <EmptyState
                title="No plan for this month yet."
                hint={
                  canManage
                    ? seedMonth
                      ? `Copy ${monthLabel(seedMonth)}'s, plan from scratch, or upload a sheet.`
                      : "Plan it in the editor, or upload a day-by-day sheet."
                    : "Ask someone with budget access to add a plan."
                }
                action={
                  canManage ? (
                    // The toolbar's hierarchy: one primary, the rest quieter.
                    <>
                      <Button type="button" size="sm" onClick={startEditing} disabled={isPending}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit plan
                      </Button>
                      {seedMonth && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openCopyFrom(seedMonth)}
                          disabled={isPending}
                        >
                          <CopyPlus className="h-3.5 w-3.5" />
                          Copy {monthLabel(seedMonth)}&rsquo;s plan
                        </Button>
                      )}
                      <Button type="button" variant="outline" size="sm" onClick={openUpload} disabled={isPending}>
                        <Upload className="h-3.5 w-3.5" />
                        Upload
                      </Button>
                    </>
                  ) : undefined
                }
              />
            )}
          </>
        )}

        {/* ── 4. The day grain ── */}
        {!editing && !hasPlan ? null : !editing && overrideCount === 0 ? (
          // Every day equal: nothing to read in a calendar of ones, so the panel
          // collapses to one line that still opens. In edit mode it is always
          // open (the curve is being set).
          <CollapsibleSection title={CURVE_TITLE} subtitle="every day equal">
            {curveEditor}
          </CollapsibleSection>
        ) : (
          curveEditor
        )}

        {/* ── 5. The month's extra costs, when no targets hold them, then every
            saved version of the plan ── */}
        {!editing && !hasPlan && extraCosts}
        <BudgetPlanRevisions
          month={month}
          brand={brand}
          revisions={revisions}
          first={firstRevision}
          current={loadedPlan}
          canManage={canManage}
          unsaved={
            dirty && baseline !== null
              ? { words: unsavedWords(baseline, draft), total: monthTotal, by: me }
              : null
          }
          onRestored={stopEditing}
        />

        <PlanConflictDialog
          month={month}
          conflict={clash?.conflict ?? null}
          loaded={loadedPlan}
          pending={isPending}
          onKeepEditing={() => setClash(null)}
          onTakeTheirs={takeTheirs}
          onSaveMine={() => void clash?.again()}
        />

        {/* Copy from any planned month */}
        {canManage && (
          <BudgetPlanUpload
            key={uploadKey}
            month={month}
            data={data}
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            onSave={saveUpload}
          />
        )}

        {/* Delete: the house destructive pattern. No type-to-confirm — unlike
            the cleanup tools this is revision-recoverable, and the dialog says so. */}
        <Dialog open={deleteOpen} onOpenChange={(o) => !isPending && setDeleteOpen(o)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <ToneDialogTitle tone="destructive">Delete {monthLabel(month)}&rsquo;s plan?</ToneDialogTitle>
              <DialogDescription>
                Deletes {monthLabel(month)}&rsquo;s plan entirely. Recoverable — the previous
                plan stays in the history of plan changes.
              </DialogDescription>
            </DialogHeader>
            <Input
              value={deleteNote}
              onChange={(e) => setDeleteNote(e.target.value.slice(0, NOTE_MAX))}
              placeholder="Plan deleted"
              maxLength={NOTE_MAX}
              className="h-8"
              aria-label="Revision note"
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDeleteOpen(false)} disabled={isPending}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={() => void doDelete()} disabled={isPending}>
                <Trash2 className="h-3.5 w-3.5" />
                Delete plan
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={copyOpen} onOpenChange={(o) => !isPending && setCopyOpen(o)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Copy a plan into {monthLabel(month)}</DialogTitle>
              <DialogDescription>
                {hasPlan
                  ? `${monthLabel(month)} already has a plan — copying replaces it entirely (allocations, the revenue target, the reserve, and the plan curve).`
                  : "Copies the allocations, revenue target, reserve and plan curve. Extra costs stay with their own month."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div className="space-y-1.5">
              <span className="text-label text-ink-2">Copy from</span>
              <Select value={copyFrom} onValueChange={setCopyFrom}>
                <SelectTrigger className="h-9 w-full" aria-label="Month to copy from">
                  <SelectValue placeholder="Pick a month…" />
                </SelectTrigger>
                <SelectContent>
                  {copyOptions.map((m) => (
                    <SelectItem key={m} value={m}>
                      {monthLabel(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCopyOpen(false)} disabled={isPending}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={() => void doCopy()}
                disabled={isPending || !copyFrom}
              >
                {hasPlan ? "Replace this month" : "Copy plan"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Move money out of the reserve */}
        <Sheet open={moveOpen} onOpenChange={setMoveOpen}>
          <SheetContent side="right" className="flex w-[min(26rem,100vw)] flex-col gap-0 p-0">
            <SheetHeader className="border-b border-line px-4 py-3">
              <SheetTitle>Move money</SheetTitle>
              <SheetDescription>
                This moves money — it doesn&rsquo;t re-plan. The platform you pick gains
                the amount, spread across its objectives by their current shares;
                every other platform keeps exactly the dollars it has.
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              <div className="space-y-1">
                <span className="text-xs text-ink-2">From</span>
                <Select value={moveFrom} onValueChange={setMoveFrom}>
                  <SelectTrigger className="h-9 w-full" aria-label="Where the money comes from">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="reserve">Reserve</SelectItem>
                    {activePlatforms
                      .filter((p) => p !== movePlatform)
                      .map((p) => (
                        <SelectItem key={p} value={p}>
                          <PlatformName platform={p} />
                        </SelectItem>
                      ))}
                    <SelectItem value="new">New money (grows the total)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-ink-2">Amount (USD)</span>
                <Input
                  value={moveAmount}
                  onChange={(e) => setMoveAmount(numeric(e.target.value))}
                  inputMode="decimal"
                  placeholder="0"
                  className="h-9 w-full text-right tabular-nums"
                  aria-label="Amount to move"
                />
                <span className="block text-xs text-ink-2">
                  {moveSourceCap === null
                    ? "New money raises the total budget by this amount."
                    : `${moveFrom === "reserve" ? "Reserve" : platformLabel(moveFrom)} holds ${usd(moveSourceCap)}.`}
                </span>
              </label>
              <div className="space-y-1">
                <span className="text-xs text-ink-2">To platform</span>
                <Select value={movePlatform} onValueChange={setMovePlatform}>
                  <SelectTrigger className="h-9 w-full" aria-label="Platform to move money to">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activePlatforms.map((p) => (
                      <SelectItem key={p} value={p}>
                        <PlatformName platform={p} />
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <SheetFooter className="flex-row justify-end gap-2 border-t border-line px-4 py-3">
              <Button type="button" variant="ghost" onClick={() => setMoveOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={doMove}>
                Move money
              </Button>
            </SheetFooter>
          </SheetContent>
        </Sheet>
      </div>
    </div>
  );
}

/** Below this share a segment keeps its colour but drops its inline label. */
const LABEL_MIN_SHARE = 6;

/**
 * One horizontal stacked bar of the TOTAL: the planned platforms in
 * `ALL_PLATFORMS` order, each in its platform colour, then the reserve LAST as
 * a dashed outline rather than a fill — Today hero bar's grammar, so
 * the two pages read alike (the reserve is money held back, not a track).
 * Below it, a legend row that wraps on a phone. The bar says the split in
 * words for a screen reader.
 */
function CompositionBar({
  total,
  platforms,
  reserve,
  taken = {},
  reserveTaken = 0,
  onTop = 0,
  fmt,
}: {
  total: number;
  platforms: ReadonlyArray<{ platform: (typeof ALL_PLATFORMS)[number]; amount: number }>;
  reserve: number;
  /** What extra costs take from each platform: drawn hatched, at its end. */
  taken?: Readonly<Record<string, number>>;
  reserveTaken?: number;
  /** Extra costs paid on top: outside the bar, since they lower nothing in it. */
  onTop?: number;
  fmt: (usd: number) => string;
}) {
  if (total <= 0) return null;
  const share = (amount: number) => pctShare(amount, total) ?? 0;
  const segments = [
    ...platforms.map((p) => ({
      key: p.platform as string,
      label: PLATFORM_LABEL[p.platform],
      amount: p.amount,
      taken: Math.min(p.amount, taken[p.platform] ?? 0),
      color: PLATFORM_COLOR[p.platform],
      reserve: false,
    })),
    ...(reserve > 0
      ? [
          {
            key: "reserve",
            label: "Reserve",
            amount: reserve,
            taken: Math.min(reserve, reserveTaken),
            color: null,
            reserve: true,
          },
        ]
      : []),
  ];
  const fromPlan = round2(segments.reduce((sum, s) => sum + s.taken, 0));
  const words = `${fmt(total)} in all: ${segments
    .map(
      (s) =>
        `${s.label} ${fmt(s.amount)} (${pct1(share(s.amount) / 100)})${s.taken > 0 ? `, of it ${fmt(s.taken)} for extra costs` : ""}`,
    )
    .join(", ")}${onTop > 0 ? `; ${fmt(onTop)} of extra costs on top` : ""}`;
  return (
    <div className="space-y-2">
      <div role="img" aria-label={words} title={words} className="flex h-7 w-full gap-0.5">
        {segments.map((s) => {
          const pct = share(s.amount);
          return (
            // Each segment is a container: the label shows only once the
            // segment is wide enough for it (the % past ~2.75rem, the name past
            // ~7rem), so a phone never shows a clipped "7…" — the legend below
            // carries every name and number regardless.
            <div
              key={s.key}
              className={cn(
                "@container relative flex min-w-0 items-center justify-center overflow-hidden rounded-md text-[10px] font-medium",
                s.reserve
                  ? "border border-dashed border-line-2 text-ink-2"
                  : "text-on-fill",
              )}
              style={{ width: `${pct}%`, ...(s.color && { background: s.color, color: onFill(s.color) }) }}
            >
              {s.taken > 0 && (
                <span
                  aria-hidden
                  className="absolute inset-y-0 right-0 min-w-1"
                  style={{ width: `${(s.taken / s.amount) * 100}%`, background: hatch(s.color ?? "var(--ink-3)") }}
                />
              )}
              {pct >= LABEL_MIN_SHARE && (
                <span className="relative hidden items-center gap-1 whitespace-nowrap px-1.5 tabular-nums @min-[2.75rem]:inline-flex">
                  <span className="hidden items-center gap-1 @min-[7rem]:inline-flex">
                    {!s.reserve && <PlatformLogo platform={s.key} />}
                    {s.label}
                  </span>
                  {pct1(pct / 100)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {segments.map((s) => (
          <li key={s.key} className="inline-flex items-center gap-1.5">
            {s.reserve ? (
              <span
                className="h-2 w-2 shrink-0 rounded-full border border-dashed border-line-2"
                aria-hidden
              />
            ) : (
              <PlatformLogo platform={s.key} />
            )}
            <span className="text-ink-2">{s.label}</span>
            <span className="font-semibold tabular-nums text-ink">{pct1(share(s.amount) / 100)}</span>
          </li>
        ))}
        {fromPlan + onTop > 0 && (
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-3 shrink-0 rounded-xs" style={{ background: hatch("var(--ink-2)") }} />
            <span className="text-ink-2">Extra costs</span>
            <span className="font-semibold tabular-nums text-ink">
              {[fromPlan > 0 ? fmt(fromPlan) : null, onTop > 0 ? `+ ${fmt(onTop)} on top` : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </li>
        )}
      </ul>
    </div>
  );
}

/** A cost's money: its source's colour, hatched. The one pattern for it. */
const hatch = (color: string): string =>
  `repeating-linear-gradient(135deg, color-mix(in srgb, ${color} 62%, var(--surface)) 0 3px, color-mix(in srgb, ${color} 20%, var(--surface)) 3px 6px)`;

/** A platform's row: name · bar · what is left for ads; on a phone the bar drops under. */
const PLAN_ROW =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(8rem,11rem)_minmax(0,1fr)_9rem]";

/** The plan as one bar in two parts: ad money solid, what extra costs take hatched. */
function PlanBar({
  ads,
  taken,
  of,
  color,
  className,
}: {
  ads: number;
  taken: number;
  /** The amount a full-width bar stands for (the biggest platform's plan). */
  of: number;
  color: string;
  className?: string;
}) {
  const width = (v: number) => `${of > 0 ? Math.min(100, Math.max(0, (v / of) * 100)) : 0}%`;
  return (
    <span aria-hidden className={cn("flex h-2 overflow-hidden rounded-full bg-surface-3", className)}>
      <span className="h-full" style={{ width: width(ads), background: color }} />
      {taken > 0 && <span className="h-full min-w-1.5" style={{ width: width(taken), background: hatch(color) }} />}
    </span>
  );
}

/**
 * The sum under a platform or the reserve, written out: the plan and its share,
 * then what extra costs took from it as ONE figure. Which costs, and how much
 * each, is in the hover and for a reader: a cost off the whole budget leaves a
 * slice in every row, and naming each one in each row would bury the sum.
 */
function CostSum({
  lines,
  fmt,
  plan,
  share,
  more,
  className,
}: {
  lines: readonly SourceCostLine[];
  fmt: (usd: number) => string;
  /** The full plan, printed when something is taken from it. */
  plan?: string;
  share?: string;
  /** Other things taken, after the costs. */
  more?: ReadonlyArray<{ amount: number; name: string }>;
  className?: string;
}) {
  const live = lines.filter((l) => !l.cancelled);
  const taken = round2(live.reduce((sum, l) => sum + l.amount, 0));
  if (!plan && !share && taken <= 0 && !more?.length) return null;
  const which = live.map((l) => `${l.name} ${fmt(l.amount)}`).join(", ");
  return (
    <p className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs text-ink-2", className)}>
      {(plan || share) && (
        <span className="tabular-nums">
          {plan && (
            <>
              Plan <span className="font-semibold text-ink">{plan}</span>
              {share && " · "}
            </>
          )}
          {share}
        </span>
      )}
      {taken > 0 && (
        <span className="tabular-nums" title={which}>
          − {fmt(taken)} extra costs<span className="sr-only">: {which}</span>
        </span>
      )}
      {(more ?? []).map((l, i) => (
        <span key={i} className="tabular-nums">
          − {fmt(l.amount)} {l.name}
        </span>
      ))}
    </p>
  );
}

/** A split row's one grid: the platform's and its stages' figures share columns. */
const SPLIT_ROW =
  "grid grid-cols-[minmax(0,1fr)_3.5rem_7rem] items-center gap-x-3 sm:grid-cols-[minmax(8rem,14rem)_minmax(0,1fr)_3.5rem_8rem]";

/**
 * The editor's platform row, once it has room: switch · name · share and amount
 * · bar · the four past figures. Narrower, the same children wrap.
 */
const EDIT_ROW =
  "@3xl:grid @3xl:grid-cols-[2.75rem_minmax(7rem,1.2fr)_12.5rem_minmax(3rem,1fr)_3.5rem_3.5rem_5rem_3.5rem] @3xl:items-center @3xl:gap-x-3";
/** Its stages, in the same grammar. */
const STAGE_ROW =
  "@3xl:grid @3xl:grid-cols-[minmax(6rem,8rem)_12.5rem_minmax(3rem,1fr)_minmax(10rem,auto)] @3xl:items-center @3xl:gap-x-3";

/** One past figure under its header; the words are for a screen reader. */
function PastCell({ name, window, children }: { name: string; window: string; children: ReactNode }) {
  return (
    <span className="hidden text-right text-[13px] font-semibold tabular-nums text-ink @3xl:block">
      <span className="sr-only">
        {window}, {name}:{" "}
      </span>
      {children}
    </span>
  );
}

/** A stage's past, in one line: ROAS · CPA · purchases. */
function stagePast(f: PastFigures | undefined): string {
  if (!f || f.spend <= 0) return "—";
  return [
    fmtRoas(f.roas),
    f.cpa === null ? "—" : usd(f.cpa),
    f.purchases === null ? "—" : int(f.purchases),
  ].join(" · ");
}

/** What this edit has changed so far, said the way the history says a save. */
export function unsavedWords(baseline: string, draft: Draft): string {
  const [was] = JSON.parse(baseline) as [Draft];
  const shown = (raw: string | undefined) => `${Number(parse(raw).toFixed(1))}%`;
  const moved = ALL_PLATFORMS.filter(
    (p) => shown(was.platformShares[p]) !== shown(draft.platformShares[p]),
  ).map((p) => `${platformLabel(p)} ${shown(was.platformShares[p])} → ${shown(draft.platformShares[p])}`);
  const parts = [
    ...(parse(was.total) !== parse(draft.total) ? [`total ${usd(parse(was.total))} → ${usd(parse(draft.total))}`] : []),
    ...moved,
    ...(shown(was.reserveShare) !== shown(draft.reserveShare)
      ? [`reserve ${shown(was.reserveShare)} → ${shown(draft.reserveShare)}`]
      : []),
    ...(parse(was.revenue) !== parse(draft.revenue)
      ? [`revenue target ${sar(parse(was.revenue))} → ${sar(parse(draft.revenue))}`]
      : []),
  ];
  if (parts.length === 0) return "Unsaved changes";
  return `Unsaved: ${parts.slice(0, 2).join(", ")}${parts.length > 2 ? ` and ${parts.length - 2} more` : ""}`;
}

/** A share as a short bar, in its platform's colour; the figure beside it says it. */
function ShareBar({
  share,
  color,
  small = false,
  className,
}: {
  /** Percent, 0–100. */
  share: number;
  color: string;
  small?: boolean;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("overflow-hidden rounded-full bg-surface-3", small ? "h-1.5" : "h-2", className)}>
      <span
        className="block h-full rounded-full"
        style={{ width: `${Math.min(100, Math.max(0, share))}%`, background: color }}
      />
    </span>
  );
}

/** One of the two numbers a month is planned from. */
function BigFigure({
  label,
  value,
  explain,
}: {
  label: string;
  value: string;
  /** Explanation mode: how this figure is worked out, and its parts. */
  explain?: { k: ExplainKey; steps?: readonly ExplainStep[] };
}) {
  return (
    <div className="@container min-w-0">
      <span className="block text-xs text-ink-2">{label}</span>
      <span
        className="mt-1 block whitespace-nowrap font-display leading-tight tabular-nums text-ink"
        style={{ fontSize: displayValueFontSize(value, "2rem") }}
      >
        {explain ? (
          <Explain k={explain.k} value={value} steps={explain.steps}>
            {value}
          </Explain>
        ) : (
          value
        )}
      </span>
    </div>
  );
}

/** A label and its figure, wrapping as one unit at 375px. */
function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <span className="whitespace-nowrap">
      <span className="text-xs text-ink-2">{label}</span>{" "}
      <span className={cn("text-sm tabular-nums", strong ? "font-medium text-ink" : "text-ink-2")}>
        {value}
      </span>
    </span>
  );
}

/** A running month's platform, while it is re-planned: spent so far, and what that leaves. */
function PlatformSoFar({
  kept,
  month,
  spent,
  taken,
}: {
  /** Money on the kept days; null = none are kept. */
  kept: number | null;
  /** The platform's whole month as this draft has it. */
  month: number;
  spent: number;
  /** What extra costs take from it. */
  taken: number;
}) {
  const left = round2(month - taken - spent);
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1">
      {kept !== null && <Figure label="Whole month" value={usd(month)} strong />}
      <Figure label="Spent" value={usd(spent)} />
      {taken > 0 && <Figure label="Extra costs" value={usd(taken)} />}
      <Figure label={left < 0 ? "Over" : "Left"} value={usd(Math.abs(left))} strong />
    </p>
  );
}
