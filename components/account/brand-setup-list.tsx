import { ArrowRight } from "lucide-react";
import Link from "@/components/nav/link";
import { Panel } from "@/components/ui/panel";
import { can, requireAuth } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import { brandMissingSteps } from "@/db/queries/brands";
import { BRAND_SETUP } from "@/lib/brand-setup";
import { passes } from "@/lib/page-gates";

/**
 * What a new brand still needs (2026-12-25, list 1.10): one line per missing
 * thing, each opening the page that settles it, only what this person can do.
 * Nothing missing, nothing shown.
 */
export async function BrandSetupList() {
  const [user, acct] = await Promise.all([requireAuth(), getActiveAccountId()]);
  const steps = (await brandMissingSteps(acct)).filter((s) =>
    passes(BRAND_SETUP[s].gate, (p) => can(user, p)),
  );
  if (steps.length === 0) return null;
  return (
    <Panel padding="none" className="overflow-hidden">
      <h2 className="px-4 pb-2 pt-4 text-base font-bold tracking-tight text-ink sm:px-5">
        Still to set up
      </h2>
      <ul className="divide-y divide-line border-t border-line">
        {steps.map((s) => (
          <li key={s}>
            <Link
              href={BRAND_SETUP[s].href}
              className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm sm:px-5 text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {BRAND_SETUP[s].label}
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
