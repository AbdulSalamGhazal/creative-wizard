"use client";

import { useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import { AuthBrandHeader } from "@/components/auth/auth-brand-header";
import { Button } from "@/components/ui/button";
import { decideOauthConsent } from "@/app/actions/oauth";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { Callout } from "@/components/ui/callout";

/**
 * Allow / Deny. Deliberately plain: it names the app, the account it would act
 * as, what it may do, and where the answer goes — and nothing else competes for
 * attention. There is no "remember this" shortcut; a connection is a thing the
 * user can see and revoke afterwards on /account/api.
 *
 * Both buttons go through ONE server action, which re-validates the request and
 * returns the URL to visit. The hop is a full navigation (`location.assign`)
 * rather than a router push: the destination is another origin, and it carries
 * the authorization code.
 */
export function ConsentForm({
  query,
  clientName,
  userEmail,
  userName,
  redirectUri,
}: {
  query: string;
  clientName: string;
  userEmail: string;
  userName: string;
  redirectUri: string;
}) {
  const [busy, setBusy] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Just the host — the full callback URL is noise to a reader, and the host is
  // the part that tells them whether this is who they think it is.
  const host = (() => {
    try {
      return new URL(redirectUri).host;
    } catch {
      return redirectUri;
    }
  })();

  async function decide(decision: "allow" | "deny") {
    setBusy(decision);
    setError(null);
    const res = await safeAction(() => decideOauthConsent({ query, decision }));
    if (!res.ok || !("redirectTo" in res) || !res.redirectTo) {
      // A failed call used to leave both buttons spinning for good (B-18).
      toastActionFailure(res, "Something went wrong. Start the connection again.", {
        inline: setError,
      });
      setBusy(null);
      return;
    }
    window.location.assign(res.redirectTo);
  }

  return (
    <div className="w-full max-w-[380px] space-y-4 rounded-xl bg-surface p-6 shadow-2 sm:p-[30px]">
      <AuthBrandHeader />
      <div>
        <h1 className="break-words font-display text-xl leading-tight">
          Connect <span className="text-module-ink">{clientName}</span> to Wizard?
        </h1>
        <p className="mt-1 break-words text-sm text-ink-2">
          It will read Wizard analytics as{" "}
          <span className="font-semibold text-ink">{userName}</span> ({userEmail}) — the same brands
          and data you can see, and nothing more.
        </p>
      </div>

      <ul className="space-y-2 rounded-md bg-surface-2 p-3 text-[13px] text-ink-2">
        <Assurance>Read-only: it cannot change, upload or delete anything.</Assurance>
        <Assurance>Limited to your brands and your permissions.</Assurance>
        <Assurance>
          You can disconnect it any time on{" "}
          <span className="font-semibold text-ink">Account → Connect your AI</span>.
        </Assurance>
      </ul>

      {error && (
        <Callout role="alert" className="text-sm font-semibold text-neg">
          {error}
        </Callout>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="outline"
          size="lg"
          disabled={busy !== null}
          onClick={() => void decide("deny")}
        >
          {busy === "deny" ? "Cancelling…" : "Deny"}
        </Button>
        <Button
          type="button"
          size="lg"
          disabled={busy !== null}
          onClick={() => void decide("allow")}
        >
          {busy === "allow" ? "Connecting…" : "Allow"}
        </Button>
      </div>

      <p className="break-words text-center text-xs text-ink-2">
        You’ll be returned to <span className="font-code">{host}</span>.
      </p>
    </div>
  );
}

function Assurance({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-pos" aria-hidden />
      <span>{children}</span>
    </li>
  );
}
