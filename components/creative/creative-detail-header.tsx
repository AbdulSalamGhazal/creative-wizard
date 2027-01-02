"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "@/lib/brand-nav";
import { CalendarDays, Check, Loader2, X } from "lucide-react";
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
import { Explain, ExplainSign } from "@/components/explain/explain";
import { STATUS_LABEL } from "@/lib/creative-status";
import { SourceLinkControl } from "@/components/creative/source-link-control";
import { NotesPanel } from "@/components/creative/notes-panel";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { useExplainMode } from "@/components/explain/explain-mode";
import { NOTES_MAX } from "@/lib/creative-fields";
import { disarmBackGuard, leaveFreely } from "@/lib/unsaved-guard";
import { changedLabels, diffCreativeDraft as diffDraft, type CreativeDraft as Draft } from "@/lib/creative-draft";
import {
  patchCreative,
  setCreativeTermination,
} from "@/app/actions/creative";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { useCan } from "@/components/auth/permissions-context";
import { creativeTypeEnum } from "@/lib/enums";
import { ALL_PLATFORMS } from "@/lib/palette";
import { isoDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { panelClass } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StagePicker } from "@/components/creative/stage-picker";
import { PriorityControl } from "@/components/creative/priority-control";
import type { CreativeDetail } from "@/db/queries/creatives";
import type {
  CreativeStatusResult,
  Platform,
  PlatformStatus,
} from "@/lib/creative-status";
import { useNavTransition } from "@/lib/nav-progress";

type Type = Draft["type"];

