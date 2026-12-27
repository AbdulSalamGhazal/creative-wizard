"use client";

import { PlatformName } from "@/components/platform/platform-logo";
import { useRef, useState } from "react";
import { Pencil, Plus, ShieldOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchSelect, type SearchSelectOption } from "@/components/ui/search-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { int, isoDate, plural, usd0 } from "@/lib/format";
import { useNavTransition } from "@/lib/nav-progress";
import { CAMPAIGN_OBJECTIVES } from "@/lib/campaign";
import type { ExclusionRuleKind } from "@/lib/exclusion-rules";
import { EXCLUSION_RULE_KIND_LABEL } from "@/lib/exclusion-rule-label";
import {
  previewExclusionRule,
  previewExclusionRuleRemoval,
  createExclusionRule,
  updateExclusionRule,
  toggleExclusionRule,
  deleteExclusionRule,
} from "@/app/actions/exclusion-rules";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import type {
  ExclusionRuleRow,
  RuleImpactPreview,
} from "@/db/queries/exclusion-rules";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { ListHeading } from "@/components/creative/list-heading";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";

// The picker's order: widest net first (the shared map's key order).
const KIND_LABEL = EXCLUSION_RULE_KIND_LABEL;

/** The segments' short names: "Keep out: Ad set". The list and the audit log
 *  keep the full ones (`KIND_LABEL`). */
const KIND_SEGMENT: Record<ExclusionRuleKind, { label: string; target: string }> = {
  campaign_objective: { label: "Objective", target: "Which objective" },
  parent_campaign: { label: "Campaign", target: "Which campaign" },
  campaign: { label: "Ad set", target: "Which ad set" },
  creative: { label: "Creative", target: "Which creative" },
};

/** The search picker's own words, per kind that uses one. */
const PICKER_PLACEHOLDER: Record<Exclude<ExclusionRuleKind, "campaign_objective">, string> = {
  parent_campaign: "Search campaigns…",
  campaign: "Search ad sets…",
  creative: "Search creatives…",
};

type PickerOption = SearchSelectOption;

/** What the confirm dialog is about to do. */
type PendingAction =
  | { mode: "create"; preview: RuleImpactPreview }
  /** A new target on an ACTIVE rule: what goes back, what is hidden instead. */
  | { mode: "edit"; rule: ExclusionRuleRow; back: RuleImpactPreview; preview: RuleImpactPreview }
  | { mode: "activate" | "deactivate" | "delete"; rule: ExclusionRuleRow; preview: RuleImpactPreview };

/**
 * Ads settings → Exclusions. Account-global rules that exclude every matching
 * record from aggregates (materialized by the engine). Every mutation is
 * preview-then-confirm with an acknowledgement checkbox — no one-click sweeps.
 */
