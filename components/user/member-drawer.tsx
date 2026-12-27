"use client";

import { auditPersonHref } from "@/lib/audit-range";
import { useNow } from "@/components/layout/server-render";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, History, KeyRound, LogOut, UserCheck, UserMinus, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserPhotoControl } from "@/components/user/user-photo-control";
import {
  PermissionTiles,
  RoleCards,
  withPreset,
  type AccessDraft,
} from "@/components/user/access-fields";
import {
  BrandFields,
  noBrandChosen,
  type BrandOption,
  type BrandsDraft,
} from "@/components/user/brand-fields";
import { PresetChip, memberAbilities } from "@/components/user/member-row";
import { updateMember } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { dateTimeLabel, isoDate, relativeTime } from "@/lib/format";
import { useNavTransition } from "@/lib/nav-progress";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { holdsEveryBrand, teamGuard, type ManagerScope } from "@/lib/team-guard";
import { JOB_TITLE_MAX_LENGTH, type MemberDialog, type TeamMember } from "@/lib/team-member";
import {
  accessChanged,
  accessPayload,
  effectivePermissions,
  presetOf,
  type AccessPreset,
} from "@/lib/team-presets";
import { Chip } from "@/components/ui/chip";
import Link from "@/components/nav/link";
import { IfCan } from "@/components/auth/permissions-context";
import { AUDIT_GATE } from "@/lib/page-gates";

/**
 * One member, in full (D4, 2026-11-06): the drawer a row opens. Header =
 * identity (the photo is the control); then name and job title, role and
 * permissions, brands, all under ONE "Save changes" pinned at the foot
 * (2026-12-27: each section used to save on its own); then Security, one row
 * per thing that can be done to the person's sign-in, each acting at once. It
 * refuses to close over unsaved changes: a toast says so.
 */
