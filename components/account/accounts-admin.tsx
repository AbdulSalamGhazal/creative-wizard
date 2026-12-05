"use client";

import { useRef, useState, useTransition } from "react";
import { Check, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createAccount, renameAccount } from "@/app/actions/account";
import Link from "@/components/nav/link";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { Chip } from "@/components/ui/chip";
import { panelClass } from "@/components/ui/panel";
import { InfoTip } from "@/components/ui/info-tip";
import { BrandStyleControl } from "@/components/account/brand-style-control";
import {
  STATUS_WINDOW_INFO,
  StatusWindowControl,
} from "@/components/creative/status-config-admin";
import { UsdSarRateControl } from "@/components/account/usd-sar-rate-control";
import { DeliveryRateControl } from "@/components/account/delivery-rate-control";

const USD_SAR_INFO =
  "SAR per US dollar — the brand's one rate. Budget, every Pricing version and SAR ad uploads all use it. A past upload keeps the rate it converted at.";
const DELIVERY_INFO =
  "Share of placed orders that end delivered — the brand's one rate. Every Pricing version plans with it, and Pricing · CML holds each order day to it: the orders already cancelled or returned count toward the rest, and only what is still missing is taken from the open orders.";

interface AccountRow {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  logoUrl: string | null;
  /** The brand's Active window — its own column (R-068; the Status tab folded in). */
  statusWindowHours: number;
  /** The brand's ONE USD→SAR rate (2026-12-05) — every module reads it. */
  usdToSar: number;
  /** The brand's ONE delivery rate (2026-12-05) — Pricing reads it. */
  deliveryRate: number;
}

/**
 * Brand (account) admin. Create a new brand — it starts completely empty (no
 * creatives / products / angles / performance) — or rename an existing one. The
 * active brand is badged; Switch opens this tab on that brand (the brand is in
 * the URL, 2026-11). Each brand's MARK opens its colour + logo editor
 * (2026-11, `BrandStyleControl`). There is intentionally no delete: a brand owns data
 * and removing it is a destructive operation better done deliberately at the DB.
 */
export function AccountsAdmin({
  accounts,
  activeId,
}: {
  accounts: AccountRow[];
  activeId: string;
}) {
  const [isPending, startTransition] = useTransition();

  const [newName, setNewName] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    setAddError(null);
    startTransition(async () => {
      const res = await safeAction(() => createAccount({ name }));
      if (!res.ok) {
        // A form's failure shows inline, where the person is looking.
        toastActionFailure(res, "Couldn't create brand", { inline: setAddError });
        return;
      }
      // createAccount revalidated: this page arrived re-rendered in the response.
      toast.success(`Created “${name}”`);
      setNewName("");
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
      <div className={panelClass()}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="flex items-start gap-2"
        >
          <div className="flex-1">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New brand name"
              maxLength={120}
            />
          </div>
          <Button type="submit" disabled={isPending || !newName.trim()}>
            <Plus className="w-4 h-4" />
            Create brand
          </Button>
        </form>
        {addError && <div className="mt-2 rounded-md border border-neg/30 bg-neg/5 px-3 py-2 text-xs text-ink">{addError}</div>}
        <p className="text-ink-3 text-xs mt-2">
          A new brand starts empty — its own creatives, products, angles,
          performance data, CSV mappings, and rate config, fully isolated.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-label text-ink-2 border-b border-line bg-surface-2/40">
              <th className="font-medium px-3 py-2.5">Brand</th>
              <th className="font-medium px-3 py-2.5">Slug</th>
              <th className="font-medium px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5">
                  Active window
                  <InfoTip label="About the active window">{STATUS_WINDOW_INFO}</InfoTip>
                </span>
              </th>
              <th className="font-medium px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  USD → SAR
                  <InfoTip label="About the USD to SAR rate">{USD_SAR_INFO}</InfoTip>
                </span>
              </th>
              <th className="font-medium px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  Delivery rate
                  <InfoTip label="About the delivery rate">{DELIVERY_INFO}</InfoTip>
                </span>
              </th>
              <th className="font-medium px-3 py-2.5 text-right"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {accounts.map((r) => {
              const editing = editingId === r.id;
              const isActive = r.id === activeId;
              return (
                <tr key={r.id} className="hover:bg-surface-2/60 transition-colors">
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
                      <span className="inline-flex items-center gap-2">
                        <span className="text-ink">{r.name}</span>
                        {isActive && (
                          <Chip tone="brand">Current</Chip>
                        )}
                      </span>
                    )}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-ink-3">{r.slug}</td>
                  <td className="px-3 py-2">
                    <StatusWindowControl brandId={r.id} hours={r.statusWindowHours} />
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
                          // this same tab on that brand's Brands page.
                          <Button
                            asChild
                            variant="ghost"
                            size="xs"
                            className="text-ink-3 hover:text-ink"
                          >
                            <Link href={`/${r.slug}/admin/catalog?tab=brands`}>Switch</Link>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => beginEdit(r)}
                          disabled={isPending}
                          className="text-ink-3 hover:text-ink"
                        >
                          <Pencil className="w-3 h-3" />
                          Rename
                        </Button>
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
  );
}
