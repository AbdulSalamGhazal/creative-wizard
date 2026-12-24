"use client";

import { useState } from "react";
import { Ban, MoreHorizontal, Pencil, ReceiptText, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  cancelExtraCost,
  deleteExtraCost,
  restoreExtraCost,
  setExtraCostPaid,
  type CostActionResult,
} from "@/app/actions/budget-costs";
import { Button } from "@/components/ui/button";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { UnitInput } from "@/components/ui/unit-input";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { costTotal, type ExtraCost } from "@/lib/budget-costs";
import type { CostWindow } from "@/db/queries/budget-costs";
import { ExtraCostSheet } from "@/components/budget/extra-cost-form";
import { costMoney } from "@/components/budget/extra-cost-words";

/**
 * Everything a person can do to an extra cost, for any list that shows some:
 * `add()` and `edit(cost)` open the form, `menu(cost)` is a row's ⋯, and
 * `dialogs` goes once at the end of the list.
 */
export function useExtraCosts(ctx: {
  month: string;
  today: string;
  rate: number;
  window: CostWindow;
  brand: string;
}) {
  const [form, setForm] = useState<{ open: boolean; key: number; cost?: ExtraCost }>({ open: false, key: 0 });
  const [paying, setPaying] = useState<ExtraCost | null>(null);
  const [paidText, setPaidText] = useState("");
  const [deleting, setDeleting] = useState<ExtraCost | null>(null);
  const [pending, setPending] = useState(false);
  const { brand } = ctx;

  const openForm = (cost?: ExtraCost) => setForm((f) => ({ open: true, key: f.key + 1, cost }));
  const run = async (
    action: () => ReturnType<typeof safeAction<CostActionResult>>,
    done: string,
    failed: string,
  ) => {
    setPending(true);
    try {
      const res = await action();
      if (!res.ok) {
        toastActionFailure(res, failed);
        return false;
      }
      toast.success(done);
      return true;
    } finally {
      setPending(false);
    }
  };
  const bringBack = (cost: ExtraCost) =>
    run(() => safeAction(() => restoreExtraCost({ id: cost.id, brand })), `${cost.name} is back`, "Couldn't bring it back");

  const menu = (cost: ExtraCost) => (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Actions for ${cost.name}`}
          disabled={pending}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {cost.cancelledAt === null ? (
          <>
            <DropdownMenuItem onSelect={() => openForm(cost)}>
              <Pencil />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                setPaidText(cost.paid === null ? "" : String(cost.paid));
                setPaying(cost);
              }}
            >
              <ReceiptText />
              Set what was paid
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                void run(
                  () => safeAction(() => cancelExtraCost({ id: cost.id, brand })),
                  cost.funding === "from_plan"
                    ? `${cost.name} cancelled, the money is back in the plan`
                    : `${cost.name} cancelled`,
                  "Couldn't cancel it",
                )
              }
            >
              <Ban />
              Cancel this cost
            </DropdownMenuItem>
          </>
        ) : (
          <DropdownMenuItem onSelect={() => void bringBack(cost)}>
            <RotateCcw />
            Bring it back
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(cost)}>
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const savePaid = async (paid: number | null) => {
    if (!paying) return;
    if (await run(() => safeAction(() => setExtraCostPaid({ id: paying.id, brand, paid })), "Saved", "Couldn't save it")) {
      setPaying(null);
    }
  };

  const paidValid = !pending && paidText.trim() !== "" && Number.isFinite(Number(paidText));

  const dialogs = (
    <>
      <ExtraCostSheet
        key={form.key}
        open={form.open}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        cost={form.cost}
        {...ctx}
      />
      <Dialog open={paying !== null} onOpenChange={(o) => !o && !pending && setPaying(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>What was paid?</DialogTitle>
            <DialogDescription>
              {paying && `${paying.name} · planned ${costMoney(paying, costTotal(paying))}`}
            </DialogDescription>
          </DialogHeader>
          <Field label="Paid" htmlFor="paid-amount">
            <UnitInput
              id="paid-amount"
              unit={paying?.currency ?? "USD"}
              inputMode="decimal"
              value={paidText}
              onChange={(e) => setPaidText(e.target.value.replace(/[^0-9.]/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && paidValid) void savePaid(Number(paidText));
              }}
              placeholder={paying ? String(costTotal(paying)) : ""}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => void savePaid(null)} disabled={pending}>
              As planned
            </Button>
            <Button
              type="button"
              onClick={() => void savePaid(Number(paidText))}
              disabled={!paidValid}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={deleting !== null} onOpenChange={(o) => !o && !pending && setDeleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <ToneDialogTitle tone="destructive">Delete {deleting?.name}?</ToneDialogTitle>
            <DialogDescription>
              It leaves every total and can&rsquo;t be brought back. If the deal just fell through,
              cancel it instead and it stays on record.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setDeleting(null)} disabled={pending}>
              Keep it
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              onClick={async () => {
                const cost = deleting;
                if (!cost) return;
                if (await run(() => safeAction(() => deleteExtraCost({ id: cost.id, brand })), `${cost.name} deleted`, "Couldn't delete it")) {
                  setDeleting(null);
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  return { add: () => openForm(), edit: (cost: ExtraCost) => openForm(cost), menu, dialogs };
}
