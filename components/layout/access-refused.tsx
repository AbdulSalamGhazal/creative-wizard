import Link from "@/components/nav/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageShell } from "@/components/layout/page-shell";
import { auth, can } from "@/lib/auth";
import { PAGE_PERMS, firstOpenPage, passes, type Gate, type PageRoute } from "@/lib/page-gates";
import { permissionLabel, type Permission } from "@/lib/permissions";

/**
 * THE page-level refusal (R-011, 2026-11-07): a member without the grant who
 * reaches a gated page by bookmark, shared link or a demotion mid-session sees
 * what happened and whom to ask — INSIDE the app shell — instead of the error
 * boundary's "Something went wrong" and a Try again that can only fail again,
 * or a 404 that says the page doesn't exist. Pages render it; server ACTIONS
 * keep throwing (the action-failure toast is their channel).
 *
 * `perm` names the one grant to ask for; a page any of several grants opens
 * (Ads settings) passes none and the hint stays general.
 */
export async function AccessRefused({ page, perm }: { page: string; perm?: Permission }) {
  const user = await auth();
  const open = user ? firstOpenPage((p) => can(user, p)) : "/notifications";
  return (
    <PageShell>
      <EmptyState
        size="lg"
        icon={<Lock className="h-5 w-5" />}
        title={<>You don&rsquo;t have access to «{page}»</>}
        hint={
          perm
            ? `Ask an admin for the «${permissionLabel(perm)}» permission.`
            : "Ask an admin for access."
        }
        action={
          <Button asChild size="sm" variant="outline">
            <Link href={open}>Go to a page you can open</Link>
          </Button>
        }
      />
    </PageShell>
  );
}

/**
 * The check at the top of every module page (2026-12-25): null when the viewer
 * may open `route`, else the refusal to return — BEFORE any query, so a closed
 * page never reads what it won't show. A page beside the menu (the upload
 * pages) passes its own `gate`.
 */
export async function refusePage(
  route: PageRoute,
  page: string,
  gate: Gate = PAGE_PERMS[route],
): Promise<React.ReactElement | null> {
  const user = await auth();
  if (user && passes(gate, (p) => can(user, p))) return null;
  return <AccessRefused page={page} perm={PAGE_PERMS[route]} />;
}
