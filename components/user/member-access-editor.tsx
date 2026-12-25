"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { pillClass } from "@/components/filters/filter-pill";
import { NAV_SECTIONS } from "@/components/layout/nav-items";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import {
  ALL_PERMISSIONS,
  EDITOR_PRESET,
  PERMISSION_GROUPS,
  VIEWER_PRESET,
  withPermissions,
  type Permission,
} from "@/lib/permissions";
import {
  classifyChecked,
  effectivePermissions,
  presetOf,
  PRESET_DESCRIPTION,
  PRESET_LABEL,
  type AccessPreset,
} from "@/lib/team-presets";
import { updateUserAccess } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import {
  holdsPermission,
  teamGuard,
  type ManagerScope,
  type MemberAccess,
} from "@/lib/team-guard";
import type { TeamMember } from "@/lib/team-member";

/**
 * WHAT a member may do — the role cards and one tile per module (the pages it
 * opens as pills, what it changes as ticks), with a dirty Save/Discard bar (2026-07; the drawer's first section since D4). It
 * was the body of the old per-member card; the identity header, the password
 * button and the brands moved to the drawer around it.
 *
 * Below admin, a manager works within their own access (`teamGuard`, D1): the
 * same guard the action enforces decides what is hidden or greyed out here.
 */
