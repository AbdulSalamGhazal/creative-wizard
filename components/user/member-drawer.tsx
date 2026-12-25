"use client";

import { useNow } from "@/components/layout/server-render";
import { useCallback, useState, type ReactNode } from "react";
import { ArrowRight, History, KeyRound, LogOut, UserCheck, UserMinus, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { UserAvatar } from "@/components/user/user-avatar";
import { UserPhotoControl } from "@/components/user/user-photo-control";
import { MemberAccessEditor } from "@/components/user/member-access-editor";
import { UserBrandsSection, type BrandOption } from "@/components/user/user-brands-section";
import { PresetChip, brandsSummary, memberAbilities } from "@/components/user/member-row";
import { dateTimeLabel, isoDate, relativeTime } from "@/lib/format";
import { teamGuard, type ManagerScope } from "@/lib/team-guard";
import type { MemberDialog, TeamMember } from "@/lib/team-member";
import { Chip } from "@/components/ui/chip";
import Link from "@/components/nav/link";
import { IfCan } from "@/components/auth/permissions-context";
import { AUDIT_GATE } from "@/lib/page-gates";

/**
 * One member, in full (D4, 2026-11-06): the drawer a row opens. Header =
 * identity (the photo is the control, as on the old card); then Role and
 * permissions, Brands, and Security: one row per thing that can be done to the
 * person's sign-in (password, sessions, deactivate / reactivate, remove), each
 * saying what it does. The header stays while the body scrolls. It refuses to close over unsaved
 * changes in either editor — a toast says so — because a drawer that
 * swallows a half-edited permission grid is the bug the old card never had.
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
  const now = useNow();
  const [accessDirty, setAccessDirty] = useState(false);
  const [brandsDirty, setBrandsDirty] = useState(false);
  const onAccessDirty = useCallback((d: boolean) => setAccessDirty(d), []);
  const onBrandsDirty = useCallback((d: boolean) => setBrandsDirty(d), []);
  const dirty = accessDirty || brandsDirty;

  const isSelf = member?.id === meId;
  const deactivated = !!member?.deactivatedAt;
  const can = member ? memberAbilities(member, isSelf, scope) : null;
  const canChangePhoto =
    !!member && teamGuard(scope, { kind: "photo", target: { role: member.role } }) === null;

  return (
    <Sheet
      open={member !== null}
      onOpenChange={(o) => {
        if (o) return;
        if (dirty) {
          toast.message("Unsaved changes", { description: "Save or discard them first." });
          return;
        }
        onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-[min(40rem,calc(100vw-1.5rem))] gap-0 sm:max-w-none"
      >
        {member && can && (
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
                    <span aria-hidden>·</span>
                    <span className="truncate">{brandsSummary(member, brands)}</span>
                  </SheetDescription>
                </div>
              </div>
            </SheetHeader>

            <div className="relative min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-5">
              <MemberAccessEditor
                user={member}
                isSelf={isSelf}
                scope={scope}
                onDirtyChange={onAccessDirty}
              />

              <UserBrandsSection
                userId={member.id}
                isSelf={isSelf}
                isAdmin={member.role === "admin"}
                brands={brands}
                scope={scope}
                initialAllAccounts={member.allAccounts}
                initialAccountIds={member.accountIds}
                onDirtyChange={onBrandsDirty}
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
                        <Link href={`/admin/audit?actor=${member.id}`}>
                          Audit log
                          <ArrowRight />
                        </Link>
                      </Button>
                    </SecurityRow>
                  </IfCan>
                </div>
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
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
