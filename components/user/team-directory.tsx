"use client";

import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { panelClass } from "@/components/ui/panel";
import { FilterSearch } from "@/components/filters/filter-pill";
import { PageHeader } from "@/components/layout/page-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { EmptyState } from "@/components/ui/empty-state";
import { MEMBER_GRID, MemberRow } from "@/components/user/member-row";
import { MemberDrawer } from "@/components/user/member-drawer";
import { InviteMemberDialog } from "@/components/user/invite-member-dialog";
import { AdminSetPasswordDialog } from "@/components/user/admin-set-password-dialog";
import { DeactivateMemberDialog } from "@/components/user/deactivate-member-dialog";
import { EndSessionsDialog } from "@/components/user/end-sessions-dialog";
import { RemoveMemberDialog } from "@/components/user/remove-member-dialog";
import type { BrandOption } from "@/components/user/user-brands-section";
import { setUserStatus } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { cn } from "@/lib/utils";
import { holdsBrand, type ManagerScope } from "@/lib/team-guard";
import type { MemberDialog, TeamMember } from "@/lib/team-member";

type StatusFilter = "all" | "active" | "deactivated";

/** The `?member=` param — a shallow presentation param (history API, no render). */
const MEMBER_PARAM = "member";

function writeMemberParam(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(MEMBER_PARAM, id);
  else url.searchParams.delete(MEMBER_PARAM);
  window.history.replaceState(window.history.state, "", url);
}

/**
 * The Team page's client half (D4, 2026-11-06): search, the status filter,
 * one row per member, the drawer a row opens, and the dialogs — each
 * rendered ONCE here and opened by a row's menu or by the drawer, so the two
 * entry points share one state machine. The open drawer is mirrored into
 * `?member=<id>` so a reload or a shared link lands on the same person;
 * writing it is history-API only (a presentation param, ui-system.md).
 *
 * Reactivation has no dialog: putting access back is the recoverable
 * direction, so it is one click with a toast (ux-standards "Economy").
 */
