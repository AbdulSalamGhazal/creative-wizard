"use client";

import { useState, useTransition } from "react";
import { Check, Copy, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { inviteUser } from "@/app/actions/user";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { generateStarterPassword } from "@/lib/starter-password";
import { PRESET_DESCRIPTION, PRESET_LABEL } from "@/lib/team-presets";
import { BrandChecklist, type BrandOption } from "@/components/user/user-brands-section";
import { PasswordField } from "@/components/user/password-field";
import { holdsEveryBrand, teamGuard, type ManagerScope } from "@/lib/team-guard";
import { roleEnum, type RoleTier } from "@/lib/enums";

/** Roles in the picker's order — least access first, DERIVED from the enum. */
const ROLE_ORDER: readonly RoleTier[] = [...roleEnum].reverse();

interface Handed {
  name: string;
  email: string;
  password: string;
  userId: string | undefined;
}

/**
 * Invite a member (D4, 2026-11-06) — the header's one button, opening the
 * house dialog in two steps. The form takes name, email, starting access and
 * brands; the starter password is GENERATED (the inviter can still type one).
 * On success the dialog turns into the hand-over: the credentials, shown once
 * with a Copy button, because the app has no mailer and the inviter passes
 * them on over a trusted channel (the API-token dialog's pattern). The old
 * always-open form made the inviter remember what they had typed.
 */
export function InviteMemberDialog({
  brands,
  scope,
  open,
  onOpenChange,
  onInvited,
}: {
  /** The brands this manager may grant (all of them, unless restricted). */
  brands: BrandOption[];
  /** What the signed-in manager may hand out — `teamGuard` decides with it. */
  scope: ManagerScope;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The directory opens the new member's row. */
  onInvited?: (userId: string | undefined) => void;
}) {
  // Below admin, offer only the starting access the guard would accept: never
  // Admin, and Editor only for someone who holds the whole preset (D1).
  const everyBrand = holdsEveryBrand(scope);
  const roles = ROLE_ORDER.filter(
    (r) =>
      teamGuard(scope, { kind: "invite", role: r, allAccounts: everyBrand, accountIds: [] }) ===
      null,
  );
  const defaultRole: RoleTier = roles.includes("editor") ? "editor" : "viewer";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<RoleTier>(defaultRole);
  const [password, setPassword] = useState(() => generateStarterPassword());
  // A manager restricted to some brands can't grant "All brands".
  const [allAccounts, setAllAccounts] = useState(everyBrand);
  const [accountIds, setAccountIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [handed, setHanded] = useState<Handed | null>(null);
  const [copied, setCopied] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Admins always see every brand — the picker is meaningless for them.
  const brandsLocked = role === "admin";
  const noneChosen = !brandsLocked && !allAccounts && accountIds.size === 0;

  function reset() {
    setName("");
    setEmail("");
    setRole(defaultRole);
    setPassword(generateStarterPassword());
    setAllAccounts(everyBrand);
    setAccountIds(new Set());
    setError(null);
    setHanded(null);
    setCopied(false);
  }

  function toggleBrand(id: string) {
    setAccountIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (noneChosen) {
      setError("Select at least one brand.");
      return;
    }
    startTransition(async () => {
      const res = await safeAction(() =>
        inviteUser({
          name: name.trim(),
          email: email.trim(),
          role,
          password,
          allAccounts: brandsLocked ? true : allAccounts,
          accountIds: brandsLocked || allAccounts ? [] : [...accountIds],
        }),
      );
      if (!res.ok) {
        // Every field keeps what was typed.
        toastActionFailure(res, "Invite failed", { inline: setError });
        return;
      }
      toast.success(`Added ${name.trim()} to the team`);
      setHanded({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        userId: "userId" in res ? res.userId : undefined,
      });
    });
  };

  async function copyCredentials() {
    if (!handed) return;
    try {
      await navigator.clipboard.writeText(
        `Wizard sign-in\nEmail: ${handed.email}\nPassword: ${handed.password}`,
      );
      setCopied(true);
      toast.success("Sign-in details copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy — select and copy manually.");
    }
  }

  function close() {
    const invited = handed?.userId;
    onOpenChange(false);
    // Defer reset so the dialog's close animation doesn't flash the form.
    setTimeout(reset, 200);
    if (handed) onInvited?.(invited);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (isPending) return;
        if (!o) close();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        {handed ? (
          <>
            <DialogHeader>
              <DialogTitle>Share {handed.name}&apos;s sign-in</DialogTitle>
              <DialogDescription>
                This is the only time the password is shown. Pass both lines on over a trusted
                channel; they can change the password from their account menu.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 rounded-md bg-module-soft px-3.5 py-3 text-sm font-semibold">
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-xs font-semibold text-ink-2">Email</span>
                <span className="min-w-0 flex-1 select-all truncate text-ink">{handed.email}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-16 shrink-0 text-xs font-semibold text-ink-2">Password</span>
                <span className="min-w-0 flex-1 select-all truncate text-ink">{handed.password}</span>
              </div>
            </div>
            <DialogFooter className="sm:justify-between">
              <Button type="button" variant="outline" onClick={copyCredentials}>
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy both"}
              </Button>
              <Button type="button" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Invite a member</DialogTitle>
              <DialogDescription>
                They sign in with the email and the starter password shown after this step.
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Name" htmlFor="invite-name">
                <Input
                  id="invite-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Full name"
                  autoComplete="off"
                  required
                  autoFocus
                />
              </Field>
              <Field label="Email" htmlFor="invite-email">
                <Input
                  id="invite-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@urjwan.com"
                  autoComplete="off"
                  required
                />
              </Field>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Starting access" htmlFor="invite-access">
                <Select value={role} onValueChange={(v) => setRole(v as RoleTier)}>
                  <SelectTrigger id="invite-access" className="w-full">
                    {/* The trigger shows the name alone; the description is the list's. */}
                    <SelectValue>{PRESET_LABEL[role]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {roles.map((r) => (
                      <SelectItem key={r} value={r}>
                        <span className="flex flex-col">
                          <span>{PRESET_LABEL[r]}</span>
                          <span className="text-[10px] text-ink-2">{PRESET_DESCRIPTION[r]}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Starter password" htmlFor="invite-password">
                <PasswordField
                  id="invite-password"
                  value={password}
                  onChange={setPassword}
                  disabled={isPending}
                  minLength={PASSWORD_MIN_LENGTH}
                />
              </Field>
            </div>

            {/* The brand toggles are several buttons — the label names them as a group. */}
            <div className="space-y-1.5" role="group" aria-labelledby="invite-brands">
              <Label id="invite-brands" className="text-xs font-semibold text-ink-2">Brands</Label>
              {brandsLocked ? (
                <p className="text-xs text-ink-2">Admins can always see every brand.</p>
              ) : (
                <>
                  {everyBrand && (
                    <label className="flex cursor-pointer items-center gap-2 text-[13px] font-medium text-ink">
                      <Checkbox
                        checked={allAccounts}
                        onCheckedChange={(v) => setAllAccounts(v === true)}
                        aria-label="All brands, including brands created later"
                      />
                      All brands, including brands created later
                    </label>
                  )}
                  {!allAccounts && (
                    <BrandChecklist brands={brands} checked={accountIds} onToggle={toggleBrand} />
                  )}
                </>
              )}
            </div>

            {error && <Callout role="alert">{error}</Callout>}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={close} disabled={isPending}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  isPending ||
                  !name.trim() ||
                  !email.trim() ||
                  password.length < PASSWORD_MIN_LENGTH ||
                  noneChosen
                }
              >
                <UserPlus className="h-4 w-4" />
                {isPending ? "Adding…" : "Add to team"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
