"use client";

import { useCallback, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { ChevronDown, Shield, Store, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { panelClass } from "@/components/ui/panel";
import { FilterPill, FilterSearch, pillClass } from "@/components/filters/filter-pill";
import { PageHeader } from "@/components/layout/page-header";
import { DisabledReason } from "@/components/ui/disabled-reason";
import {
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/ui/empty-state";
import { MEMBER_GRID, MemberRow, RemovedRow } from "@/components/user/member-row";
import { MemberDrawer } from "@/components/user/member-drawer";
import { INVITE_NAME_ID, InvitePanel } from "@/components/user/invite-panel";
import { AdminSetPasswordDialog } from "@/components/user/admin-set-password-dialog";
import { DeactivateMemberDialog } from "@/components/user/deactivate-member-dialog";
import { EndSessionsDialog } from "@/components/user/end-sessions-dialog";
import { RemoveMemberDialog } from "@/components/user/remove-member-dialog";
import type { BrandOption } from "@/components/user/brand-fields";
import { setUserStatus } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { cn } from "@/lib/utils";
import type { ManagerScope } from "@/lib/team-guard";
import type { MemberDialog, RemovedMember, TeamMember } from "@/lib/team-member";
import { memberStatus, type MemberStatus } from "@/lib/team-lifecycle";
import { PRESET_LABEL, presetOf, type AccessPreset } from "@/lib/team-presets";

const TABS: readonly { value: MemberStatus; label: string; empty: string }[] = [
  { value: "active", label: "Active", empty: "Nobody on the team yet." },
  { value: "deactivated", label: "Deactivated", empty: "Nobody is deactivated." },
  { value: "removed", label: "Removed", empty: "Nobody has been removed." },
];

const statusOf = (m: TeamMember) => memberStatus({ deactivatedAt: m.deactivatedAt, removedAt: null });

/** The `?member=` param — a shallow presentation param (history API, no render). */
const MEMBER_PARAM = "member";

function writeMemberParam(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(MEMBER_PARAM, id);
  else url.searchParams.delete(MEMBER_PARAM);
  window.history.replaceState(window.history.state, "", url);
}

/**
 * The Team page's client half (D4, 2026-11-06): search, the status tabs with
 * their counts, the role and brand filters, one row per member, the invite
 * panel, the drawer a row opens, and the dialogs — each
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
  removed,
  meId,
  brands,
  scope,
  initialMemberId,
  subtitle,
  info,
  infoLabel,
}: {
  members: TeamMember[];
  /** Removed from the team: shown on their own tab, read only. */
  removed: RemovedMember[];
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
  const [status, setStatus] = useState<MemberStatus>(() => {
    // A deep link to a deactivated member lands on the list they are in.
    const linked = members.find((m) => m.id === initialMemberId);
    return linked ? statusOf(linked) : "active";
  });
  const [role, setRole] = useState<AccessPreset | "all">("all");
  const [brandId, setBrandId] = useState("all");
  const [openId, setOpenId] = useState<string | null>(initialMemberId);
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

  const q = query.trim().toLowerCase();
  const found = useMemo(() => {
    const hit = (m: { name: string; email: string; jobTitle: string | null }) =>
      !q || [m.name, m.email, m.jobTitle ?? ""].some((v) => v.toLowerCase().includes(q));
    const fits = (m: TeamMember) =>
      (role === "all" || presetOf(m.role, m.permissions) === role) &&
      (brandId === "all" ||
        m.role === "admin" ||
        m.allAccounts ||
        m.accountIds.includes(brandId));
    const on = members
      .filter((m) => hit(m) && fits(m))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      active: on.filter((m) => statusOf(m) === "active"),
      deactivated: on.filter((m) => statusOf(m) === "deactivated"),
      removed: removed.filter(hit),
    };
  }, [members, removed, q, role, brandId]);

  const counts: Record<MemberStatus, number> = {
    active: members.filter((m) => statusOf(m) === "active").length,
    deactivated: members.filter((m) => statusOf(m) === "deactivated").length,
    removed: removed.length,
  };
  const onRemoved = status === "removed";
  const filtered = !onRemoved && (role !== "all" || brandId !== "all");
  const clear = () => {
    setQuery("");
    setRole("all");
    setBrandId("all");
  };
  // Someone searched for who isn't on this tab is one press away on theirs.
  const elsewhere = q ? TABS.filter((t) => t.value !== status && found[t.value].length > 0) : [];

  function goToInvite() {
    const field = document.getElementById(INVITE_NAME_ID);
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById("invite")
      ?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
    field?.focus({ preventScroll: true });
  }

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

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="Team"
        subtitle={subtitle}
        info={info}
        infoLabel={infoLabel}
        rightSlot={
          <Button type="button" onClick={goToInvite}>
            <UserPlus />
            Invite
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <FilterSearch value={query} onChange={setQuery} placeholder="Name, email or job title" />
        <div role="group" aria-label="Member status" className="flex flex-wrap gap-1.5">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              aria-pressed={status === t.value}
              onClick={() => setStatus(t.value)}
              className={pillClass(status === t.value)}
            >
              {t.label}
              <span className="text-xs tabular-nums">{counts[t.value]}</span>
            </button>
          ))}
        </div>
        <span aria-hidden className="mx-1 hidden h-5 w-px bg-line sm:block" />
        <ChoicePill
          icon={Shield}
          label="Role"
          value={role}
          options={Object.entries(PRESET_LABEL).map(([value, label]) => ({ value, label }))}
          onChange={(v) => setRole(v as AccessPreset | "all")}
          disabled={onRemoved}
          reason="Removing someone takes their role away, so there is none to filter by."
        />
        <ChoicePill
          icon={Store}
          label="Brand"
          value={brandId}
          options={brands.map((b) => ({ value: b.id, label: b.name }))}
          onChange={setBrandId}
          disabled={onRemoved}
          reason="Removing someone takes their brands away, so there are none to filter by."
        />
      </div>

      {found[status].length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title={
            q
              ? `Nobody here matches “${query.trim()}”.`
              : filtered
                ? "Nobody has this role in this brand."
                : (TABS.find((t) => t.value === status)?.empty ?? "")
          }
          action={
            q || filtered ? (
              <div className="flex flex-wrap justify-center gap-2">
                {elsewhere.map((t) => (
                  <Button
                    key={t.value}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setStatus(t.value)}
                  >
                    {found[t.value].length} in {t.label}
                  </Button>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={clear}>
                  Clear
                </Button>
              </div>
            ) : undefined
          }
          size="sm"
        />
      ) : (
        <div className={panelClass({ padding: "none" })}>
          {/* Column captions for the eye; each fact reads on its own in a row. */}
          <div aria-hidden className={cn(MEMBER_GRID, "mx-2 px-3 py-2.5 text-label text-ink-2")}>
            <span>Member</span>
            <span className="hidden @xl/main:block">{onRemoved ? "" : "Role"}</span>
            <span className="hidden @3xl/main:block">{onRemoved ? "Removed on" : "Brands"}</span>
            <span className="hidden @3xl/main:block">Last sign-in</span>
          </div>
          <ul className="px-2 pb-2">
            {status === "removed"
              ? found.removed.map((m) => <RemovedRow key={m.id} member={m} />)
              : found[status].map((m) => (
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

      <div id="invite" className="scroll-mt-[calc(var(--header)+1rem)]">
        <InvitePanel brands={brands} scope={scope} onOpenMember={open} />
      </div>

      <MemberDrawer
        member={openMember}
        meId={meId}
        brands={brands}
        scope={scope}
        onClose={close}
        onDialog={onDialog}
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

/** One of a few, or all: a filter over the list already here, nothing remembered. */
function ChoicePill({
  icon,
  label,
  value,
  options,
  onChange,
  disabled,
  reason,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled: boolean;
  reason: string;
}) {
  const Icon = icon;
  if (disabled) {
    return (
      <DisabledReason disabled reason={reason}>
        <button type="button" disabled className={pillClass(false, "opacity-60")}>
          <Icon className="h-3.5 w-3.5" />
          {label}
          <ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      </DisabledReason>
    );
  }
  return (
    <FilterPill
      icon={Icon}
      label={label}
      value={options.find((o) => o.value === value)?.label ?? "all"}
      active={value !== "all"}
    >
      {() => (
        <DropdownMenuContent align="start" className="max-h-80 w-52">
          <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
            <DropdownMenuRadioItem value="all">All</DropdownMenuRadioItem>
            {options.map((o) => (
              <DropdownMenuRadioItem key={o.value} value={o.value}>
                <bdi className="truncate">{o.label}</bdi>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      )}
    </FilterPill>
  );
}