export function TeamDirectory({
  members,
  meId,
  brands,
  scope,
  initialMemberId,
  subtitle,
  info,
  infoLabel,
}: {
  members: TeamMember[];
  meId: string;
  brands: BrandOption[];
  scope: ManagerScope;
  /** From `?member=` on the server render, so a deep link opens the drawer. */
  initialMemberId: string | null;
  /** The page header's own lines; it is drawn here because Invite sits in it. */
  subtitle: string;
  info: ReactNode;
  infoLabel: string;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState<string | null>(initialMemberId);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [dialog, setDialog] = useState<{ kind: MemberDialog; member: TeamMember } | null>(null);
  const [, startTransition] = useTransition();

  // The drawer shows the LATEST version of its member — after a save the
  // revalidated list arrives in the action's response and the drawer follows.
  const openMember = useMemo(
    () => (openId ? (members.find((m) => m.id === openId) ?? null) : null),
    [members, openId],
  );
  // A member who was removed under an open drawer closes it.
  useEffect(() => {
    if (openId && !openMember) {
      setOpenId(null);
      writeMemberParam(null);
    }
  }, [openId, openMember]);

  const open = useCallback((id: string) => {
    setOpenId(id);
    writeMemberParam(id);
  }, []);
  const close = useCallback(() => {
    setOpenId(null);
    writeMemberParam(null);
  }, []);

  const counts = useMemo(() => {
    const deactivated = members.filter((m) => m.deactivatedAt !== null).length;
    return { all: members.length, active: members.length - deactivated, deactivated };
  }, [members]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members
      .filter((m) =>
        status === "all" ? true : status === "active" ? !m.deactivatedAt : !!m.deactivatedAt,
      )
      .filter((m) => !q || m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      // Active first, then by name — a deactivated member sits at the bottom.
      .sort((a, b) => {
        const da = a.deactivatedAt ? 1 : 0;
        const db = b.deactivatedAt ? 1 : 0;
        return da - db || a.name.localeCompare(b.name);
      });
  }, [members, query, status]);

  // An invite can only hand out brands the manager belongs to.
  const grantableBrands = useMemo(
    () => brands.filter((b) => holdsBrand(scope, b.id)),
    [brands, scope],
  );

  const onDialog = useCallback((kind: MemberDialog, member: TeamMember) => {
    if (kind === "reactivate") {
      startTransition(async () => {
        const res = await safeAction(() => setUserStatus({ userId: member.id, active: true }));
        if (!res.ok) {
          toastActionFailure(res, "Couldn't reactivate");
          return;
        }
        toast.success(`Reactivated ${member.name}`);
      });
      return;
    }
    setDialog({ kind, member });
  }, []);

  const dialogOpen = (kind: MemberDialog) => dialog?.kind === kind;
  const closeDialog = (o: boolean) => {
    if (!o) setDialog(null);
  };

  const statusOptions = [
    { value: "all" as const, label: `All · ${counts.all}` },
    { value: "active" as const, label: `Active · ${counts.active}` },
    {
      value: "deactivated" as const,
      label: `Deactivated · ${counts.deactivated}`,
      disabled: counts.deactivated === 0,
      title: counts.deactivated === 0 ? "Nobody is deactivated." : undefined,
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Team"
        subtitle={subtitle}
        info={info}
        infoLabel={infoLabel}
        rightSlot={
          <Button type="button" onClick={() => setInviteOpen(true)}>
            <UserPlus />
            Invite
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <FilterSearch value={query} onChange={setQuery} placeholder="Name or email" />
        <SegmentedControl
          options={statusOptions}
          value={status}
          onChange={setStatus}
          ariaLabel="Member status"
        />
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={
            query.trim()
              ? `Nobody matches “${query.trim()}”.`
              : status === "deactivated"
                ? "Nobody is deactivated."
                : "Nobody on the team yet."
          }
          hint={query.trim() ? "Try a shorter name, or the start of an email." : undefined}
          action={
            query.trim() || status !== "all" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setStatus("all");
                }}
              >
                Show everyone
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={() => setInviteOpen(true)}>
                <UserPlus className="h-3.5 w-3.5" />
                Invite a member
              </Button>
            )
          }
          size="sm"
        />
      ) : (
        <div className={panelClass({ padding: "none" })}>
          {/* Column captions for the eye; each fact reads on its own in a row. */}
          <div aria-hidden className={cn(MEMBER_GRID, "mx-2 px-3 py-2.5 text-label text-ink-2")}>
            <span>Member</span>
            <span className="hidden @xl/main:block">Role</span>
            <span className="hidden @3xl/main:block">Brands</span>
            <span className="hidden @3xl/main:block">Last sign-in</span>
          </div>
          <ul className="px-2 pb-2">
            {shown.map((m) => (
              <MemberRow
                key={m.id}
                member={m}
                isSelf={m.id === meId}
                brands={brands}
                scope={scope}
                onOpen={open}
                onDialog={onDialog}
              />
            ))}
          </ul>
        </div>
      )}

      <MemberDrawer
        member={openMember}
        meId={meId}
        brands={brands}
        scope={scope}
        onClose={close}
        onDialog={onDialog}
      />

      <InviteMemberDialog
        brands={grantableBrands}
        scope={scope}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onInvited={(id) => {
          if (id) open(id);
        }}
      />
      <AdminSetPasswordDialog
        member={dialog?.member ?? null}
        open={dialogOpen("password")}
        onOpenChange={closeDialog}
      />
      <EndSessionsDialog
        member={dialog?.member ?? null}
        open={dialogOpen("sessions")}
        onOpenChange={closeDialog}
      />
      <DeactivateMemberDialog
        member={dialog?.member ?? null}
        open={dialogOpen("deactivate")}
        onOpenChange={closeDialog}
      />
      <RemoveMemberDialog
        member={dialog?.member ?? null}
        open={dialogOpen("remove")}
        onOpenChange={closeDialog}
        onRemoved={(id) => {
          if (openId === id) close();
        }}
      />
    </>
  );
}
