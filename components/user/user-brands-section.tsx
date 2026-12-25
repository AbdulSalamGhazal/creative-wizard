"use client";

import { useEffect, useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError } from "@/components/ui/form-error";
import { BrandMark } from "@/components/account/brand-mark";
import { cn } from "@/lib/utils";
import { updateUserBrands } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import { holdsBrand, holdsEveryBrand, type ManagerScope } from "@/lib/team-guard";

export interface BrandOption {
  id: string;
  name: string;
  color: string | null;
  logoUrl: string | null;
}

/**
 * The "Brands" section of a user's access card — WHERE they can work (the
 * counterpart to the permission grid's WHAT). An "All brands" toggle; when off,
 * one checkbox per brand. Admins are forced to all-brands (disabled, with the
 * same explanatory-note style as the forced permission rows). Own card is
 * read-only (no self-edit). Its own dirty-check + Save, calling
 * `updateUserBrands` — independent of the role/permissions save above.
 *
 * Below admin (`teamGuard`, D1): a manager restricted to some brands never
 * sees the "All brands" switch, can't change an every-brand member, and finds
 * the brands they don't belong to locked as they are.
 */
export function UserBrandsSection({
  userId,
  isSelf,
  isAdmin,
  brands,
  scope,
  initialAllAccounts,
  initialAccountIds,
  onDirtyChange,
}: {
  userId: string;
  isSelf: boolean;
  /** Target user's saved role is admin → forced all-brands. */
  isAdmin: boolean;
  brands: BrandOption[];
  /** What the signed-in manager may hand out. */
  scope: ManagerScope;
  initialAllAccounts: boolean;
  initialAccountIds: string[];
  /** The drawer refuses to close over unsaved changes (D4). */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [allAccounts, setAllAccounts] = useState(initialAllAccounts);
  const [checked, setChecked] = useState<Set<string>>(
    () => new Set(initialAccountIds),
  );
  const [isPending, startTransition] = useNavTransition();

  const everyBrand = holdsEveryBrand(scope);
  // A restricted manager can't narrow someone who has every brand.
  const locked = isSelf || isAdmin || (!everyBrand && initialAllAccounts);
  /** A brand the manager doesn't belong to stays exactly as it is. */
  const outOfReach = (id: string) => !holdsBrand(scope, id);

  const initialSorted = useMemo(
    () => [...initialAccountIds].sort(),
    [initialAccountIds],
  );
  const dirty =
    !locked &&
    (allAccounts !== initialAllAccounts ||
      (!allAccounts &&
        JSON.stringify([...checked].sort()) !== JSON.stringify(initialSorted)));

  const noneChosen = !allAccounts && checked.size === 0;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  function toggle(id: string) {
    if (locked || allAccounts || outOfReach(id)) return;
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function discard() {
    setAllAccounts(initialAllAccounts);
    setChecked(new Set(initialAccountIds));
  }

  function save() {
    if (noneChosen) return;
    startTransition(async () => {
      const res = await safeAction(() =>
        updateUserBrands({
          userId,
          allAccounts,
          accountIds: allAccounts ? [] : [...checked],
        }),
      );
      if (!res.ok) {
        toastActionFailure(res, "Couldn't save brand access");
        return;
      }
      // The action revalidated: the saved brands arrived in its response.
      toast.success("Updated brand access");
    });
  }

  return (
    <section aria-labelledby="member-brands-heading" className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 id="member-brands-heading" className="text-label text-ink-2">
          Brands
        </h3>
        {!locked && everyBrand && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <Checkbox
              checked={allAccounts}
              onCheckedChange={(v) => setAllAccounts(v === true)}
              aria-label="All brands"
            />
            All brands
          </label>
        )}
      </div>

      {isAdmin ? (
        <p className="text-xs text-ink-2">Admins can always see every brand.</p>
      ) : allAccounts ? (
        <p className="text-xs text-ink-2">Member of every brand, including brands created later.</p>
      ) : (
        <BrandChecklist brands={brands} checked={checked} locked={locked} outOfReach={outOfReach} onToggle={toggle} />
      )}

      {noneChosen && <FormError>Select at least one brand.</FormError>}

      {dirty && (
        <div className="flex items-center justify-between gap-3 rounded-md bg-surface-2 px-3.5 py-2.5">
          <span className="text-xs font-semibold text-ink-2">Unsaved changes</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={isPending}>
              Discard
            </Button>
            <Button type="button" size="sm" onClick={save} disabled={isPending || noneChosen}>
              {isPending ? "Saving…" : "Save brands"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** One tick per brand — the drawer's section and the Invite dialog. */
export function BrandChecklist({
  brands,
  checked,
  locked = false,
  outOfReach,
  onToggle,
}: {
  brands: BrandOption[];
  checked: ReadonlySet<string>;
  locked?: boolean;
  /** Shown as it is, not the manager's to change. */
  outOfReach?: (id: string) => boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="grid gap-x-4 sm:grid-cols-2">
      {brands.map((b) => {
        const unheld = !locked && !!outOfReach?.(b.id);
        const rowLocked = locked || unheld;
        return (
          <label
            key={b.id}
            className={cn(
              "flex min-h-10 min-w-0 items-center gap-2.5 py-1 text-[13px]",
              rowLocked ? "cursor-default" : "cursor-pointer",
            )}
          >
            <Checkbox
              checked={checked.has(b.id)}
              onCheckedChange={() => onToggle(b.id)}
              disabled={rowLocked}
              aria-label={unheld ? `${b.name} (you don't belong to this brand)` : b.name}
            />
            <BrandMark brand={b} size="md" />
            <span className="min-w-0">
              <span className="block truncate font-semibold text-ink" dir="auto">
                {b.name}
              </span>
              {unheld && (
                <span className="flex items-center gap-1 text-[11px] text-ink-2">
                  <Lock className="h-2.5 w-2.5 shrink-0" />
                  You don&rsquo;t belong to this brand
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
}
