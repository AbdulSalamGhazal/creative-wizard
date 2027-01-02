"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowRight, Check, Copy, Dices, KeyRound, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { inviteUser } from "@/app/actions/user";
import { BrandMark } from "@/components/account/brand-mark";
import { pillClass } from "@/components/filters/filter-pill";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { panelClass } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { PermissionTiles, withPreset, type AccessDraft } from "@/components/user/access-fields";
import {
  noBrandChosen,
  toggled,
  type BrandOption,
  type BrandsDraft,
} from "@/components/user/brand-fields";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { generateStarterPassword } from "@/lib/starter-password";
import { holdsBrand, holdsEveryBrand, teamGuard, type ManagerScope } from "@/lib/team-guard";
import { PRESET_DESCRIPTION, PRESET_LABEL, accessPayload, type AccessPreset } from "@/lib/team-presets";

/** The name field: the header's Invite puts the cursor there. */
export const INVITE_NAME_ID = "invite-name";

const PRESETS: readonly AccessPreset[] = ["editor", "viewer", "custom"];

interface Handed {
  name: string;
  email: string;
  password: string;
  userId: string | undefined;
}

/**
 * "Invite a person", a panel under the team (2026-12-27; it was a dialog). The
 * app sends no email, so the starter password is made here and the inviter
 * hands it over; once they are added the panel turns into that hand-over, the
 * only time both lines are shown.
 *
 * Below admin, only what the guard would accept can be picked (D1): never
 * Admin, a role only when the manager holds all of it, their own brands only.
 */
