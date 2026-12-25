"use client";

import { usePathname } from "@/lib/brand-nav";
import { PageSlot } from "@/components/layout/page-slot";
import { crumbsFor } from "@/components/layout/nav-crumbs";

/**
 * The Studio shell's outer box (2026-12-25). `data-module` names the module
 * the page belongs to: globals.css reads it off the document and points
 * `--module` at that module's hue, dialogs and menus included. Exactly one
 * element carries it. A page of no module (Notifications, your account) wears
 * Home's quiet slate.
 *
 * `--tabbar` is the height the phone's bottom tab bar takes, so whatever fills
 * or sticks to the bottom of the screen can stay above it; 0 from `lg` up.
 */
export function ShellFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <div
      data-module={crumbsFor(pathname).module ?? "home"}
      className="flex min-h-dvh [--tabbar:calc(4rem+env(safe-area-inset-bottom))] lg:[--tabbar:0px]"
    >
      <PageSlot>{children}</PageSlot>
    </div>
  );
}
