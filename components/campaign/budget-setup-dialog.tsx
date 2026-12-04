"use client";

import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Wallet } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { setCampaignBudgetSetup } from "@/app/actions/campaign";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { useCan } from "@/components/auth/permissions-context";
import { shallowParams } from "@/lib/shallow-url";
import { int } from "@/lib/format";
import type { AdNetwork } from "@/lib/campaign";
import type { BudgetLevel, BudgetType } from "@/lib/campaign-budget";
import {
  BudgetSetupFields,
  EMPTY_BUDGET_SETUP,
  budgetSetupPayload,
  budgetSetupReady,
  fitBudgetToNetwork,
  type BudgetSetupDraft,
} from "@/components/campaign/budget-setup-fields";

export interface BudgetSetupInitial {
  level: BudgetLevel | null;
  type: BudgetType | null;
  endDate: string | null;
}

/**
 * Set where a campaign's budget lives and what kind it is (2026-12) — for
 * ONE campaign (its page; `?budget=setup` from an upload's E070 opens it) or
 * for MANY at once (the Campaigns list's bulk action). A selection holding a
 * Google campaign offers Campaign level only, as Google itself does.
 *
 * The action revalidates, so the page behind re-renders in its response (one
 * render, no refresh).
 */
export function BudgetSetupDialog({
  ids,
  networks,
  initial,
  autoOpen = false,
  trigger,
  onDone,
}: {
  ids: readonly string[];
  networks: readonly AdNetwork[];
  initial?: BudgetSetupInitial;
  /** Open on mount (the upload report's way in); the param leaves the URL after. */
  autoOpen?: boolean;
  trigger?: ReactNode;
  onDone?: () => void;
}) {
  const canEdit = useCan("campaign.edit");
  // The strictest network rules the selection: any Google → campaign only.
  const network: AdNetwork | "" = networks.includes("google") ? "google" : (networks[0] ?? "");
  const startDraft = (): BudgetSetupDraft =>
    fitBudgetToNetwork(
      initial
        ? {
            level: initial.level ?? "",
            type: initial.type ?? "",
            endDate: initial.endDate ?? "",
          }
        : EMPTY_BUDGET_SETUP,
      network,
    );
  const [open, setOpen] = useState(autoOpen && canEdit);
  const [draft, setDraft] = useState<BudgetSetupDraft>(startDraft);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const isNew = !initial || initial.level === null || initial.type === null;
  const many = ids.length > 1;
  const ready = budgetSetupReady(draft, network);

  const onOpenChange = (next: boolean) => {
    if (pending) return;
    if (next) {
      setDraft(startDraft());
      setError(null);
    } else if (autoOpen) {
      shallowParams((p) => p.delete("budget"), "replace");
    }
    setOpen(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    start(async () => {
      const res = await safeAction(() =>
        setCampaignBudgetSetup({ ids: [...ids], budget: budgetSetupPayload(draft) }),
      );
      if (res.ok) {
        toast.success(
          many ? `Budget set on ${int(res.updated ?? ids.length)} campaigns` : "Budget setup saved",
        );
        if (autoOpen) shallowParams((p) => p.delete("budget"), "replace");
        setOpen(false);
        onDone?.();
        return;
      }
      toastActionFailure(res, "Couldn't save the budget setup", { inline: setError });
    });
  };

  if (!canEdit) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger !== null && (
        <DialogTrigger asChild>
          {trigger ?? (
            <Button variant="outline" size="sm">
              <Wallet className="w-3.5 h-3.5" /> Budget
            </Button>
          )}
        </DialogTrigger>
      )}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {many ? `Set the budget of ${int(ids.length)} campaigns` : isNew ? "Set the budget" : "Budget setup"}
          </DialogTitle>
          <DialogDescription>
            Uploads read the budget column that matches, and refuse a campaign without a setup.
            {!isNew && !many && " Changing where it is set starts a new budget history."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-4 pb-2">
            <BudgetSetupFields
              network={network}
              value={draft}
              onChange={(next) => {
                setDraft(next);
                setError(null);
              }}
              disabled={pending}
            />
            <FormError>{error}</FormError>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending || !ready}>
              {pending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
