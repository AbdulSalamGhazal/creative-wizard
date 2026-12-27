"use client";

import { Lock } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { FormError } from "@/components/ui/form-error";
import { BrandMark } from "@/components/account/brand-mark";
import { cn } from "@/lib/utils";
import { holdsBrand, holdsEveryBrand, type ManagerScope } from "@/lib/team-guard";

export interface BrandOption {
  id: string;
  name: string;
  color: string | null;
  logoUrl: string | null;
}

/** Which brands a member is in: every one (later ones too), or the ticked ones. */
export interface BrandsDraft {
  allAccounts: boolean;
  ids: ReadonlySet<string>;
}

export function toggled(ids: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** A member in no brand can't work anywhere: the server refuses it too. */
export const noBrandChosen = (d: BrandsDraft) => !d.allAccounts && d.ids.size === 0;

/**
 * WHERE a member works (the counterpart to the permission tiles' WHAT), as
 * controlled fields of the member drawer: "All brands", or one tick per brand.
 *
 * Below admin (`teamGuard`, D1): a manager restricted to some brands never
 * sees "All brands", can't change an every-brand member (`locked`), and finds
 * the brands they don't belong to locked as they are.
 */
export function BrandFields({
  draft,
  brands,
  isAdmin,
  locked,
  scope,
  onChange,
}: {
  draft: BrandsDraft;
  brands: BrandOption[];
  /** The chosen role is admin: always every brand. */
  isAdmin: boolean;
  locked: boolean;
  scope: ManagerScope;
  onChange: (next: BrandsDraft) => void;
}) {
  return (
    <section aria-labelledby="member-brands-heading" className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <h3 id="member-brands-heading" className="text-label text-ink-2">
          Brands
        </h3>
        {!isAdmin && !locked && holdsEveryBrand(scope) && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
            <Checkbox
              checked={draft.allAccounts}
              onCheckedChange={(v) => onChange({ ...draft, allAccounts: v === true })}
              aria-label="All brands"
            />
            All brands
          </label>
        )}
      </div>

      {isAdmin ? (
        <p className="text-xs text-ink-2">Admins can always see every brand.</p>
      ) : draft.allAccounts ? (
        <p className="text-xs text-ink-2">Member of every brand, including brands created later.</p>
      ) : (
        <BrandChecklist
          brands={brands}
          checked={draft.ids}
          locked={locked}
          outOfReach={(id) => !holdsBrand(scope, id)}
          onToggle={(id) => onChange({ ...draft, ids: toggled(draft.ids, id) })}
        />
      )}

      {!isAdmin && !locked && noBrandChosen(draft) && <FormError>Select at least one brand.</FormError>}
    </section>
  );
}

/** One tick per brand. */
function BrandChecklist({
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