const TYPE_LABEL: Record<Type, string> = {
  video: "Video",
  image: "Image",
  slides: "Slides",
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
/** The mark on a changed field's label: not saved yet. */
function Unsaved({ on }: { on: boolean }) {
  if (!on) return null;
  return (
    <span className="inline-flex items-center" title="Not saved yet">
      <span aria-hidden className="size-1.5 rounded-full bg-warn" />
      <span className="sr-only">Not saved yet</span>
    </span>
  );
}

/**
 * The creative's details: one compact block — a small thumbnail beside the
 * name and a grid of fields — so the results get the room.
 *
 * NOTHING SAVES BY ITSELF (2026-12-28, user decision; it replaced the
 * per-field auto-save of 2026-12 "Ads list 4.8"). Every field — the picture,
 * the source link and the notes too — edits ONE draft; a changed field wears
 * a dot, and a bar rises at the bottom of the window with what changed,
 * Discard and Save. Save is one `patchCreative` call carrying only what
 * changed. A failed save keeps the draft on screen and says why. Leaving with
 * a dirty draft asks first (`UnsavedChangesGuard`, strict): Keep editing /
 * Discard / Save.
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
  const [isPending, setPending] = useState(false);
  // Navigations show the progress bar (W3-6).
  const [, startNav] = useNavTransition();
  const [dateOpen, setDateOpen] = useState(false);

  // Read-only viewers see the same layout with every control disabled (the
  // server rejects a patch regardless — this is just UX).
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
    notes: creative.notes ?? "",
    sourceLink: creative.sourceLink,
  };
  // The saved creative, and the draft. The name is typed into `nameInput`;
  // the draft's name is that text, trimmed.
  const [saved, setSaved] = useState<Draft>(initial);
  const [fields, setFields] = useState<Draft>(initial);
  const [nameInput, setNameInput] = useState(creative.name);
  const [failure, setFailure] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setFailure(null);
    setFieldErrors((e) => (key in e ? { ...e, [key]: "" } : e));
    setFields((d) => ({ ...d, [key]: value }));
  };

  const nameTrimmed = nameInput.trim();
  const nameEmpty = nameTrimmed === "";
  // An emptied name is a change too (the bar shows, Save says why it can't).
  const draft = useMemo<Draft>(() => ({ ...fields, name: nameTrimmed }), [fields, nameTrimmed]);
  const patch = useMemo(() => diffDraft(draft, saved), [draft, saved]);
  const changed = useMemo(() => changedLabels(patch), [patch]);
  const dirty = canEdit && changed.length > 0;
  const notesTooLong = draft.notes.length > NOTES_MAX;
  const blocked = nameEmpty
    ? "The name can\u2019t be empty"
    : notesTooLong
      ? "The notes are too long"
      : null;

  /**
   * Save the draft: ONE call with only what changed. Resolves true when it is
   * saved. `follow: false` (the leave dialog) skips following a rename to its
   * new URL — the person is going somewhere else.
   */
  const save = async ({ follow = true }: { follow?: boolean } = {}): Promise<boolean> => {
    if (!dirty || isPending) return !dirty;
    if (blocked) {
      setFailure(blocked);
      return false;
    }
    const sent = patch;
    const before = saved;
    setPending(true);
    setFailure(null);
    const res = await safeAction(() => patchCreative({ id: creative.id, ...sent }));
    setPending(false);
    if (!res.ok) {
      // The draft stays on screen; the bar and the field say why.
      const errors = ("fieldErrors" in res ? res.fieldErrors : undefined) ?? {};
      setFieldErrors(errors);
      const why = errors.name === "Already in use" ? "Another creative already has this name" : res.error;
      setFailure(why ?? "Couldn\u2019t save");
      toastActionFailure({ ...res, error: why ?? res.error }, "Couldn\u2019t save");
      return false;
    }
    const newName = res.name ?? sent.name ?? before.name;
    setSaved({ ...before, ...sent, name: sent.name !== undefined ? newName : before.name });
    setFieldErrors({});
    setNameInput((n) => n.trim());
    toast.success("Saved");
    // The detail URL is keyed on the name — a rename follows it, once the
    // router is done with the action (the action skips its revalidation for a
    // rename; lib/router-queue.ts) and the guard's Back entry is gone.
    if (follow && sent.name !== undefined && newName !== before.name) {
      await actionSettled();
      await disarmBackGuard();
      leaveFreely(() => startNav(() => router.replace(`/library/${encodeURIComponent(newName)}`)));
    }
    return true;
  };

  const discard = () => {
    setFields(saved);
    setNameInput(saved.name);
    setFailure(null);
    setFieldErrors({});
  };

  const nameError = nameEmpty ? "Name can\u2019t be empty." : fieldErrors.name || null;

  return (
    <div className={cn(panelClass(), "@container space-y-5")}>
      {/* Leaving with unsaved changes asks first — links, ⌘K, Back (the house guard, strict). */}
      <UnsavedChangesGuard
        strict
        dirty={dirty}
        onDiscard={discard}
        onSave={() => save({ follow: false })}
        changes={changed}
        description={
          changed.length === 1
            ? "This creative has 1 change that is not saved."
            : `This creative has ${changed.length} changes that are not saved.`
        }
      />
      {dirty && (
        <SaveBar
          changed={changed}
          failure={failure}
          blocked={blocked}
          pending={isPending}
          onDiscard={discard}
          onSave={() => void save()}
        />
      )}

      {/* Two columns by the BLOCK's width, not the viewport's: with the
          comment panel docked the page is narrow. A small thumbnail column so
          the fields get the width, and the block stays short (4.7). */}
      <div className="grid grid-cols-1 @[40rem]:grid-cols-[180px_1fr] gap-6">
        {/* Thumbnail + source link */}
        <div className="space-y-1.5 max-w-[260px]">
          <ThumbnailUpload
            value={draft.thumbnailUrl}
            onChange={(v) => set("thumbnailUrl", v)}
            disabled={locked}
          />
          {canEdit && (
            <p className="flex items-center gap-1.5 px-0.5 text-[10px] text-ink-2">
              Click or drag to {draft.thumbnailUrl ? "replace" : "add"}.
              <Unsaved on={"thumbnailUrl" in patch} />
            </p>
          )}
          <div className="flex items-start gap-1.5 pt-1">
            <SourceLinkControl
              value={draft.sourceLink}
              onChange={(v) => set("sourceLink", v)}
              error={fieldErrors.sourceLink || null}
            />
            {"sourceLink" in patch && (
              <span className="flex h-8 items-center">
                <Unsaved on />
              </span>
            )}
          </div>
        </div>

        <div className="space-y-4 min-w-0">
          {/* Name + read-only dynamic status + the save line */}
          <Field
            label="Creative name"
            htmlFor={`${fid}-name`}
            tip={<Unsaved on={"name" in patch} />}
            aside={
              <Explain k="ads.status" value={STATUS_LABEL[status.general]}>
                <StatusBadge status={status.general} />
              </Explain>
            }
            error={nameError}
          >
            {/* A textarea that grows, so a long name wraps and stays readable
                on a phone; it holds one line of text (Enter commits). */}
            <textarea
              id={`${fid}-name`}
              rows={1}
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value.replace(/[\r\n]+/g, " "));
                setFailure(null);
                setFieldErrors((errs) => (errs.name ? { ...errs, name: "" } : errs));
              }}
              onKeyDown={(e) => {
                // One line of text: Enter saves the card, Escape puts the saved name back.
                if (e.key === "Enter") {
                  e.preventDefault();
                  void save();
                }
                if (e.key === "Escape") {
                  setNameInput(saved.name);
                  e.currentTarget.blur();
                }
              }}
              disabled={locked}
              placeholder="Creative name"
              dir="auto"
              className={cn(
                "block field-sizing-content w-full resize-none bg-transparent font-display text-2xl leading-tight tracking-tight text-ink [overflow-wrap:anywhere] @[40rem]:text-3xl @[40rem]:leading-tight",
                "border-b border-line focus:border-brand focus:outline-none pb-1 transition-colors",
                "disabled:border-transparent",
              )}
            />
          </Field>

          {/* Product · Type · Launch date · Priority */}
          <div className="grid grid-cols-1 @[28rem]:grid-cols-2 @[56rem]:grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-6 gap-y-4">
            <Field label="Product" htmlFor={`${fid}-product`} tip={<Unsaved on={"productId" in patch} />}>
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

            <Field label="Type" tip={<Unsaved on={"type" in patch} />}>
              <SegmentedControl
                ariaLabel="Type"
                value={draft.type}
                onChange={(v) => set("type", v)}
                options={creativeTypeEnum.map((t) => ({
                  value: t,
                  label: TYPE_LABEL[t],
                  disabled: locked,
                }))}
              />
            </Field>

            {/* Launch date — one name everywhere (2026-12) */}
            <Field label="Launch date" tip={<Unsaved on={"launchDate" in patch} />}>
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
            <Field
              label="Priority"
              tip={
                <>
                  <ExplainSign k="ads.priority" />
                  <Unsaved on={"priority" in patch} />
                </>
              }
            >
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
            <Field label="Stage" tip={<Unsaved on={"stages" in patch} />}>
              <StagePicker
                value={draft.stages}
                onChange={(v) => set("stages", v)}
                disabled={locked}
              />
            </Field>

            <Field label="Angles" tip={<Unsaved on={"angles" in patch} />}>
              <AngleMultiSelect
                value={draft.angles}
                onChange={(v) => set("angles", v)}
                allAngles={allAngles}
                disabled={locked}
              />
            </Field>
          </div>

          <NotesPanel
            value={draft.notes}
            onChange={(v) => set("notes", v)}
            canEdit={canEdit}
            tip={<Unsaved on={"notes" in patch} />}
            error={fieldErrors.notes || null}
          />
        </div>
      </div>

      {/* Per-platform status + termination lever */}
      <PlatformStatusSection
        creativeId={creative.id}
        perPlatform={status.perPlatform}
        terminated={terminated}
      />
    </div>
  );
}

