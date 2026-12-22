"use client";

import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "@/lib/brand-nav";
import {
  CalendarDays,
  Film,
  Image as ImageIcon,
  Layers,
  Check,
  Loader2,
  RotateCcw,
  Star,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LazyCalendar, calendarIntent } from "@/components/ui/lazy-calendar";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ThumbnailUpload } from "@/components/creative/thumbnail-upload";
import { AngleMultiSelect } from "@/components/creative/angle-multi-select";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes-guard";
import { StatusBadge } from "@/components/creative/status-badge";
import { SourceLinkControl } from "@/components/creative/source-link-control";
import {
  patchCreative,
  setCreativeTermination,
} from "@/app/actions/creative";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { useCan } from "@/components/auth/permissions-context";
import { creativeTypeEnum } from "@/lib/enums";
import { ALL_PLATFORMS, PLATFORM_COLOR, PLATFORM_LABEL } from "@/lib/palette";
import { isoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StagePicker } from "@/components/creative/stage-picker";
import type { CreativeDetail } from "@/db/queries/creatives";
import type {
  CreativeStatusResult,
  Platform,
  PlatformStatus,
} from "@/lib/creative-status";
import { useNavTransition } from "@/lib/nav-progress";

type Type = CreativeDetail["type"];

const TYPE_LABEL: Record<Type, string> = {
  video: "Video",
  image: "Image",
  slides: "Slides",
};

const TYPE_ICON: Record<Type, React.ComponentType<{ className?: string }>> = {
  video: Film,
  image: ImageIcon,
  slides: Layers,
};

// Local-date <-> ISO helpers (avoid UTC off-by-one on the calendar).
function parseISO(s: string | null): Date | undefined {
  if (!s) return undefined;
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}
function fmtISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function sameSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sb = new Set(b);
  return a.every((x) => sb.has(x));
}

type Draft = {
  name: string;
  productId: string;
  type: Type;
  thumbnailUrl: string | null;
  launchDate: string | null;
  priority: number | null;
  stages: string[];
  angles: string[];
};

/** What changed between the saved creative and the drafts — the next save. */
function diffDraft(draft: Draft, saved: Draft): Partial<Draft> {
  const out: Partial<Draft> = {};
  if (draft.name !== saved.name) out.name = draft.name;
  if (draft.productId !== saved.productId) out.productId = draft.productId;
  if (draft.type !== saved.type) out.type = draft.type;
  if (draft.thumbnailUrl !== saved.thumbnailUrl) out.thumbnailUrl = draft.thumbnailUrl;
  if (draft.launchDate !== saved.launchDate) out.launchDate = draft.launchDate;
  if (draft.priority !== saved.priority) out.priority = draft.priority;
  if (!sameSet(draft.stages, saved.stages)) out.stages = draft.stages;
  if (!sameSet(draft.angles, saved.angles)) out.angles = draft.angles;
  return out;
}

/** A pick saves this long after the last change, so a run of chip clicks is one save. */
const SAVE_DELAY_MS = 400;

/**
 * The creative's details (2026-12, Ads list 4.7–4.8): one compact block — a
 * small thumbnail beside the name and a grid of fields — so the results get
 * the room. EVERY FIELD SAVES ON ITS OWN when the user finishes it: a pick
 * (product, type, date, priority, stage, angle, thumbnail) a moment after the
 * last change, the name on Enter or when it loses focus. There is no Save
 * button; a small line says Saving… / Saved, and a failed save keeps the
 * edit on screen with a Retry (the house rule: an editor keeps its input).
 */