export function MemberAccessEditor({
  user,
  isSelf,
  scope,
  onDirtyChange,
}: {
  user: TeamMember;
  isSelf: boolean;
  /** What the signed-in manager may hand out — `teamGuard` decides with it. */
  scope: ManagerScope;
  /** The drawer refuses to close over unsaved changes. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const initialPreset = presetOf(user.role, user.permissions);
  const initialChecked = useMemo(
    () => effectivePermissions(user.role, user.permissions),
    [user.role, user.permissions],
  );
  // A custom grant keeps the user's non-admin tier; a demoted admin becomes editor.
  const customTier = user.role === "admin" ? "editor" : user.role;

  const [preset, setPreset] = useState<AccessPreset>(initialPreset);
  const [checked, setChecked] = useState<Set<string>>(initialChecked);
  const [isPending, startTransition] = useNavTransition();

  const isAdmin = preset === "admin";

  // The saved access every change is judged against — the SAME judgement the
  // server makes (lib/team-guard.ts), so nothing here offers what it refuses.
  const saved: MemberAccess = {
    role: user.role,
    permissions: user.permissions,
    allAccounts: user.allAccounts,
    accountIds: user.accountIds,
  };
  // Below admin, an admin's access is read-only.
  const adminOffLimits = !scope.isAdmin && user.role === "admin";
  const readOnly = isSelf || adminOffLimits;
  /** Why a preset can't be chosen, or null: the saved one and Custom always can. */
  const presetRefusal = (p: AccessPreset) =>
    p === initialPreset || p === "custom"
      ? null
      : teamGuard(scope, { kind: "access", target: saved, role: p, permissions: null });
  /** A permission the manager doesn't hold stays exactly as it is. */
  const outOfReach = (perm: Permission) => !holdsPermission(scope, perm);

  const payload = useMemo(() => {
    if (preset === "admin") return { role: "admin" as const, permissions: null };
    if (preset === "editor") return { role: "editor" as const, permissions: null };
    if (preset === "viewer") return { role: "viewer" as const, permissions: null };
    return { role: customTier, permissions: [...checked].sort() };
  }, [preset, checked, customTier]);

  const initialPayload = useMemo(
    () => ({
      role: user.role,
      permissions: user.permissions === null ? null : [...user.permissions].sort(),
    }),
    [user.role, user.permissions],
  );

  const dirty = !readOnly && JSON.stringify(payload) !== JSON.stringify(initialPayload);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  function selectPreset(p: AccessPreset) {
    setPreset(p);
    if (p === "admin") setChecked(new Set(ALL_PERMISSIONS));
    else if (p === "editor") setChecked(new Set(EDITOR_PRESET));
    else if (p === "viewer") setChecked(new Set(VIEWER_PRESET));
    // custom: keep the current checkboxes
  }

  /** Switch some permissions together; a page and what is done on it stay coherent. */
  function set(perms: readonly Permission[], on: boolean) {
    if (isAdmin || readOnly) return;
    const next = withPermissions(checked, perms, on, (p) => !outOfReach(p));
    setChecked(next);
    setPreset(classifyChecked(next));
  }

  function discard() {
    setPreset(initialPreset);
    setChecked(new Set(initialChecked));
  }

  function save() {
    startTransition(async () => {
      const res = await safeAction(() => updateUserAccess({ userId: user.id, ...payload }));
      if (!res.ok) {
        // The unsaved changes stay, so a retry is one click.
        toastActionFailure(res, "Couldn't save access");
        return;
      }
      // The action revalidated, so the `user` prop (and thus the dirty
      // baseline) arrives with the saved state in its response — the
      // unsaved-changes bar collapses without a second render (W2-1).
      toast.success(`Updated ${user.name}'s access`);
    });
  }

  return (
    <section aria-labelledby="member-access-heading" className="space-y-3">
      <h3 id="member-access-heading" className="text-label text-ink-2">
        Role
      </h3>

      {readOnly && (
        <p className="text-xs text-ink-2">
          {isSelf
            ? "You can't change your own access."
            : "Only an admin can change an admin's access."}
        </p>
      )}

      <div role="radiogroup" aria-labelledby="member-access-heading" className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(PRESET_LABEL) as AccessPreset[]).map((p) => (
          <RoleCard
            key={p}
            preset={p}
            name={`role-${user.id}`}
            checked={preset === p}
            disabled={readOnly}
            refusal={readOnly ? null : presetRefusal(p)}
            onChoose={() => selectPreset(p)}
          />
        ))}
      </div>

      <h3 className="flex items-baseline gap-2 pt-3 text-label text-ink-2">
        Permissions
        <span className="font-medium tabular-nums">
          {checked.size} of {ALL_PERMISSIONS.length} on
        </span>
      </h3>

      {PERMISSION_GROUPS.map((group) => {
        const pages: readonly { key: Permission; label: string }[] = group.pages;
        const perms: readonly { key: Permission; label: string }[] = group.perms;
        const open = pages.filter((p) => checked.has(p.key)).length;
        const reachable = pages.filter((p) => !outOfReach(p.key));
        const all = pages.length > 0 && open === pages.length;
        const on = open + perms.filter((p) => checked.has(p.key)).length;
        const Icon = NAV_SECTIONS.find((n) => n.key === group.key)?.icon;
        // Out of reach = the manager doesn't hold it; it stays as is.
        const state = (perm: Permission) => {
          const unheld = !isAdmin && !readOnly && outOfReach(perm);
          return {
            on: checked.has(perm),
            locked: isAdmin || readOnly || unheld,
            unheld,
            onToggle: () => set([perm], !checked.has(perm)),
          };
        };
        return (
          <div
            key={group.key}
            role="group"
            aria-label={group.label}
            className={panelClass({ padding: "none", tone: "sunken" }) + " p-3.5"}
          >
            <div className="flex min-h-7 items-center gap-2.5">
              {Icon && <Icon className="h-4 w-4 shrink-0 text-ink-2" />}
              <span className="text-sm font-bold text-ink">{group.label}</span>
              <span className="ml-auto text-xs font-semibold tabular-nums text-ink-2">
                {on} of {pages.length + perms.length}
              </span>
              {/* The whole module's pages in one press. */}
              {pages.length > 0 && !isAdmin && !readOnly && reachable.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="text-module-ink"
                  aria-label={all ? `Close every ${group.label} page` : `Open every ${group.label} page`}
                  onClick={() => set(pages.map((p) => p.key), !all)}
                >
                  {all ? "Clear" : "Open all"}
                </Button>
              )}
            </div>
            {pages.length > 0 && (
              <>
                <div className="pb-1.5 pt-2.5 text-xs font-semibold text-ink-2">Can open</div>
                <div className="flex flex-wrap gap-1.5">
                  {pages.map((p) => (
                    <PagePill
                      key={p.key}
                      label={p.label}
                      name={`Open ${group.label} · ${p.label}`}
                      {...state(p.key)}
                    />
                  ))}
                </div>
              </>
            )}
            <div className="pb-1.5 pt-3 text-xs font-semibold text-ink-2">Can change</div>
            <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              {perms.map((p) => (
                <PermissionCheck key={p.key} label={p.label} {...state(p.key)} />
              ))}
            </div>
          </div>
        );
      })}

      {/* Stays at the foot of the drawer while the long grid scrolls. */}
      {dirty && (
        <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 rounded-md bg-surface px-3.5 py-2.5 shadow-2">
          <span className="text-xs font-semibold text-ink-2">Unsaved changes</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={discard} disabled={isPending}>
              Discard
            </Button>
            <Button type="button" size="sm" onClick={save} disabled={isPending}>
              {isPending ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** One role to choose — a native radio, so arrow keys and focus are the browser's. */
function RoleCard({
  preset,
  name,
  checked,
  disabled,
  refusal,
  onChoose,
}: {
  preset: AccessPreset;
  name: string;
  checked: boolean;
  disabled: boolean;
  /** Why this manager can't choose it: printed in the card. */
  refusal: string | null;
  onChoose: () => void;
}) {
  const locked = disabled || refusal !== null;
  return (
    <label
      className={cn(
        "flex items-start gap-2.5 rounded-md p-3.5 transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
        checked ? "bg-module-soft outline-2 -outline-offset-2 outline-module" : "bg-surface-2",
        locked ? "cursor-not-allowed" : "cursor-pointer",
        !locked && !checked && "hover:bg-surface-3",
      )}
    >
      <input
        type="radio"
        name={name}
        value={preset}
        checked={checked}
        disabled={locked}
        onChange={onChoose}
        aria-describedby={`${name}-${preset}`}
        className="mt-0.5 size-[18px] shrink-0 accent-module focus:outline-none"
      />
      <span className="min-w-0">
        <span className={cn("block text-sm font-bold", locked && !checked ? "text-ink-2" : "text-ink")}>
          {PRESET_LABEL[preset]}
        </span>
        <span id={`${name}-${preset}`} className="block text-xs leading-snug text-ink-2">
          {PRESET_DESCRIPTION[preset]}
          {refusal && (
            <span className="mt-1 flex items-start gap-1">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" />
              {refusal}
            </span>
          )}
        </span>
      </span>
    </label>
  );
}

interface TickProps {
  label: string;
  on: boolean;
  locked: boolean;
  /** The manager doesn't hold it themselves: shown as it is, not theirs to change. */
  unheld: boolean;
  onToggle: () => void;
}

const UNHELD = "You don't have this permission yourself.";

/** A page this member can open: a pill, tinted while on. */
function PagePill({ label, name, on, locked, unheld, onToggle }: TickProps & { name: string }) {
  return (
    <DisabledReason disabled={unheld} reason={UNHELD}>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={name}
        onClick={onToggle}
        disabled={locked}
        className={pillClass(on, cn("h-8 px-3", locked && "cursor-default", unheld && "opacity-60"))}
      >
        {unheld ? <Lock className="h-3 w-3" /> : on && <Check className="h-3 w-3" strokeWidth={3} />}
        {label}
      </button>
    </DisabledReason>
  );
}

/** Something this member can change: a tick, with the reason under a locked one. */
function PermissionCheck({ label, on, locked, unheld, onToggle }: TickProps) {
  return (
    <label className={cn("flex items-start gap-2 text-[13px]", locked ? "cursor-default" : "cursor-pointer")}>
      <Checkbox
        checked={on}
        onCheckedChange={onToggle}
        disabled={locked}
        aria-label={unheld ? `${label} (${UNHELD})` : label}
      />
      <span className={cn("min-w-0 leading-[18px]", on ? "text-ink" : "text-ink-2")}>
        {label}
        {unheld && (
          <span className="flex items-start gap-1 text-[11px] leading-snug text-ink-2">
            <Lock className="mt-px h-2.5 w-2.5 shrink-0" />
            You don&rsquo;t have this yourself
          </span>
        )}
      </span>
    </label>
  );
}
