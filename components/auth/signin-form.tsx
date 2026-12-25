"use client";

import { useRouter } from "@/lib/brand-nav";
import { useState, useTransition } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AuthBrandHeader } from "@/components/auth/auth-brand-header";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { signIn } from "@/app/actions/session";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { safeInternalPath } from "@/lib/url";
import { withBrand } from "@/lib/brand-path";

export function SignInForm({ nextPath }: { nextPath: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const form = new FormData();
    form.set("email", email.trim());
    form.set("password", password);
    startTransition(async () => {
      const res = await safeAction(() => signIn(form));
      if (!res.ok) {
        toastActionFailure(res, "Sign-in failed.", { inline: setError });
        return;
      }
      // Re-constrain even though the page already sanitized it — the client
      // must not trust a prop that ultimately came from the URL. ONE render:
      // the session cookie the action set already emptied the router cache,
      // so this navigation renders the target fresh (no refresh after it) —
      // once the router is done with the action (lib/router-queue.ts).
      await actionSettled();
      router.replace(withBrand(res.brandSlug, safeInternalPath(nextPath)));
    });
  };

  // Both fields point at the one failure line: the server never says which was wrong.
  const failed = error ? { "aria-invalid": true, "aria-describedby": "signin-error" } : {};

  return (
    <form
      onSubmit={submit}
      className="w-full max-w-[380px] space-y-4 rounded-xl bg-surface p-6 shadow-2 sm:p-[30px]"
    >
      <AuthBrandHeader />
      <div>
        <h1 className="font-display text-2xl leading-tight">Welcome back</h1>
        <p className="mt-0.5 text-sm text-ink-2">Sign in to open your brands.</p>
      </div>

      {error && (
        <Callout id="signin-error" role="alert" className="text-sm font-semibold text-neg">
          {error}
        </Callout>
      )}

      <Field label="Email" htmlFor="email">
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@urjwan.com"
          autoComplete="email"
          autoFocus
          required
          {...failed}
        />
      </Field>
      <Field label="Password" htmlFor="password">
        <div className="relative">
          <Input
            id="password"
            type={shown ? "text" : "password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
            className="pr-11"
            {...failed}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="absolute right-1 top-1 text-ink-3"
            aria-label="Show password"
            aria-pressed={shown}
            onClick={() => setShown((v) => !v)}
          >
            {shown ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </Field>
      <Button
        type="submit"
        size="lg"
        className="w-full"
        disabled={isPending || !email.trim() || !password}
      >
        {isPending ? "Signing in…" : "Sign in"}
      </Button>
      <p className="text-center text-xs text-ink-2">
        Accounts are created by an admin. Forgot the password? Ask an admin to reset it.
      </p>
    </form>
  );
}
