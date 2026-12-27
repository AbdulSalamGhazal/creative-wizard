"use client";

import { Check, Lock } from "lucide-react";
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
  PRESET_DESCRIPTION,
  PRESET_LABEL,
  type AccessPreset,
} from "@/lib/team-presets";
import { holdsPermission, type ManagerScope } from "@/lib/team-guard";

/**
 * WHAT a member may do, as controlled fields: the role cards and one tile per
 * module (the pages it opens as pills, what it changes as ticks). The member
 * drawer draws both; the invite panel draws the tiles for a hand-picked start.
 * Whoever holds the state saves it.
 *
 * Below admin, a manager works within their own access (`teamGuard`, D1): the
 * same guard the action enforces decides what is greyed out here.
 */
export interface AccessDraft {
  preset: AccessPreset;
  checked: ReadonlySet<string>;
}

/** Choosing a role ticks what it means; Custom keeps the ticks as they are. */
export function withPreset(draft: AccessDraft, preset: AccessPreset): AccessDraft {
  if (preset === "custom") return { ...draft, preset };
  const perms =
    preset === "admin" ? ALL_PERMISSIONS : preset === "editor" ? EDITOR_PRESET : VIEWER_PRESET;
  return { preset, checked: new Set(perms) };
}

export function RoleCards({
  name,
  labelledBy,
  value,
  readOnly,
  refusal,
  onChoose,
}: {
  /** The radio group's name, one per form. */
  name: string;
  labelledBy: string;
  value: AccessPreset;
  readOnly: boolean;
  /** Why a role can't be given by this manager, or null. */
  refusal: (preset: AccessPreset) => string | null;
  onChoose: (preset: AccessPreset) => void;
}) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid gap-2 sm:grid-cols-2">
      {(Object.keys(PRESET_LABEL) as AccessPreset[]).map((p) => (
        <RoleCard
          key={p}
          preset={p}
          name={name}
          checked={value === p}
          disabled={readOnly}
          refusal={readOnly ? null : refusal(p)}
          onChoose={() => onChoose(p)}
        />
      ))}
    </div>
  );
}

/** One tile per module. A permission the manager lacks stays exactly as it is. */
export function PermissionTiles({
  draft,
  readOnly = false,
  scope,
  onChange,
}: {
  draft: AccessDraft;
  readOnly?: boolean;
  /** What the signed-in manager may hand out. */
  scope: ManagerScope;
  onChange: (next: AccessDraft) => void;
}) {
  const { checked } = draft;
  const isAdmin = draft.preset === "admin";
  const outOfReach = (perm: Permission) => !holdsPermission(scope, perm);

  /** Switch some permissions together; a page and what is done on it stay coherent. */
  function set(perms: readonly Permission[], on: boolean) {
    if (isAdmin || readOnly) return;
    const next = withPermissions(checked, perms, on, (p) => !outOfReach(p));
    onChange({ preset: classifyChecked(next), checked: next });
  }

  return (
    <div className="space-y-3">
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
    </div>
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