export function CreativeDetailHeader({
  creative,
  status,
  terminated,
  allAngles,
  products,
}: {
  creative: CreativeDetail;
  /** Dynamic status (general + per-platform), computed by the page. */
  status: CreativeStatusResult;
  /** Platforms this creative is manually terminated on. */
  terminated: Platform[];
  allAngles: string[];
  products: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const canEdit = useCan("creative.edit");
  const [isPending, startTransition] = useTransition();
  // Navigations show the progress bar (W3-6).
  const [, startNav] = useNavTransition();
  const [dateOpen, setDateOpen] = useState(false);

  // Read-only viewers see the same layout with every control disabled (the
  // server rejects a patch regardless — this is just UX). An editor keeps
  // editing while a save is in flight: the next change rides the next save.
  const locked = !canEdit;
  const fid = useId();

  const initial: Draft = {
    name: creative.name,
    productId: creative.productId,
    type: creative.type,
    thumbnailUrl: creative.thumbnailUrl,
    launchDate: creative.launchDate,
    priority: creative.priority,
    stages: creative.stages,
    angles: creative.angles,
  };
  // The saved creative, and the drafts. `draft.name` is the COMMITTED name;
  // the input's text is `nameInput` until Enter or blur commits it.
  const [saved, setSaved] = useState<Draft>(initial);
  const [draft, setDraft] = useState<Draft>(initial);
  const [nameInput, setNameInput] = useState(creative.name);
  const [failed, setFailed] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [savedOnce, setSavedOnce] = useState(false);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setFailed(false);
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const nameTrimmed = nameInput.trim();
  const commitName = () => {
    if (nameTrimmed === "") return; // the field says why; nothing saves
    setNameInput(nameTrimmed);
    if (nameTrimmed !== draft.name) {
      setNameError(null);
      set("name", nameTrimmed);
    }
  };

  const patch = useMemo(() => diffDraft(draft, saved), [draft, saved]);
  const waiting = Object.keys(patch).length > 0;
  const dirty = waiting || nameTrimmed !== draft.name;

  // Save what changed, a moment after the last change — one save at a time.
  useEffect(() => {
    if (!canEdit || isPending || failed || !waiting) return;
    const timer = setTimeout(() => {
      const sent = patch;
      startTransition(async () => {
        const res = await safeAction(() => patchCreative({ id: creative.id, ...sent }));
        if (!res.ok) {
          // The edit stays on screen; Retry (or the next change) sends it again.
          setFailed(true);
          const fieldError = "fieldErrors" in res ? res.fieldErrors?.name : undefined;
          if (fieldError) setNameError(fieldError);
          toastActionFailure(fieldError ? { ...res, error: fieldError } : res, "Couldn't save");
          return;
        }
        const newName = res.name ?? sent.name ?? saved.name;
        setSaved((s) => ({ ...s, ...sent, name: sent.name !== undefined ? newName : s.name }));
        setSavedOnce(true);
        // The detail URL is keyed on the name — a rename follows it, once the
        // router is done with the action (the action skips its revalidation
        // for a rename; lib/router-queue.ts).
        if (sent.name !== undefined && newName !== saved.name) {
          await actionSettled();
          startNav(() => router.replace(`/library/${encodeURIComponent(newName)}`));
        }
      });
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // `saved` and `patch` move together; the effect re-runs when either does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patch, isPending, failed, canEdit]);

  const discard = () => {
    setDraft(saved);
    setNameInput(saved.name);
    setFailed(false);
    setNameError(null);
  };

  const saveState = !canEdit ? null : failed ? (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-neg">
      Not saved
      <button
        type="button"
        onClick={() => setFailed(false)}
        className="inline-flex items-center gap-1 text-ink-2 hover:text-ink underline-offset-2 hover:underline"
      >
        <RotateCcw className="w-3 h-3" />
        Retry
      </button>
    </span>
  ) : isPending || waiting ? (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-3">
      <Loader2 className="w-3 h-3 animate-spin" />
      Saving…
    </span>
  ) : savedOnce ? (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-3" role="status">
      <Check className="w-3 h-3" />
      Saved
    </span>
  ) : null;

  return (
    <div className="@container space-y-4">
      {/* Leaving before a change reached the server asks first (the house guard). */}
      <UnsavedChangesGuard
        dirty={canEdit && dirty}
        onDiscard={discard}
        description="Your last edit to this creative has not been saved yet."
      />

      {/* Two columns by the BLOCK's width, not the viewport's: with the
          comment panel docked the page is narrow. A small thumbnail column so
          the fields get the width, and the block stays short (4.7). */}
      <div className="grid grid-cols-1 @[40rem]:grid-cols-[160px_1fr] gap-5">
        {/* Thumbnail + source link */}
        <div className="space-y-1.5 max-w-[260px]">
          <ThumbnailUpload
            value={draft.thumbnailUrl}
            onChange={(v) => set("thumbnailUrl", v)}
            disabled={locked}
          />
          {canEdit && (
            <p className="text-[10px] text-ink-2 px-0.5">
              Click or drag to {draft.thumbnailUrl ? "replace" : "add"}.
            </p>
          )}
          <div className="pt-1">
            <SourceLinkControl
              creativeId={creative.id}
              initialLink={creative.sourceLink}
            />
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          {/* Name + read-only dynamic status + the save line */}
          <Field
            label="Creative name"
            htmlFor={`${fid}-name`}
            aside={
              <span className="inline-flex items-center gap-3">
                {saveState}
                <StatusBadge status={status.general} />
              </span>
            }
            error={nameTrimmed === "" ? "Name can\u2019t be empty." : nameError}
          >
            <input
              id={`${fid}-name`}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                setNameError(null);
              }}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  setNameInput(draft.name);
                  e.currentTarget.blur();
                }
              }}
              disabled={locked}
              placeholder="Creative name"
              dir="auto"
              className={cn(
                "w-full bg-transparent font-display text-3xl tracking-tight text-ink",
                "border-b border-line focus:border-brand focus:outline-none pb-1 transition-colors",
                "disabled:opacity-60",
              )}
            />
          </Field>

          {/* Product · Type · Launch date · Priority */}
          <div className="grid grid-cols-1 @[28rem]:grid-cols-2 @[56rem]:grid-cols-4 gap-x-6 gap-y-4">
            <Field label="Product" htmlFor={`${fid}-product`}>
              <Select
                value={draft.productId}
                onValueChange={(v) => set("productId", v)}
                disabled={locked}
              >
                <SelectTrigger id={`${fid}-product`} className="h-8 text-xs w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {products.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Type" htmlFor={`${fid}-type`}>
              <Select
                value={draft.type}
                onValueChange={(v) => set("type", v as Type)}
                disabled={locked}
              >
                <SelectTrigger id={`${fid}-type`} className="h-8 text-xs w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {creativeTypeEnum.map((t) => {
                    const Icon = TYPE_ICON[t];
                    return (
                      <SelectItem key={t} value={t} className="text-xs">
                        <span className="inline-flex items-center gap-2">
                          <Icon className="w-3 h-3" />
                          {TYPE_LABEL[t]}
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </Field>

            {/* Launch date — one name everywhere (2026-12) */}
            <Field label="Launch date">
              <div className="flex items-center gap-1.5">
                <Popover open={dateOpen} onOpenChange={setDateOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      {...calendarIntent}
                      disabled={locked}
                      className={cn(
                        "inline-flex items-center gap-2 h-8 px-3 rounded-md border text-xs transition-colors disabled:opacity-60",
                        draft.launchDate
                          ? "border-brand/50 text-ink bg-brand-soft"
                          : "border-line text-ink-2 bg-surface hover:bg-surface-2 hover:text-ink",
                      )}
                    >
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span className="tabular-nums">
                        {draft.launchDate ? isoDate(draft.launchDate) : "Set a date"}
                      </span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-auto p-0">
                    <LazyCalendar
                      mode="single"
                      selected={parseISO(draft.launchDate)}
                      defaultMonth={parseISO(draft.launchDate) ?? new Date()}
                      onSelect={(d) => {
                        set("launchDate", d ? fmtISO(d) : null);
                        setDateOpen(false);
                      }}
                    />
                  </PopoverContent>
                </Popover>
                {draft.launchDate && (
                  <button
                    type="button"
                    onClick={() => set("launchDate", null)}
                    disabled={locked}
                    className="inline-flex items-center justify-center h-8 w-8 rounded-md border border-line text-ink-3 hover:text-neg transition-colors disabled:opacity-60"
                    aria-label="Clear launch date"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </Field>

            {/* Priority — the team's manual importance judgment (1–3, 3 =
             *  highest). NULL = unrated. Distinct from the computed "Rate". */}
            <Field label="Priority">
              <PriorityControl
                value={draft.priority}
                onChange={(v) => set("priority", v)}
                disabled={locked}
                readOnly={!canEdit}
              />
            </Field>
          </div>

          {/* Stage · Angles */}
          <div className="grid grid-cols-1 @[56rem]:grid-cols-2 gap-x-6 gap-y-4">
            {/* Stage — the team's MANUAL declaration of where this creative
             *  sits in the funnel. Never derived from the campaign objective
             *  it runs under or from where it spends. */}
            <Field label="Stage">
              <StagePicker
                value={draft.stages}
                onChange={(v) => set("stages", v)}
                disabled={locked}
              />
            </Field>

            <Field label="Angles">
              <AngleMultiSelect
                value={draft.angles}
                onChange={(v) => set("angles", v)}
                allAngles={allAngles}
                disabled={locked}
              />
            </Field>
          </div>

          {/* Per-platform status + termination lever */}
          <PlatformStatusSection
            creativeId={creative.id}
            perPlatform={status.perPlatform}
            terminated={terminated}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Manual PRIORITY control — three `Star` icons (3 = highest), the team's own
 * judgment of importance, independent of performance (never conflate with the
 * computed "Rate"). Click an icon to set that priority; click the currently-set
 * one again to clear back to NULL (unrated — all three empty). A `radiogroup`;
 * the value saves on its own like every other field (2026-12, 4.8). Read-only viewers see the icons statically (disabled, no
 * hover/pointer).
 */
function PriorityControl({
  value,
  onChange,
  disabled,
  readOnly,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Disabled while a save is in flight OR for read-only viewers. */
  disabled: boolean;
  /** True when the user lacks creative.edit — static, no hover/pointer. */
  readOnly: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Priority" className="flex items-center gap-1">
      {[1, 2, 3].map((n) => {
        const filled = value != null && n <= value;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`Priority ${n} of 3`}
            disabled={disabled}
            onClick={() => onChange(value === n ? null : n)}
            className={cn(
              "rounded-sm p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand",
              readOnly ? "cursor-default" : "cursor-pointer hover:opacity-80",
            )}
          >
            <Star
              className={cn(
                "w-4 h-4",
                filled ? "text-warn fill-current" : "text-ink-3",
              )}
            />
          </button>
        );
      })}
      {/* Announce the current value (and the cleared "Unrated" state) to SRs. */}
      <span className="sr-only" aria-live="polite">
        {value == null ? "Unrated" : `Priority ${value} of 3`}
      </span>
    </div>
  );
}

/**
 * Per-platform status rows + the manual Terminate / Reactivate lever. Each
 * platform with presence (it ran or is terminated) shows its derived status
 * badge and a button to flip its termination. A creative with no presence at
 * all reads "New" and shows a short note instead of controls.
 */
function PlatformStatusSection({
  creativeId,
  perPlatform,
  terminated,
}: {
  creativeId: string;
  perPlatform: Partial<Record<Platform, PlatformStatus>>;
  terminated: Platform[];
}) {
  const canEdit = useCan("creative.edit");
  const [open, setOpen] = useState(false);

  return (
    <Field label="Platform status">
      {/* All 5 platforms in one row, compact chips. */}
      <div className="flex flex-wrap gap-2">
        {ALL_PLATFORMS.map((p) => {
          const s = perPlatform[p];
          const color = PLATFORM_COLOR[p];
          return (
            <div
              key={p}
              className="flex items-center gap-2 rounded-md border border-line bg-surface pl-2.5 pr-3 py-1.5"
              style={{ borderLeftColor: color, borderLeftWidth: 3 }}
            >
              <span className="text-xs font-medium whitespace-nowrap" style={{ color }}>
                {PLATFORM_LABEL[p]}
              </span>
              <StatusBadge status={s ?? "new"} />
            </div>
          );
        })}
      </div>
      {canEdit && (
        <>
          <div className="pt-0.5">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setOpen(true)}
              className="text-[11px] text-ink-3 hover:text-neg -ml-2"
            >
              Terminate / reactivate…
            </Button>
          </div>
          <TerminationDialog
            creativeId={creativeId}
            terminated={terminated}
            open={open}
            onOpenChange={setOpen}
          />
        </>
      )}
    </Field>
  );
}

/**
 * The deliberate, rare termination control. Lists every platform with a toggle
 * (checked = Terminated); the user picks which platforms to terminate or
 * reactivate, then applies. Termination is sticky and overrides the automatic
 * Active/Pause status until reactivated.
 */
function TerminationDialog({
  creativeId,
  terminated,
  open,
  onOpenChange,
}: {
  creativeId: string;
  terminated: Platform[];
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const original = useMemo(() => new Set(terminated), [terminated]);
  const [picked, setPicked] = useState<Set<Platform>>(() => new Set(terminated));

  // Re-sync when the dialog (re)opens or the server state changes.
  useEffect(() => {
    if (open) setPicked(new Set(terminated));
  }, [open, terminated]);

  const toggle = (p: Platform) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const changes = ALL_PLATFORMS.filter(
    (p) => original.has(p) !== picked.has(p),
  );

  const apply = () => {
    if (changes.length === 0) {
      onOpenChange(false);
      return;
    }
    startTransition(async () => {
      // ONE call for every platform changed — one render per action.
      const res = await safeAction(() =>
        setCreativeTermination({
          creativeId,
          changes: changes.map((p) => ({ platform: p, terminated: picked.has(p) })),
        }),
      );
      if (!res.ok) {
        toastActionFailure(res, "Couldn't update termination");
        return;
      }
      // The call revalidated: the page arrived re-rendered in its response.
      toast.success("Termination updated");
      onOpenChange(false);
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (pending) return; // don't allow closing mid-save
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Terminate creative</DialogTitle>
          <DialogDescription>
            Pick the platforms to terminate. Terminated platforms stay
            Terminated (ignoring spend) until you reactivate them here.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          {ALL_PLATFORMS.map((p) => {
            const checked = picked.has(p);
            return (
              <label
                key={p}
                className="flex items-center gap-2.5 rounded-md px-2 py-2 hover:bg-surface-2 cursor-pointer"
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => toggle(p)}
                  disabled={pending}
                />
                <span className="text-sm text-ink">{PLATFORM_LABEL[p]}</span>
                {original.has(p) && (
                  <span className="ml-auto text-eyebrow text-neg">
                    Terminated
                  </span>
                )}
              </label>
            );
          })}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={apply} disabled={pending}>
            {pending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              `Apply${changes.length ? ` (${changes.length})` : ""}`
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