export function ExclusionRulesAdmin({
  rules,
  parentCampaigns,
  campaigns,
  creatives,
}: {
  rules: ExclusionRuleRow[];
  /** CAMPAIGNS (2026-11) — the hint carries the network and the ad-set count. */
  parentCampaigns: PickerOption[];
  /** AD SETS (the stored word is "campaign"). */
  campaigns: PickerOption[];
  creatives: PickerOption[];
}) {
  const [isPending, startTransition] = useNavTransition();

  // ── Add-rule form state ────────────────────────────────────────────────────
  const [kind, setKind] = useState<ExclusionRuleKind>("campaign_objective");
  const [objective, setObjective] = useState<string>("");
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [creativeId, setCreativeId] = useState<string | null>(null);
  const [parentCampaignId, setParentCampaignId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  /** The rule the form is editing (16.11) — null while it adds a new one. */
  const [editing, setEditing] = useState<ExclusionRuleRow | null>(null);

  const [pending, setPending] = useState<PendingAction | null>(null);
  const [acked, setAcked] = useState(false);

  const target = {
    kind,
    objective: kind === "campaign_objective" ? objective || null : null,
    campaignId: kind === "campaign" ? campaignId : null,
    creativeId: kind === "creative" ? creativeId : null,
    parentCampaignId: kind === "parent_campaign" ? parentCampaignId : null,
  };
  const targetChosen =
    (kind === "campaign_objective" && !!objective) ||
    (kind === "parent_campaign" && !!parentCampaignId) ||
    (kind === "campaign" && !!campaignId) ||
    (kind === "creative" && !!creativeId);

  const resetForm = () => {
    setObjective("");
    setCampaignId(null);
    setCreativeId(null);
    setParentCampaignId(null);
    setNote("");
  };

  /** Load a rule into the form (16.11) — the same form edits it. */
  const startEdit = (r: ExclusionRuleRow) => {
    setEditing(r);
    setKind(r.kind);
    setObjective(r.objective ?? "");
    setCampaignId(r.campaignId ?? null);
    setCreativeId(r.creativeId ?? null);
    setParentCampaignId(r.parentCampaignId ?? null);
    setNote(r.note ?? "");
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const stopEdit = () => {
    setEditing(null);
    resetForm();
  };
  const formRef = useRef<HTMLDivElement>(null);
  /** The form's target differs from the rule being edited. */
  const targetChanged =
    editing !== null &&
    (editing.kind !== target.kind ||
      (editing.objective ?? null) !== target.objective ||
      (editing.campaignId ?? null) !== target.campaignId ||
      (editing.creativeId ?? null) !== target.creativeId ||
      (editing.parentCampaignId ?? null) !== target.parentCampaignId);

  /** Save an edit: straight through when no number moves, else preview first. */
  const saveEdit = () => {
    if (!editing) return;
    const rule = editing;
    if (!targetChanged || !rule.active) {
      startTransition(async () => {
        const res = await safeAction(() =>
          updateExclusionRule({ id: rule.id, target, note: note.trim() || undefined }),
        );
        if (!res.ok) {
          toastActionFailure(res, "Couldn't save the rule");
          return;
        }
        toast.success("Rule saved");
        stopEdit();
      });
      return;
    }
    startTransition(async () => {
      const [back, hide] = await Promise.all([
        safeAction(() => previewExclusionRuleRemoval(rule.id)),
        safeAction(() => previewExclusionRule(target)),
      ]);
      if (!back.ok || !("preview" in back) || !back.preview) {
        toastActionFailure(back, "Couldn't preview");
        return;
      }
      if (!hide.ok || !("preview" in hide) || !hide.preview) {
        toastActionFailure(hide, "Couldn't preview");
        return;
      }
      openDialog({ mode: "edit", rule, back: back.preview, preview: hide.preview });
    });
  };

  /** The search picker of the kinds that have one — its options and its value. */
  const picker =
    kind === "parent_campaign"
      ? { options: parentCampaigns, value: parentCampaignId, onChange: setParentCampaignId }
      : kind === "campaign"
        ? { options: campaigns, value: campaignId, onChange: setCampaignId }
        : { options: creatives, value: creativeId, onChange: setCreativeId };
  /** A whole-campaign rule's reach is the one thing the preview can't show. */
  const pendingKind = pending
    ? pending.mode === "create" || pending.mode === "edit"
      ? kind
      : pending.rule.kind
    : null;

  const openDialog = (action: PendingAction) => {
    setAcked(false);
    setPending(action);
  };

  const previewCreate = () => {
    startTransition(async () => {
      const res = await safeAction(() => previewExclusionRule(target));
      if (!res.ok || !("preview" in res) || !res.preview) {
        toastActionFailure(res, "Couldn't preview");
        return;
      }
      openDialog({ mode: "create", preview: res.preview });
    });
  };

  const previewToggleOrDelete = (
    rule: ExclusionRuleRow,
    mode: "activate" | "deactivate" | "delete",
  ) => {
    startTransition(async () => {
      const res =
        mode === "activate"
          ? await safeAction(() => previewExclusionRule(rule))
          : await safeAction(() => previewExclusionRuleRemoval(rule.id));
      if (!res.ok || !("preview" in res) || !res.preview) {
        toastActionFailure(res, "Couldn't preview");
        return;
      }
      openDialog({ mode, rule, preview: res.preview });
    });
  };

  const confirm = () => {
    if (!pending) return;
    startTransition(async () => {
      let res: { ok: boolean; error?: string; affected?: number; stale?: boolean };
      if (pending.mode === "create") {
        res = await safeAction(() =>
          createExclusionRule({ target, note: note.trim() || undefined }),
        );
      } else if (pending.mode === "edit") {
        const id = pending.rule.id;
        res = await safeAction(() =>
          updateExclusionRule({ id, target, note: note.trim() || undefined }),
        );
      } else if (pending.mode === "delete") {
        const ruleId = pending.rule.id;
        res = await safeAction(() => deleteExclusionRule(ruleId));
      } else {
        const toggle = { id: pending.rule.id, active: pending.mode === "activate" };
        res = await safeAction(() => toggleExclusionRule(toggle));
      }
      if (!res.ok) {
        // The dialog stays open with its acknowledgement and note.
        toastActionFailure(res, "Something went wrong");
        return;
      }
      const n = res.affected ?? 0;
      toast.success(
        pending.mode === "create" || pending.mode === "activate"
          ? `Rule applied — ${int(n)} record${n === 1 ? "" : "s"} excluded`
          : pending.mode === "edit"
            ? `Rule saved — ${int(n)} record${n === 1 ? "" : "s"} excluded`
            : `${int(n)} record${n === 1 ? "" : "s"} back in totals`,
      );
      if (pending.mode === "create") resetForm();
      if (pending.mode === "edit") stopEdit();
      setPending(null);
      // The action revalidated: the rules and their counts arrived in its
      // response (W2-1).
    });
  };

  // Sums the rows' own figures; each record is stamped by ONE rule.
  const activeRules = rules.filter((r) => r.active);
  const hiddenRecords = activeRules.reduce((n, r) => n + r.excludedCount, 0);
  const hiddenSpend = activeRules.reduce((n, r) => n + r.excludedSpend, 0);

  return (
    <div className="space-y-4">
      {/* Rules list */}
      {rules.length === 0 ? (
        <EmptyState
          icon={<ShieldOff className="h-5 w-5" />}
          title="No exclusion rules yet."
          hint="A rule keeps everything matching an ad set objective, a campaign, an ad set, or a creative out of every aggregate — including future uploads — until you pause it."
        />
      ) : (
        <div className={panelClass({ padding: "none" })}>
          <div className="px-4 pt-4 sm:px-5">
            <ListHeading
              title="Rules"
              count={`${int(activeRules.length)} active · ${plural(hiddenRecords, "record")} · ${usd0(hiddenSpend)} hidden`}
            />
          </div>
          <div className="divide-y divide-line px-4 pb-2 sm:px-5">
          {rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
              <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip tone={r.active ? "brand" : "neutral"}>{KIND_LABEL[r.kind]}</Chip>
                  <span className={cn("truncate text-sm font-semibold", r.active ? "text-ink" : "text-ink-2")}>
                    {r.kind === "campaign_objective" ? r.objective : (r.targetLabel ?? "—")}
                  </span>
                  {/* A campaign name is unique only per network — say which. */}
                  {r.targetNetwork && (
                    <PlatformName platform={r.targetNetwork} className="text-xs text-ink-2" />
                  )}
                </div>
                <p className="mt-1 text-xs text-ink-2">
                  {r.active ? (
                    <>
                      <span className="tabular-nums">{plural(r.excludedCount, "record")}</span>
                      {" · "}
                      <span className="font-semibold tabular-nums text-ink">{usd0(r.excludedSpend)}</span> hidden
                    </>
                  ) : (
                    "not applied"
                  )}
                  {r.note ? ` · “${r.note}”` : ""}
                  {r.createdByName ? ` · ${r.createdByName}` : ""} ·{" "}
                  <span className="tabular-nums">{isoDate(r.createdAt)}</span>
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={isPending}
                onClick={() => startEdit(r)}
                aria-pressed={editing?.id === r.id}
                className={cn(editing?.id === r.id && "text-brand")}
              >
                <Pencil className="h-3 w-3" />
                Edit
              </Button>
              {/* On means the rule applies. Flipping it opens the preview; the
                  switch itself moves only once that is confirmed. */}
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink-2">
                <Switch
                  checked={r.active}
                  disabled={isPending}
                  onCheckedChange={() =>
                    previewToggleOrDelete(r, r.active ? "deactivate" : "activate")
                  }
                  aria-label={`Rule for ${
                    r.kind === "campaign_objective" ? r.objective : (r.targetLabel ?? KIND_LABEL[r.kind])
                  } is active`}
                />
                <span className="w-12">{r.active ? "Active" : "Paused"}</span>
              </label>
              <button
                type="button"
                onClick={() => previewToggleOrDelete(r, "delete")}
                disabled={isPending}
                className="grid h-8 w-8 place-items-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-neg"
                aria-label="Delete rule"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          </div>
        </div>
      )}

      {/* Add a rule — the same form edits a rule (16.11). */}
      <div ref={formRef} className={`${panelClass()} scroll-mt-24 space-y-4`}>
        <div>
          <h2 className="text-base font-bold tracking-tight text-ink">{editing ? "Edit rule" : "Add a rule"}</h2>
        <p className="mt-1 text-xs text-ink-2">
          Everything the rule matches is excluded from aggregates everywhere,
          for everyone — now and for future uploads. Records people excluded
          manually are never touched.
        </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 @4xl/main:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-1.5 sm:col-span-2 @4xl/main:col-span-1">
            <Label asChild>
              <span>Keep out</span>
            </Label>
            <SegmentedControl
              ariaLabel="Keep out"
              options={(Object.keys(KIND_LABEL) as ExclusionRuleKind[]).map((k) => ({
                value: k,
                label: KIND_SEGMENT[k].label,
              }))}
              value={kind}
              onChange={(k) => {
                setKind(k);
                // A new type needs a new target; the note stays.
                setObjective("");
                setCampaignId(null);
                setCreativeId(null);
                setParentCampaignId(null);
              }}
            />
          </div>
          {/* The target control changes with the rule type (a select or a
              search picker) — the label names whichever as a group. */}
          <div className="space-y-1.5" role="group" aria-labelledby="exclusion-rule-target">
            <Label id="exclusion-rule-target">{KIND_SEGMENT[kind].target}</Label>
            {kind === "campaign_objective" ? (
              <Select value={objective} onValueChange={setObjective}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pick an objective…" />
                </SelectTrigger>
                <SelectContent>
                  {CAMPAIGN_OBJECTIVES.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <SearchSelect
                options={picker.options}
                value={picker.value}
                onChange={picker.onChange}
                placeholder={PICKER_PLACEHOLDER[kind]}
                // Two campaigns may share a name across networks: the picked
                // one keeps its network (and ad-set count) in view.
                hintInTrigger={kind === "parent_campaign"}
              />
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rule-note">Note (optional)</Label>
            <Input
              id="rule-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Why this is excluded, for the next person"
              maxLength={200}
            />
          </div>
        </div>
        {editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <DisabledReason disabled={!targetChosen} reason="Pick a target first.">
<Button
              type="button"
              size="sm"
              onClick={saveEdit}
              disabled={!targetChosen || isPending}
            >
              {targetChanged && editing.active ? "Preview & save" : "Save"}
            </Button>
</DisabledReason>
            <Button type="button" size="sm" variant="ghost" onClick={stopEdit} disabled={isPending}>
              Cancel
            </Button>
          </div>
        ) : (
          <DisabledReason disabled={!targetChosen} reason="Pick a target first.">
<Button
            type="button"
            size="sm"
            onClick={previewCreate}
            disabled={!targetChosen || isPending}
          >
            <Plus className="h-3.5 w-3.5" />
            Preview &amp; create
          </Button>
</DisabledReason>
        )}
      </div>

      <p className="text-xs text-ink-2">
        Rules are brand-wide: pausing or deleting one changes the numbers
        for everyone. A record excluded by a rule can only be restored through
        the rule — its row names the rule instead of offering Re-include.
      </p>

      {/* Preview-then-confirm dialog (shared by all four mutations) */}
      <Dialog open={pending !== null} onOpenChange={(o) => !isPending && !o && setPending(null)}>
        <DialogContent className="sm:max-w-md">
          {pending && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {pending.mode === "create" && "Create exclusion rule"}
                  {pending.mode === "edit" && "Change what this rule covers"}
                  {pending.mode === "activate" && "Restart rule"}
                  {pending.mode === "deactivate" && "Pause rule"}
                  {pending.mode === "delete" && "Delete rule"}
                </DialogTitle>
                <DialogDescription>
                  {pending.mode === "edit" ? (
                    <>
                      <b>{plural(pending.back.records, "record")}</b> go back into the
                      totals and <b>{plural(pending.preview.records, "record")}</b> are
                      hidden instead, from every aggregate, for everyone — and future
                      uploads that match the new target will arrive excluded
                      {pendingKind === "parent_campaign" &&
                        ", including ad sets added to this campaign later"}
                      . Rows another active rule also covers stay excluded, and
                      manually-excluded records are not touched.
                    </>
                  ) : pending.mode === "create" || pending.mode === "activate" ? (
                    <>
                      This will exclude{" "}
                      <b>{plural(pending.preview.records, "record")}</b> across{" "}
                      {int(pending.preview.campaigns)} ad set
                      {pending.preview.campaigns === 1 ? "" : "s"} /{" "}
                      {int(pending.preview.creatives)} creative
                      {pending.preview.creatives === 1 ? "" : "s"}
                      {pending.preview.from && pending.preview.to && (
                        <>
                          {" "}
                          (<span className="tabular-nums">{pending.preview.from}</span> →{" "}
                          <span className="tabular-nums">{pending.preview.to}</span>)
                        </>
                      )}{" "}
                      from every aggregate, for everyone — and future uploads
                      that match will arrive excluded
                      {pendingKind === "parent_campaign" &&
                        ", including ad sets added to this campaign later"}
                      . Manually-excluded records are not touched.
                    </>
                  ) : (
                    <>
                      This releases <b>{plural(pending.preview.records, "record")}</b>{" "}
                      from this rule. Rows another active rule also covers stay
                      excluded (re-stamped by that rule); the rest return to
                      every aggregate, for everyone.
                      {pending.mode === "delete" &&
                        " The rule itself is removed — future uploads won't be stamped."}{" "}
                      Manual exclusions stay excluded.
                    </>
                  )}
                </DialogDescription>
              </DialogHeader>
              <label className="flex items-start gap-2 text-xs text-ink-2">
                <Checkbox
                  checked={acked}
                  onCheckedChange={(v) => setAcked(v === true)}
                  className="mt-0.5"
                />
                I understand this changes the numbers for every user of this
                brand.
              </label>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setPending(null)}
                  disabled={isPending}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant={pending.mode === "delete" ? "destructive" : "default"}
                  onClick={confirm}
                  disabled={!acked || isPending}
                >
                  {pending.mode === "create" && "Create rule"}
                  {pending.mode === "edit" && "Save rule"}
                  {pending.mode === "activate" && "Restart"}
                  {pending.mode === "deactivate" && "Pause"}
                  {pending.mode === "delete" && "Delete rule"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
