"use client";

import { useNow } from "@/components/layout/server-render";
import { useRef, useState, useTransition } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { TABLE_FRAME, TABLE_HEADING } from "@/components/ui/table-columns-control";
import { ListHeading } from "@/components/creative/list-heading";
import { StatusDot } from "@/components/ui/status-dot";
import { DeleteBrandDialog } from "@/components/account/delete-brand-dialog";
import { dateTimeLabel, relativeTime } from "@/lib/format";
import type { BrandActivity } from "@/db/queries/brands";
import { createAccount, renameAccount } from "@/app/actions/account";
import Link from "@/components/nav/link";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { InfoTip } from "@/components/ui/info-tip";
import { BrandStyleControl } from "@/components/account/brand-style-control";
import { UsdSarRateControl } from "@/components/account/usd-sar-rate-control";
import { DeliveryRateControl } from "@/components/account/delivery-rate-control";

const USD_SAR_INFO =
  "SAR per US dollar — the brand's one rate. Budget, every Pricing version and SAR ad uploads all use it. A past upload keeps the rate it converted at.";
const DELIVERY_INFO =
  "Share of placed orders that end delivered — the brand's one rate. Every Pricing version plans with it, and Pricing · Results holds each order day to it: the orders already cancelled or returned count toward the rest, and only what is still missing is taken from the open orders.";

interface AccountRow {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  logoUrl: string | null;
  /** The brand's ONE USD→SAR rate (2026-12-05) — every module reads it. */
  usdToSar: number;
  /** The brand's ONE delivery rate (2026-12-05) — Pricing reads it. */
  deliveryRate: number;
  activity: BrandActivity;
}

/** "Start from" holding no brand. */
const EMPTY = "empty";

/** When something last arrived: a calendar day as it is, a moment as "2h ago". */
function LastSeen({ at }: { at: string | null }) {
  const now = useNow();
  if (!at) return <span className="text-ink-3">Never</span>;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(at);
  return (
    <span className="whitespace-nowrap tabular-nums text-ink-2" title={day ? undefined : dateTimeLabel(at)}>
      {day ? at : relativeTime(at, now)}
    </span>
  );
}

/**
 * Every brand the viewer may open. Create one — empty, or from another brand's
 * settings — rename it, set its look and its two rates, see when its store and
 * its ads last sent anything, or (admins, 2026-12-25) delete it with
 * everything in it. Switch opens this same page on that brand.
 */
