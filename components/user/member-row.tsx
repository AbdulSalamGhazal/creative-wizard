"use client";

import { auditPersonHref } from "@/lib/audit-range";
import { useNow } from "@/components/layout/server-render";
import { History, KeyRound, LogOut, MoreHorizontal, Settings2, UserCheck, UserMinus, UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/user/user-avatar";
import { cn } from "@/lib/utils";
import { dateTimeLabel, isoDate, relativeTime } from "@/lib/format";
import { PRESET_LABEL, presetOf } from "@/lib/team-presets";
import { memberStatus } from "@/lib/team-lifecycle";
import type { MemberDialog, RemovedMember, TeamMember } from "@/lib/team-member";
import type { BrandOption } from "@/components/user/brand-fields";
import { teamGuard, type ManagerScope, type MemberAccess } from "@/lib/team-guard";
import { Chip } from "@/components/ui/chip";
import Link from "@/components/nav/link";
import { IfCan } from "@/components/auth/permissions-context";
import { AUDIT_GATE } from "@/lib/page-gates";

/** Which lifecycle actions the guard lets this manager take on this member. */
export function memberAbilities(member: TeamMember, isSelf: boolean, scope: ManagerScope) {
  const target: MemberAccess = {
    role: member.role,
    permissions: member.permissions,
    allAccounts: member.allAccounts,
    accountIds: member.accountIds,
  };
  const ok = (change: Parameters<typeof teamGuard>[1]) => teamGuard(scope, change) === null;
  return {
    password: ok({ kind: "password", target }),
    sessions: !isSelf && ok({ kind: "sessions", target }),
    status: !isSelf && ok({ kind: "status", target }),
    remove: !isSelf && ok({ kind: "remove", target }),
  };
}

const PRESET_TONE = { admin: "brand", editor: "info", viewer: "neutral", custom: "warn" } as const;

/** The access preset as a tag — the row and the drawer header. */
export function PresetChip({ member }: { member: TeamMember }) {
  const preset = presetOf(member.role, member.permissions);
  return <Chip tone={PRESET_TONE[preset]}>{PRESET_LABEL[preset]}</Chip>;
}

/** "All brands" or the brand names. */
export function brandsSummary(member: TeamMember, brands: BrandOption[]): string {
  if (member.role === "admin" || member.allAccounts) return "All brands";
  const names = brands.filter((b) => member.accountIds.includes(b.id)).map((b) => b.name);
  return names.length === 0 ? "No brands" : names.join(", ");
}

/** The list's columns, shared by its captions and every row. */
export const MEMBER_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 @xl/main:grid-cols-[minmax(0,1fr)_6rem_13rem] @3xl/main:grid-cols-[minmax(0,2fr)_6rem_minmax(0,1fr)_8rem_13rem]";

function EmailAndTitle({ member }: { member: Pick<TeamMember, "email" | "jobTitle"> }) {
  return (
    <span
      className="block truncate text-xs text-ink-2"
      title={member.jobTitle ? `${member.email} · ${member.jobTitle}` : member.email}
    >
      {member.email}
      {member.jobTitle && (
        <>
          {" · "}
          <bdi>{member.jobTitle}</bdi>
        </>
      )}
    </span>
  );
}

/**
 * Someone removed from the team: a tombstone, read only. Nothing opens and
 * nothing can be done to them; what they did is one click away in the log.
 */
export function RemovedRow({ member }: { member: RemovedMember }) {
  const now = useNow();
  const lastSeen = member.lastSignInAt ? relativeTime(member.lastSignInAt, now) : "Never signed in";
  return (
    <li className={cn(MEMBER_GRID, "border-t border-line px-3 py-2.5 text-[13px] text-ink-2")}>
      <div className="flex min-w-0 items-center gap-3">
        <UserAvatar name={member.name} src={member.avatarUrl} size="lg" className="opacity-60" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink-2" dir="auto">
            {member.name}
          </span>
          <EmailAndTitle member={member} />
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs @xl/main:hidden">
            <Chip>Removed</Chip>
            <span className="tabular-nums">{isoDate(member.removedAt)}</span>
          </span>
        </span>
      </div>
      <div className="hidden @xl/main:block">
        <Chip>Removed</Chip>
      </div>
      <div className="hidden tabular-nums @3xl/main:block" title={dateTimeLabel(member.removedAt)}>
        {isoDate(member.removedAt)}
      </div>
      <div
        className="hidden whitespace-nowrap tabular-nums @3xl/main:block"
        title={member.lastSignInAt ? dateTimeLabel(member.lastSignInAt) : undefined}
      >
        {lastSeen}
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="hidden tabular-nums @xl/main:inline @3xl/main:hidden">
          {isoDate(member.removedAt)}
        </span>
        <IfCan perm={AUDIT_GATE}>
          <Button asChild size="icon" variant="ghost" className="h-8 w-8 text-ink-2">
            <Link
              href={auditPersonHref(member.id)}
              aria-label={`What ${member.name} did, in the audit log`}
              title="What they did"
            >
              <History className="h-4 w-4" />
            </Link>
          </Button>
        </IfCan>
      </div>
    </li>
  );
}

/**
 * One member of the Team page (D4, 2026-11-06): who they are, what they are
 * (the preset badge), where (brands), when they were last in, and the ⋯ menu
 * of everything the guard allows. The whole row opens the drawer (the name is
 * its button). A list row rather than a `DataTable`: a directory of
 * people has five short facts and no sorting, totals or export to offer. On a
 * narrow page the role, brands and last sign-in fold under the name.
 */
export function MemberRow({
  member,
  isSelf,
  brands,
  scope,
  onOpen,
  onDialog,
}: {
  member: TeamMember;
  isSelf: boolean;
  brands: BrandOption[];
  scope: ManagerScope;
  onOpen: (id: string) => void;
  onDialog: (dialog: MemberDialog, member: TeamMember) => void;
}) {
  const status = memberStatus({ deactivatedAt: member.deactivatedAt, removedAt: null });
  const now = useNow();
  const deactivated = status === "deactivated";
  const can = memberAbilities(member, isSelf, scope);
  const anyAction = can.password || can.sessions || can.status || can.remove;
  const neverSignedIn = member.lastSignInAt === null;

  const lastSeen = (
    <span
      className={cn("tabular-nums", neverSignedIn && "text-ink-2")}
      title={
        neverSignedIn
          ? `Added ${isoDate(member.createdAt)}, has not signed in yet`
          : `Last sign-in ${dateTimeLabel(member.lastSignInAt)}`
      }
    >
      {neverSignedIn ? "Never signed in" : relativeTime(member.lastSignInAt, now)}
    </span>
  );

  return (
    <li
      className={cn(
        MEMBER_GRID,
        "cursor-pointer border-t border-line px-3 py-2.5 text-[13px] text-ink transition-colors hover:bg-surface-2",
      )}
      onClick={() => onOpen(member.id)}
    >
      <div className={cn("min-w-0", deactivated && "opacity-60")}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(member.id);
          }}
          className="flex w-full min-w-0 items-center gap-3 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
          aria-label={`Open ${member.name}`}
        >
          <UserAvatar name={member.name} src={member.avatarUrl} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold text-ink" dir="auto">
                {member.name}
              </span>
              {isSelf && <Chip>You</Chip>}
            </span>
            <EmailAndTitle member={member} />
            <span className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2 @3xl/main:hidden">
              <span className="inline-flex gap-1 @xl/main:hidden">
                <PresetChip member={member} />
                {deactivated && <Chip tone="warn">Deactivated</Chip>}
              </span>
              <span className="min-w-0 truncate">{brandsSummary(member, brands)}</span>
              {lastSeen}
            </span>
          </span>
        </button>
      </div>
      <div className={cn("hidden @xl/main:block", deactivated && "opacity-60")}>
        <PresetChip member={member} />
      </div>
      <div className={cn("hidden min-w-0 truncate @3xl/main:block", deactivated && "opacity-60")}>
        {brandsSummary(member, brands)}
      </div>
      <div
        className={cn(
          "hidden whitespace-nowrap @3xl/main:block",
          deactivated && "opacity-60",
        )}
      >
        {lastSeen}
      </div>

      <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
        {deactivated && (
          <Chip tone="warn" className="hidden @xl/main:inline-flex">
            Deactivated
          </Chip>
        )}
        {deactivated && can.status && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => onDialog("reactivate", member)}
            className="hidden @xl/main:inline-flex"
          >
            <UserCheck className="h-3 w-3" />
            Reactivate
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="h-8 w-8 text-ink-3 hover:text-ink"
              aria-label={`Actions for ${member.name}`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onSelect={() => onOpen(member.id)}>
              <Settings2 className="h-3.5 w-3.5" />
              Edit
            </DropdownMenuItem>
            {can.password && (
              <DropdownMenuItem onSelect={() => onDialog("password", member)}>
                <KeyRound className="h-3.5 w-3.5" />
                Set password
              </DropdownMenuItem>
            )}
            {can.sessions && !deactivated && (
              <DropdownMenuItem onSelect={() => onDialog("sessions", member)}>
                <LogOut className="h-3.5 w-3.5" />
                Sign out everywhere
              </DropdownMenuItem>
            )}
            {anyAction && (can.status || can.remove) && <DropdownMenuSeparator />}
            {can.status &&
              (deactivated ? (
                <DropdownMenuItem onSelect={() => onDialog("reactivate", member)}>
                  <UserCheck className="h-3.5 w-3.5" />
                  Reactivate
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => onDialog("deactivate", member)}>
                  <UserX className="h-3.5 w-3.5" />
                  Deactivate
                </DropdownMenuItem>
              ))}
            {can.remove && (
              <DropdownMenuItem
                onSelect={() => onDialog("remove", member)}
                className="text-neg focus:text-neg"
              >
                <UserMinus className="h-3.5 w-3.5" />
                Remove from team…
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
