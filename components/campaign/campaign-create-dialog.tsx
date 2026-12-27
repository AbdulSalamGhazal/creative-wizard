"use client";

import { PlatformLogo } from "@/components/platform/platform-logo";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/brand-nav";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useCan } from "@/components/auth/permissions-context";
import { plural } from "@/lib/format";
import { shallowParams } from "@/lib/shallow-url";
import {
  AD_NETWORKS,
  AD_NETWORK_LABEL,
  campaignNameHasSeparator,
  campaignPath,
  isAdNetwork,
  type AdNetwork,
} from "@/lib/campaign";
import { createParentCampaign } from "@/app/actions/campaign";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import {
  AdSetRows,
  adSetDrafts,
  adSetRowsReady,
  newAdSetRow,
  type AdSetRowDraft,
} from "@/components/campaign/ad-set-rows";
import {
  BudgetSetupFields,
  EMPTY_BUDGET_SETUP,
  budgetSetupPayload,
  budgetSetupReady,
  fitBudgetToNetwork,
  type BudgetSetupDraft,
} from "@/components/campaign/budget-setup-fields";

/**
 * Register a CAMPAIGN with its first ad sets (2026-11) — both levels on one
 * screen. The campaign is a name on one ad platform (Meta = Instagram +
 * Facebook); each ad set under it is a name, an objective and, on Meta, where
 * it runs. The exact names an upload must match are listed below. Network and
 * objective have NO default: both are picked deliberately.
 */