export function InvitePanel({
  brands,
  scope,
  onOpenMember,
}: {
  brands: BrandOption[];
  /** What the signed-in manager may hand out: `teamGuard` decides with it. */
  scope: ManagerScope;
  onOpenMember: (userId: string) => void;
}) {
  const everyBrand = holdsEveryBrand(scope);
  const refusal = (p: AccessPreset) =>
    p === "custom"
      ? null
      : teamGuard(scope, { kind: "invite", role: p, allAccounts: everyBrand, accountIds: [] });

  const startPreset = PRESETS.find((p) => refusal(p) === null) ?? "custom";
  const startAccess = (): AccessDraft =>
    withPreset({ preset: startPreset, checked: new Set() }, startPreset);
  const startBrands = (): BrandsDraft => {
    const mine = brands.filter((b) => holdsBrand(scope, b.id));
    return { allAccounts: everyBrand, ids: new Set(!everyBrand && mine.length === 1 ? [mine[0]!.id] : []) };
  };

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<AccessDraft>(startAccess);
  // Custom stays the pick even while its ticks happen to spell out a preset.
  const [custom, setCustom] = useState(startPreset === "custom");
  const [where, setWhere] = useState<BrandsDraft>(startBrands);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [handed, setHanded] = useState<Handed | null>(null);
  const [isPending, startTransition] = useTransition();

  // Made in the browser, never in the page the server sent.
  useEffect(() => setPassword(generateStarterPassword()), []);

  const isAdmin = access.preset === "admin";
  const firstName = name.trim().split(/\s+/)[0] ?? "";
  const ready =
    !!firstName &&
    !!email.trim() &&
    password.length >= PASSWORD_MIN_LENGTH &&
    (isAdmin || !noBrandChosen(where));

  function reset() {
    setName("");
    setEmail("");
    setAccess(startAccess());
    setCustom(startPreset === "custom");
    setWhere(startBrands());
    setPassword(generateStarterPassword());
    setError(null);
    setHanded(null);
  }

  function choose(p: AccessPreset) {
    setCustom(p === "custom");
    if (p !== "custom") return setAccess(withPreset(access, p));
    // Start from the role that was picked, less what the manager can't give.
    const held = [...access.checked].filter(
      (perm) => scope.isAdmin || (scope.permissions as readonly string[]).includes(perm),
    );
    setAccess({ preset: "custom", checked: new Set(held) });
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!ready) return;
    setError(null);
    startTransition(async () => {
      const res = await safeAction(() =>
        inviteUser({
          name: name.trim(),
          email: email.trim(),
          ...accessPayload(access.preset, access.checked, "editor"),
          password,
          allAccounts: isAdmin || where.allAccounts,
          accountIds: isAdmin || where.allAccounts ? [] : [...where.ids],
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
  }

  if (handed) {
    return (
      <section aria-labelledby="invite-heading" className={panelClass()}>
        <PanelHead title={`Hand over ${handed.name}'s sign-in`}>
          The only time the password is shown. They can change it from their account menu.
        </PanelHead>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 rounded-md bg-module-soft px-4 py-3 text-sm">
          <dt className="text-xs leading-5 font-semibold text-ink-2">Email</dt>
          <dd className="break-all font-semibold text-ink select-all">{handed.email}</dd>
          <dt className="text-xs leading-5 font-semibold text-ink-2">Password</dt>
          <dd className="break-all font-semibold text-ink select-all">{handed.password}</dd>
        </dl>
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          {handed.userId && (
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-module-ink"
              onClick={() => onOpenMember(handed.userId!)}
            >
              Open their access
              <ArrowRight />
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={reset}>
            Done
          </Button>
          <CopyButton
            label="Copy both"
            text={`Wizard sign-in\nEmail: ${handed.email}\nPassword: ${handed.password}`}
          />
        </div>
      </section>
    );
  }

  const options = [...(scope.isAdmin ? (["admin"] as const) : []), ...PRESETS].map((p) => {
    const why = refusal(p);
    return { value: p, label: PRESET_LABEL[p], disabled: why !== null, title: why ?? PRESET_DESCRIPTION[p] };
  });
  const shownPreset: AccessPreset = custom ? "custom" : access.preset;

  return (
    <section aria-labelledby="invite-heading" className={panelClass()}>
      <PanelHead title="Invite a person">No email is sent: you hand over the password.</PanelHead>
      <form onSubmit={submit} className="mt-4 max-w-4xl space-y-4">
        <div className="grid gap-4 @2xl/main:grid-cols-2">
          <Field label="Name" htmlFor={INVITE_NAME_ID}>
            <Input
              id={INVITE_NAME_ID}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={255}
              autoComplete="off"
              dir="auto"
              disabled={isPending}
            />
          </Field>
          <Field label="Email" htmlFor="invite-email">
            <Input
              id="invite-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="off"
              disabled={isPending}
            />
          </Field>
          <Field label="Role" hint={PRESET_DESCRIPTION[shownPreset]}>
            <SegmentedControl
              options={options}
              value={shownPreset}
              onChange={choose}
              ariaLabel="Role"
              className="w-fit"
            />
          </Field>
          <Field label="Brands">
            {isAdmin ? (
              <p className="text-xs leading-9 text-ink-2">Admins can always see every brand.</p>
            ) : (
              <BrandPills brands={brands} draft={where} scope={scope} onChange={setWhere} />
            )}
          </Field>
        </div>

        {custom && (
          <PermissionTiles
            draft={{ ...access, preset: "custom" }}
            scope={scope}
            onChange={(next) => setAccess({ preset: "custom", checked: next.checked })}
          />
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-module-soft px-4 py-3">
          <KeyRound className="h-4 w-4 shrink-0 text-module-ink" aria-hidden />
          <div className="min-w-0 flex-1 basis-48">
            <label htmlFor="invite-password" className="block text-xs font-semibold text-ink-2">
              First password · shown once
            </label>
            {/* In clear on purpose: the inviter reads it to pass it on. */}
            <input
              id="invite-password"
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={`At least ${PASSWORD_MIN_LENGTH} characters`}
              autoComplete="new-password"
              spellCheck={false}
              disabled={isPending}
              className="w-full rounded-xs bg-transparent text-base font-bold tracking-wide text-ink outline-none placeholder:font-normal placeholder:tracking-normal placeholder:text-ink-2 focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <CopyButton label="Copy" text={password} disabled={!password} />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setPassword(generateStarterPassword())}
            disabled={isPending}
          >
            <Dices />
            Another
          </Button>
        </div>

        {error && <Callout role="alert">{error}</Callout>}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <p className="mr-auto min-w-0 basis-64 grow text-xs text-ink-2">
            After you leave this page the password can&rsquo;t be shown again, only replaced.
          </p>
          <Button type="button" variant="ghost" onClick={reset} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" disabled={isPending || !ready}>
            <UserPlus />
            {isPending ? (
              "Adding…"
            ) : (
              <span>
                Add <bdi>{firstName || "person"}</bdi>
              </span>
            )}
          </Button>
        </div>
      </form>
    </section>
  );
}

function PanelHead({ title, children }: { title: string; children: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <h2 id="invite-heading" className="text-base font-bold tracking-tight text-ink" dir="auto">
        {title}
      </h2>
      <p className="text-[13px] text-ink-2">{children}</p>
    </div>
  );
}

/** Every brand, or the ones pressed: picking one leaves "All brands". */
function BrandPills({
  brands,
  draft,
  scope,
  onChange,
}: {
  brands: BrandOption[];
  draft: BrandsDraft;
  scope: ManagerScope;
  onChange: (next: BrandsDraft) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {holdsEveryBrand(scope) && (
        <button
          type="button"
          aria-pressed={draft.allAccounts}
          title="Brands created later too"
          onClick={() => onChange({ allAccounts: !draft.allAccounts, ids: new Set() })}
          className={pillClass(draft.allAccounts)}
        >
          {draft.allAccounts && <Check className="h-3 w-3" strokeWidth={3} />}
          All brands
        </button>
      )}
      {brands.map((b) => {
        const on = !draft.allAccounts && draft.ids.has(b.id);
        const unheld = !holdsBrand(scope, b.id);
        return (
          <DisabledReason
            key={b.id}
            disabled={unheld}
            reason={`You are not in ${b.name}, so you can't add people to it.`}
          >
            <button
              type="button"
              aria-pressed={on}
              disabled={unheld}
              onClick={() => onChange({ allAccounts: false, ids: toggled(draft.ids, b.id) })}
              className={pillClass(on, unheld ? "opacity-60" : undefined)}
            >
              {on ? <Check className="h-3 w-3" strokeWidth={3} /> : <BrandMark brand={b} size="sm" />}
              <bdi>{b.name}</bdi>
            </button>
          </DisabledReason>
        );
      })}
    </div>
  );
}

function CopyButton({ label, text, disabled }: { label: string; text: string; disabled?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select and copy it by hand.");
    }
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={copy} disabled={disabled}>
      {copied ? <Check /> : <Copy />}
      <span aria-live="polite">{copied ? "Copied" : label}</span>
    </Button>
  );
}
