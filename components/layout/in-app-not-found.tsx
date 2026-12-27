"use client";

import { House } from "lucide-react";
import Link from "@/components/nav/link";
import { usePathname } from "@/lib/brand-nav";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * Where a 404 under an entity's list should send you (R-047): the list it
 * came from. Everything else goes to Home.
 */
const SEGMENTS: Array<{ prefix: string; href: string; label: string }> = [
  { prefix: "/library/", href: "/library", label: "Back to Library" },
  { prefix: "/campaigns/", href: "/campaigns", label: "Back to Campaigns" },
  { prefix: "/ad-sets/", href: "/ad-sets", label: "Back to Ad sets" },
];

/**
 * The 404 INSIDE the app shell (R-047, 2026-11-07): a renamed or deleted
 * creative, an old campaign URL, a mistyped name. The user keeps the sidebar,
 * the brand switcher and search instead of a bare full-screen page. A client
 * component only because `not-found.tsx` gets no params — the path picks the
 * way back. The words are the approved mockup's, the same as the bare 404's.
 */
export function InAppNotFound() {
  const pathname = usePathname();
  const seg = SEGMENTS.find((s) => pathname.startsWith(s.prefix));
  return (
    <EmptyState
      size="lg"
      title={
        <>
          <span className="mb-4 block font-display text-6xl leading-none text-module-ink">404</span>
          This page does not exist
        </>
      }
      hint="The link may be old, or the item was deleted."
      action={
        <Button asChild variant="outline">
          <Link href={seg?.href ?? "/"}>
            {!seg && <House />}
            {seg?.label ?? "Go to Home"}
          </Link>
        </Button>
      }
    />
  );
}