function CampaignCreateForm({
  onState,
  onCancel,
  onCreated,
}: {
  /** Tells the dialog whether closing would lose something, or interrupt a save. */
  onState: (state: { dirty: boolean; pending: boolean }) => void;
  onCancel: () => void;
  onCreated: () => void;
}) {
  const router = useRouter();
  // Ties each label to its control (see Field).
  const fid = useId();
  const [name, setName] = useState("");
  const [network, setNetwork] = useState<AdNetwork | "">("");
  const [rows, setRows] = useState<AdSetRowDraft[]>([]);
  const [budget, setBudget] = useState<BudgetSetupDraft>(EMPTY_BUDGET_SETUP);
  const [pending, start] = useTransition();
  // Navigations show the progress bar (W3-6).
  const [, startNav] = useNavTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [adSetErrors, setAdSetErrors] = useState<Record<number, string>>({});

  const nameError = campaignNameHasSeparator(name)
    ? "A campaign name can’t contain ➤"
    : fieldErrors.name || null;
  const ready =
    name.trim() !== "" && !campaignNameHasSeparator(name) && network !== "" &&
    budgetSetupReady(budget, network) &&
    adSetRowsReady(rows);

  const dirty =
    name.trim() !== "" ||
    network !== "" ||
    budget.level !== "" ||
    budget.type !== "" ||
    rows.some((r) => r.name.trim() !== "");
  useEffect(() => onState({ dirty, pending }));

  const pickNetwork = (value: string) => {
    if (!isAdNetwork(value)) return;
    setNetwork(value);
    setAdSetErrors({});
    setBudget((b) => fitBudgetToNetwork(b, value));
    // The rows follow the platform: their names and objectives are kept, the
    // platforms they run on become the new network's.
    setRows((prev) =>
      prev.length === 0
        ? [newAdSetRow(value)]
        : prev.map((r) => ({ ...newAdSetRow(value, r.name, r.objective), key: r.key })),
    );
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    // `ready` already requires a platform; this pins the narrowed value for
    // the transition's closure.
    const chosen: AdNetwork = network;
    setError(null);
    setFieldErrors({});
    setAdSetErrors({});
    start(async () => {
      const res = await safeAction(() =>
        createParentCampaign({
          name,
          network: chosen,
          budget: budgetSetupPayload(budget),
          adSets: adSetDrafts(rows),
        }),
      );
      if (res.ok && res.name && res.network) {
        toast.success(`Created “${res.name}”`);
        // The new campaign's page is the next thing to see; the list behind
        // the dialog was refreshed by the action, so Back shows the campaign.
        await actionSettled();
        onCreated();
        const href = campaignPath(res.network, res.name);
        startNav(() => router.push(href));
        return;
      }
      if ("fieldErrors" in res && res.fieldErrors) setFieldErrors(res.fieldErrors);
      if ("adSetErrors" in res && res.adSetErrors) setAdSetErrors(res.adSetErrors);
      toastActionFailure(res, "Couldn't register the campaign", { inline: setError });
    });
  };

  const submitLabel =
    rows.length === 0
      ? "Add campaign"
      : `Add campaign and ${plural(rows.length, "ad set")}`;

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* `pb-2`: the sticky footer rides 8px up over what sits above it. */}
      <div className="space-y-5 pb-2">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field label="Name" htmlFor={`${fid}-name`} error={nameError}>
            <Input
              id={`${fid}-name`}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setFieldErrors({});
              }}
              placeholder="e.g. Always-On"
              autoFocus
              disabled={pending}
              dir="auto"
            />
          </Field>
          <Field label="Network" error={fieldErrors.network || null}>
            <SegmentedControl<AdNetwork | "">
              ariaLabel="Network"
              value={network}
              onChange={pickNetwork}
              options={AD_NETWORKS.map((n) => ({
                value: n,
                label: AD_NETWORK_LABEL[n],
                icon: <PlatformLogo platform={n} />,
                disabled: pending,
              }))}
            />
          </Field>
        </div>

        <BudgetSetupFields
          network={network}
          value={budget}
          onChange={(next) => {
            setBudget(next);
            setFieldErrors({});
          }}
          error={fieldErrors.budget || null}
          disabled={pending}
        />

        {network === "" ? (
          <div>
            <h3 className="text-sm font-medium text-ink">Ad sets</h3>
            <p className="mt-1 text-xs text-ink-2">Pick the network first.</p>
          </div>
        ) : (
          <AdSetRows
            network={network}
            campaignName={name}
            rows={rows}
            onChange={(next) => {
              setRows(next);
              setAdSetErrors({});
            }}
            errors={adSetErrors}
            disabled={pending}
            addLabel="Add ad set"
          />
        )}

        <FormError>{error}</FormError>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending || !ready}>
          {pending ? "Adding…" : submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * "Add campaign" (Studio, 2026-12-27): the button on the Campaigns page and the
 * dialog it opens over the list. `?new=1` opens it on arrival — the way in from
 * an upload report (E061) and from the old `/campaigns/new` address; the param
 * leaves the URL with the dialog.
 */
export function CampaignCreateDialog() {
  const canCreate = useCan("campaign.create");
  // The LIVE URL, never a prop from the server: closing drops `?new=1` without
  // a render, so a page restored by Back would still carry the old answer and
  // reopen a dialog whose campaign was already created.
  const [open, setOpen] = useState(useSearchParams().get("new") === "1");
  const [asking, setAsking] = useState(false);
  // What the form last said about itself: something typed, a save in flight.
  const state = useRef({ dirty: false, pending: false });

  const close = () => {
    state.current = { dirty: false, pending: false };
    setAsking(false);
    setOpen(false);
    if (new URLSearchParams(window.location.search).has("new"))
      shallowParams((p) => p.delete("new"), "replace");
  };
  const onOpenChange = (next: boolean) => {
    if (next) return setOpen(true);
    if (state.current.pending) return; // never mid-save
    // A stray Escape or click outside must not lose a list of ad sets.
    if (state.current.dirty) return setAsking(true);
    close();
  };

  if (!canCreate) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="w-4 h-4" /> Add campaign
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Add campaign</DialogTitle>
          <DialogDescription>
            The campaign and its ad sets must exist before a file that names them is uploaded.
          </DialogDescription>
        </DialogHeader>
        <CampaignCreateForm
          onState={(next) => {
            state.current = next;
          }}
          onCancel={() => onOpenChange(false)}
          onCreated={close}
        />
        <Dialog open={asking} onOpenChange={setAsking}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Discard this campaign?</DialogTitle>
              <DialogDescription>Nothing you typed here has been saved.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
                Keep editing
              </Button>
              <Button type="button" variant="destructive" onClick={close}>
                Discard
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  );
}
