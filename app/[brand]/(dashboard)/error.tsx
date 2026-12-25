"use client";

import { useEffect, useTransition } from "react";
import Link from "@/components/nav/link";
import { useRouter } from "@/lib/brand-nav";
import { Loader2, RotateCw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { looksLikeDbError } from "@/lib/error-copy";

/**
 * Dashboard route error boundary. Catches unexpected render/data errors in any
 * dashboard page and shows a recoverable fallback instead of a raw stack.
 *
 * "Try again" REFETCHES before it re-renders. Every page here is a server
 * component, so the error arrived inside the RSC payload — `reset()` alone
 * re-renders that same cached payload and lands straight back on this screen
 * (the database blip below is exactly the case it can't recover). Refresh in
 * the same transition as the reset, so the retry renders fresh server data.
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const router = useRouter();
  const [retrying, startRetry] = useTransition();
  const retry = () =>
    startRetry(() => {
      router.refresh();
      reset();
    });

  useEffect(() => {
    // Surfaces in the browser console and (for server-thrown errors) in Vercel's
    // function logs — production failures are visible without a third-party tool.
    console.error("Dashboard error:", error);
  }, [error]);

  // A reachability/connection failure (e.g. the database being briefly down)
  // gets calmer, recoverable copy than a genuine bug.
  // One heuristic with the global boundary (lib/error-copy, R-039).
  const looksLikeDb = looksLikeDbError(error?.message);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className={cn(panelClass(), "w-full max-w-lg py-10 text-center sm:py-12")}>
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-module-soft-2 text-module-ink">
          <TriangleAlert className="h-6 w-6" aria-hidden />
        </div>
        <h1 className="font-display text-2xl leading-tight">
          {looksLikeDb ? "Temporarily unavailable" : "Something went wrong"}
        </h1>
        <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-2">
          {looksLikeDb
            ? "We couldn’t reach the data. The database didn’t respond just now — this is usually a brief blip. Give it a moment, then try again."
            : "We hit an unexpected error loading this page. You can try again, or head back to the overview."}
        </p>
        {error?.digest && (
          <p className="mt-2 font-mono text-xs text-ink-2">ref: {error.digest}</p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button onClick={retry} disabled={retrying}>
            {retrying ? <Loader2 className="animate-spin" /> : <RotateCw />}
            Try again
          </Button>
          <Button variant="outline" asChild>
            <Link href="/">Go to Home</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