export function MemberDrawer({
  member,
  meId,
  brands,
  scope,
  onClose,
  onDialog,
}: {
  member: TeamMember | null;
  meId: string;
  brands: BrandOption[];
  scope: ManagerScope;
  onClose: () => void;
  onDialog: (dialog: MemberDialog, member: TeamMember) => void;
}) {
  const [dirty, setDirty] = useState(false);
  return (
    <Sheet
      open={member !== null}
      onOpenChange={(o) => {
        if (o) return;
        if (dirty) {
          toast.message("Unsaved changes", { description: "Save or cancel them first." });
          return;
        }
        onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[min(40rem,calc(100vw-1.5rem))] gap-0 sm:max-w-none"
      >
        {member && (
          <MemberEditor
            key={member.id}
            member={member}
            isSelf={member.id === meId}
            brands={brands}
            scope={scope}
            onDirtyChange={setDirty}
            onClose={onClose}
            onDialog={onDialog}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function MemberEditor({
  member,
  isSelf,
  brands,
  scope,
  onDirtyChange,
  onClose,
  onDialog,
}: {
  member: TeamMember;
  isSelf: boolean;
  brands: BrandOption[];
  /** What the signed-in manager may hand out: `teamGuard` decides with it. */
  scope: ManagerScope;
  onDirtyChange: (dirty: boolean) => void;
  onClose: () => void;
  onDialog: (dialog: MemberDialog, member: TeamMember) => void;
}) {
  const now = useNow();
  const [isPending, startTransition] = useNavTransition();
  const [name, setName] = useState(member.name);
  const [jobTitle, setJobTitle] = useState(member.jobTitle ?? "");
  const [access, setAccess] = useState<AccessDraft>(() => ({
    preset: presetOf(member.role, member.permissions),
    checked: effectivePermissions(member.role, member.permissions),
  }));
  const [where, setWhere] = useState<BrandsDraft>(() => ({
    allAccounts: member.allAccounts,
    ids: new Set(member.accountIds),
  }));

  const deactivated = !!member.deactivatedAt;
  const can = memberAbilities(member, isSelf, scope);
  const target = { role: member.role };
  const canChangePhoto = teamGuard(scope, { kind: "photo", target }) === null;

  // The SAME judgement the server makes (lib/team-guard.ts), so nothing here
  // offers what it refuses. Below admin, an admin is read-only altogether.
  const offLimits = teamGuard(scope, { kind: "profile", target }) !== null;
  const accessLocked = isSelf || offLimits;
  const isAdmin = access.preset === "admin";
  // A restricted manager can't narrow someone who has every brand.
  const brandsLocked = accessLocked || (!holdsEveryBrand(scope) && member.allAccounts);
  const savedPreset = presetOf(member.role, member.permissions);
  /** Why a role can't be chosen, or null: the saved one and Custom always can. */
  const roleRefusal = (p: AccessPreset) =>
    p === savedPreset || p === "custom"
      ? null
      : teamGuard(scope, { kind: "access", target: member, role: p, permissions: null });

  // What differs from what is saved, section by section: only that is sent.
  const payload = accessPayload(
    access.preset,
    access.checked,
    // A custom grant keeps the member's tier; a demoted admin becomes an editor.
    member.role === "admin" ? "editor" : member.role,
  );
  const profileDirty =
    !offLimits && (name.trim() !== member.name || jobTitle.trim() !== (member.jobTitle ?? ""));
  const accessDirty = !accessLocked && accessChanged(payload, member);
  const brandsDirty =
    !brandsLocked &&
    !isAdmin &&
    (where.allAccounts !== member.allAccounts ||
      (!where.allAccounts && [...where.ids].sort().join() !== [...member.accountIds].sort().join()));
  const dirty = profileDirty || accessDirty || brandsDirty;
  const invalid = !name.trim() || (!brandsLocked && !isAdmin && noBrandChosen(where));

  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  function save() {
    startTransition(async () => {
      const res = await safeAction(() =>
        updateMember({
          userId: member.id,
          ...(profileDirty && { profile: { name, jobTitle } }),
          ...(accessDirty && { access: payload }),
          ...(brandsDirty && {
            brands: {
              allAccounts: where.allAccounts,
              accountIds: where.allAccounts ? [] : [...where.ids],
            },
          }),
        }),
      );
      if (!res.ok) {
        // The unsaved changes stay, so a retry is one click.
        toastActionFailure(res, "Couldn't save the changes");
        return;
      }
      // The action revalidated: `member` arrives saved in its response, and
      // nothing differs from it any more.
      toast.success(`Saved ${name.trim()}`);
    });
  }

  return (
    <>
      <SheetHeader className="shrink-0 border-b border-line p-5 pr-14">
        <div className="flex items-center gap-3">
          {canChangePhoto ? (
            <UserPhotoControl
              userId={member.id}
              name={member.name}
              avatarUrl={member.avatarUrl}
              size="xl"
            />
          ) : (
            <UserAvatar name={member.name} src={member.avatarUrl} size="xl" />
          )}
          <div className="min-w-0 flex-1">
            <SheetTitle className="flex min-w-0 flex-wrap items-center gap-2 text-base">
              <span className="truncate" dir="auto">{member.name}</span>
              {isSelf && (
                <Chip>You</Chip>
              )}
              <PresetChip member={member} />
              {deactivated && <Chip tone="warn">Deactivated</Chip>}
            </SheetTitle>
            <SheetDescription className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs">
              <span className="truncate">{member.email}</span>
              {member.jobTitle && (
                <>
                  <span aria-hidden>·</span>
                  <span className="truncate" dir="auto">{member.jobTitle}</span>
                </>
              )}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div className="relative min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="member-name" error={name.trim() ? null : "Enter a name."}>
            <Input
              id="member-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={255}
              autoComplete="off"
              dir="auto"
              disabled={offLimits}
            />
          </Field>
          <Field label="Job title" htmlFor="member-job-title">
            <Input
              id="member-job-title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              maxLength={JOB_TITLE_MAX_LENGTH}
              autoComplete="off"
              dir="auto"
              disabled={offLimits}
            />
          </Field>
        </div>

        <section aria-labelledby="member-access-heading" className="space-y-3">
          <h3 id="member-access-heading" className="text-label text-ink-2">
            Role
          </h3>
          {accessLocked && (
            <p className="text-xs text-ink-2">
              {isSelf
                ? "You can't change your own access."
                : "Only an admin can change an admin's access."}
            </p>
          )}
          <RoleCards
            name={`role-${member.id}`}
            labelledBy="member-access-heading"
            value={access.preset}
            readOnly={accessLocked}
            refusal={roleRefusal}
            onChoose={(p) => setAccess(withPreset(access, p))}
          />
          <h3 className="flex items-baseline gap-2 pt-3 text-label text-ink-2">
            Permissions
            <span className="font-medium tabular-nums">
              {access.checked.size} of {ALL_PERMISSIONS.length} on
            </span>
          </h3>
          <PermissionTiles draft={access} readOnly={accessLocked} scope={scope} onChange={setAccess} />
        </section>

        <BrandFields
          draft={where}
          brands={brands}
          isAdmin={isAdmin}
          locked={brandsLocked}
          scope={scope}
          onChange={setWhere}
        />

        <section aria-labelledby="member-security-heading">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 id="member-security-heading" className="text-label text-ink-2">
              Security
            </h3>
            <p className="text-xs tabular-nums text-ink-2">
              <span title={member.lastSignInAt ? dateTimeLabel(member.lastSignInAt) : undefined}>
                {member.lastSignInAt
                  ? `Last sign-in ${relativeTime(member.lastSignInAt, now)}`
                  : "Never signed in"}
              </span>{" "}
              · Joined {isoDate(member.createdAt)}
            </p>
          </div>
          <div className="mt-1 divide-y divide-line">
            {can.password && (
              <SecurityRow
                icon={<KeyRound />}
                title="Set a new password"
                note="Signs them out everywhere and disconnects their apps."
              >
                <Button type="button" size="sm" variant="outline" onClick={() => onDialog("password", member)}>
                  Set password
                </Button>
              </SecurityRow>
            )}
            {can.sessions && !deactivated && (
              <SecurityRow
                icon={<LogOut />}
                title="Sign out everywhere"
                note="Every device and connected app, at once."
              >
                <Button type="button" size="sm" variant="outline" onClick={() => onDialog("sessions", member)}>
                  Sign out
                </Button>
              </SecurityRow>
            )}
            {can.status &&
              (deactivated ? (
                <SecurityRow icon={<UserCheck />} title="Reactivate" note="They can sign in again.">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onDialog("reactivate", member)}
                  >
                    Reactivate
                  </Button>
                </SecurityRow>
              ) : (
                <SecurityRow
                  icon={<UserX />}
                  title="Deactivate"
                  note="They can't sign in. It can be turned back on."
                >
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onDialog("deactivate", member)}
                  >
                    Deactivate
                  </Button>
                </SecurityRow>
              ))}
            {can.remove && (
              <SecurityRow
                icon={<UserMinus />}
                title="Remove from the team"
                note="Final. Their name stays on their work; the email is freed."
              >
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="bg-neg/10 text-neg hover:bg-neg/15 hover:text-neg"
                  onClick={() => onDialog("remove", member)}
                >
                  Remove…
                </Button>
              </SecurityRow>
            )}
            <IfCan perm={AUDIT_GATE}>
              <SecurityRow icon={<History />} title="What they did" note="Their lines in the audit log.">
                <Button asChild size="sm" variant="ghost" className="text-module-ink">
                  <Link href={auditPersonHref(member.id)}>
                    Audit log
                    <ArrowRight />
                  </Link>
                </Button>
              </SecurityRow>
            </IfCan>
          </div>
        </section>
      </div>

      {!offLimits && (
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
          {dirty && (
            <span role="status" className="mr-auto text-xs font-semibold text-ink-2">
              Unsaved changes
            </span>
          )}
          <Button type="button" variant="ghost" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={save} disabled={isPending || !dirty || invalid}>
            {isPending ? "Saving…" : "Save changes"}
          </Button>
        </div>
      )}
    </>
  );
}

/** One thing to do to this person's sign-in: what it is, what it does, its button. */
function SecurityRow({
  icon,
  title,
  note,
  children,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 py-2.5">
      <span className="shrink-0 text-ink-2 [&>svg]:size-4" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-ink">{title}</div>
        <p className="text-xs text-ink-2">{note}</p>
      </div>
      {children}
    </div>
  );
}