export function AccountsAdmin({
  accounts,
  activeId,
  canDelete,
}: {
  accounts: AccountRow[];
  activeId: string;
  canDelete: boolean;
}) {
  const [isPending, startTransition] = useTransition();

  const [newName, setNewName] = useState("");
  const [from, setFrom] = useState(EMPTY);
  const [deleting, setDeleting] = useState<AccountRow | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    setAddError(null);
    startTransition(async () => {
      const res = await safeAction(() => createAccount({ name, from: from === EMPTY ? null : from }));
      if (!res.ok) {
        // A form's failure shows inline, where the person is looking.
        toastActionFailure(res, "Couldn't create brand", { inline: setAddError });
        return;
      }
      // createAccount revalidated: this page arrived re-rendered in the response.
      toast.success(`Created “${name}”`);
      setNewName("");
      setFrom(EMPTY);
    });
  };

  const beginEdit = (row: AccountRow) => {
    setEditingId(row.id);
    setEditValue(row.name);
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditValue("");
  };
  const renaming = useRef(false);
  const saveEdit = (id: string) => {
    const next = editValue.trim();
    // An in-flight guard (W1-13): the Enter key bypassed the disabled button,
    // so a second Enter before the first answer saved twice (a duplicate rename).
    if (!next || renaming.current) return;
    renaming.current = true;
    startTransition(async () => {
      try {
        const res = await safeAction(() => renameAccount({ id, name: next }));
        if (!res.ok) {
          toastActionFailure(res, "Couldn't rename brand");
          return;
        }
        toast.success(`Renamed to “${next}”`);
        cancelEdit();
      } finally {
        renaming.current = false;
      }
    });
  };

  return (
    <div className="space-y-4">
      <div className={TABLE_FRAME}>
        <div className={TABLE_HEADING}>
          <ListHeading title="All brands" count={accounts.length} />
        </div>
        <div className="relative overflow-x-auto">
        <table className="soft-table w-full text-[13px]">
          <thead>
            <tr className="text-left text-label text-ink-2">
              <th className="px-3 py-2.5">Brand</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Salla · last order</th>
              <th className="px-3 py-2.5 whitespace-nowrap">Last ads upload</th>
              <th className="px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  USD → SAR
                  <InfoTip label="About the USD to SAR rate">{USD_SAR_INFO}</InfoTip>
                </span>
              </th>
              <th className="px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  Delivery rate
                  <InfoTip label="About the delivery rate">{DELIVERY_INFO}</InfoTip>
                </span>
              </th>
              <th className="px-3 py-2.5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((r) => {
              const editing = editingId === r.id;
              const isActive = r.id === activeId;
              return (
                <tr key={r.id}>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2.5">
                    <BrandStyleControl brand={r} />
                    {editing ? (
                      <Input
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            saveEdit(r.id);
                          } else if (e.key === "Escape") {
                            cancelEdit();
                          }
                        }}
                        maxLength={120}
                        autoFocus
                        className="h-7 max-w-[240px]"
                      />
                    ) : (
                      <span className="flex flex-col items-start gap-0.5">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
                          {r.name}
                          {isActive && <Chip tone="brand">Current</Chip>}
                        </span>
                        {/* Its web address, which a rename never changes. */}
                        <span className="text-ink-2">/{r.slug}</span>
                      </span>
                    )}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-col gap-0.5">
                      {r.activity.salla ? (
                        <StatusDot
                          color={r.activity.sallaFailed ? "var(--warn)" : "var(--pos)"}
                          label={r.activity.sallaFailed ? "Last check failed" : "Connected"}
                        />
                      ) : (
                        <span className="whitespace-nowrap text-ink-2">Not connected</span>
                      )}
                      <LastSeen at={r.activity.lastOrderAt} />
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <LastSeen at={r.activity.lastAdsUploadAt} />
                  </td>
                  <td className="px-3 py-2">
                    <UsdSarRateControl brandId={r.id} rate={r.usdToSar} />
                  </td>
                  <td className="px-3 py-2">
                    <DeliveryRateControl brandId={r.id} rate={r.deliveryRate} />
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {editing ? (
                      <span className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => saveEdit(r.id)}
                          disabled={isPending || !editValue.trim()}
                          className="text-pos hover:text-pos"
                        >
                          <Check className="w-3 h-3" />
                          Save
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label="Cancel rename"
                          onClick={cancelEdit}
                          disabled={isPending}
                          className="text-ink-3 hover:text-ink"
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        {!isActive && (
                          // The brand is in the URL (2026-11): Switch opens
                          // this same page on that brand.
                          <Button
                            asChild
                            variant="ghost"
                            size="xs"
                            className="text-ink-3 hover:text-ink"
                          >
                            <Link href={`/${r.slug}/admin/brands`}>Switch</Link>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-label={`Rename ${r.name}`}
                          title="Rename"
                          onClick={() => beginEdit(r)}
                          disabled={isPending}
                          className="text-ink-3 hover:text-ink"
                        >
                          <Pencil className="w-3 h-3" />
                        </Button>
                        {canDelete && (
                          <DisabledReason disabled={isActive} reason="Open another brand first, then delete this one.">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              aria-label={`Delete ${r.name}`}
                              title="Delete"
                              onClick={() => setDeleting(r)}
                              disabled={isPending || isActive}
                              className="text-ink-3 hover:bg-neg/10 hover:text-neg"
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </DisabledReason>
                        )}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <div className={panelClass()}>
        <ListHeading title="New brand" />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="mt-3 grid max-w-4xl gap-3 @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] @3xl/main:items-end"
        >
          <Field label="Name" htmlFor="new-brand-name">
            <Input
              id="new-brand-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New brand name"
              maxLength={120}
              aria-invalid={addError ? true : undefined}
              aria-describedby={addError ? "new-brand-error" : undefined}
            />
          </Field>
          <Field
            label="Start from"
            htmlFor="new-brand-from"
            tip={
              <InfoTip label="What a new brand starts with">
                Starting from a brand copies its column names, rate rules, active window, dollar rate
                and delivery rate. Never its products, ads or orders.
              </InfoTip>
            }
          >
            {/* The box keeps Radix's hidden native select out of the field's spacing. */}
            <div>
              <Select value={from} onValueChange={setFrom}>
                <SelectTrigger id="new-brand-from" className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={EMPTY}>Start empty</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      Start from {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Field>
          <Button type="submit" disabled={isPending || !newName.trim()}>
            <Plus className="w-4 h-4" />
            Create brand
          </Button>
        </form>
        <FormError id="new-brand-error" className="mt-2">
          {addError}
        </FormError>
      </div>

      {deleting && (
        <DeleteBrandDialog key={deleting.id} brand={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  );
}