/**
 * The save bar: rises at the bottom of the window while the draft differs
 * from the saved creative and stays in view as the page scrolls. Sits where
 * the explanation-mode strip sits, one step above it when both show.
 */
function SaveBar({
  changed,
  failure,
  blocked,
  pending,
  onDiscard,
  onSave,
}: {
  changed: string[];
  /** Why the last save did not go through. */
  failure: string | null;
  /** Why the draft cannot be saved as it stands. */
  blocked: string | null;
  pending: boolean;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const { on: explaining } = useExplainMode();
  const count = changed.length === 1 ? "1 unsaved change" : `${changed.length} unsaved changes`;
  return (
    <div
      data-screenshot-exclude
      className={cn(
        "pointer-events-none fixed inset-x-0 z-40 flex justify-center px-[var(--gutter)]",
        explaining
          ? "bottom-[calc(4rem+var(--tabbar,0px))]"
          : "bottom-[calc(1rem+var(--tabbar,0px))]",
      )}
    >
      <div
        role="region"
        aria-label="Unsaved changes"
        className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-popover py-1.5 pr-1.5 pl-4 shadow-3"
      >
        <span className="flex min-w-0 flex-col">
          <span
            role="status"
            className={cn(
              "flex items-center gap-1.5 text-xs font-semibold",
              failure ? "text-neg" : "text-ink",
            )}
          >
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", failure ? "bg-neg" : "bg-warn")} />
            <span className="tabular-nums">{failure ? "Not saved" : count}</span>
          </span>
          <span className="hidden truncate text-[11px] text-ink-2 sm:block">
            {failure ?? changed.join(" · ")}
          </span>
        </span>
        <Button type="button" size="sm" variant="ghost" onClick={onDiscard} disabled={pending}>
          Discard
        </Button>
        <DisabledReason disabled={blocked !== null} reason={blocked ?? ""}>
          <Button type="button" size="sm" onClick={onSave} disabled={pending || blocked !== null}>
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            {failure ? "Save again" : "Save"}
          </Button>
        </DisabledReason>
      </div>
    </div>
  );
}

/**
 * Status on each platform: its derived status and the manual Terminate / Bring
 * back lever. The button opens the dialog with that platform already flipped,
 * so nothing changes before Apply.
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
  const [flip, setFlip] = useState<Platform | null>(null);

  return (
    <section className="space-y-3 border-t border-line pt-4" aria-labelledby="platform-status">
      <h2 id="platform-status" className="text-base font-bold tracking-tight text-ink">
        Status on each platform
      </h2>
      <ul className="grid grid-cols-1 gap-2 @[40rem]:grid-cols-2 @[56rem]:grid-cols-3 @min-[90rem]:grid-cols-5">
        {ALL_PLATFORMS.map((p) => {
          const ended = terminated.includes(p);
          return (
            <li key={p} className="flex min-h-11 items-center gap-3 rounded-md bg-surface-2 py-1.5 pl-3 pr-1.5">
              <PlatformName platform={p} className="w-24 shrink-0 text-[13px] font-semibold text-ink" />
              <StatusBadge status={perPlatform[p] ?? "new"} />
              {canEdit && (
                <Button
                  type="button"
                  variant={ended ? "outline" : "ghost"}
                  size="xs"
                  className="ml-auto text-ink-2 hover:text-ink"
                  onClick={() => {
                    setFlip(p);
                    setOpen(true);
                  }}
                >
                  {ended ? "Bring back" : "Terminate"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {canEdit && (
        <TerminationDialog
          creativeId={creativeId}
          terminated={terminated}
          flip={flip}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </section>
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
  flip,
  open,
  onOpenChange,
}: {
  creativeId: string;
  terminated: Platform[];
  /** The platform whose button opened it: arrives already changed. */
  flip: Platform | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [pending, startTransition] = useTransition();
  const original = useMemo(() => new Set(terminated), [terminated]);
  const [picked, setPicked] = useState<Set<Platform>>(() => new Set(terminated));

  // Re-sync when the dialog (re)opens or the server state changes.
  useEffect(() => {
    if (!open) return;
    const next = new Set(terminated);
    if (flip) {
      if (next.has(flip)) next.delete(flip);
      else next.add(flip);
    }
    setPicked(next);
  }, [open, terminated, flip]);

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
                <PlatformName platform={p} className="text-sm text-ink" />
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
