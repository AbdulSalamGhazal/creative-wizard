import { Suspense } from "react";
import type { SessionUser } from "@/lib/auth";
import type { ToastScope } from "@/lib/notifications";
import { UserMenu } from "@/components/auth/user-menu";
import { CommandPalette } from "@/components/layout/command-palette";
import { KeyboardShortcuts } from "@/components/layout/keyboard-shortcuts";
import { NotificationBell } from "@/components/layout/notification-bell";
import { PanelToggles } from "@/components/comments/comment-panel";
import { AccountSwitcher } from "@/components/layout/account-switcher";
import { HeaderTitle } from "@/components/layout/header-title";
import { ModulePages } from "@/components/layout/tab-bar";
import { LogoMark } from "@/components/layout/logo-mark";
import type { BrandStyle } from "@/lib/brand-style";

interface Props {
  user: SessionUser;
  accounts: BrandStyle[];
  activeAccountId: string;
  /** The user's effective permission keys — drives which nav items appear. */
  granted: string[];
  /** Which arrivals may toast (migration 0050) — the bell obeys it and holds
   *  its switch. */
  toastScope: ToastScope;
}

/**
 * The Studio header (2026-12-25): where you are on the left; search, comments
 * (below `lg`, on an entity's page), the bell and your account on the right.
 * The logo and the brand switcher live in the menu, and move up here below
 * `lg`, where the menu is the bottom tab bar.
 *
 * Its height is `--header` (globals.css): filter bars and the comment dock stick under it.
 * The module's page row on a phone sits BELOW it and scrolls away with the
 * page, for the same reason.
 */
export function TopBar({ user, accounts, activeAccountId, granted, toastScope }: Props) {
  return (
    <>
      <header className="sticky top-0 z-20">
        {/* The blur is its own layer: on the header itself it would become the
            containing block of everything `fixed` inside (the shortcut strip). */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-background/60 backdrop-blur-xl backdrop-saturate-150"
        />
        <div className="mx-auto flex h-[var(--header)] max-w-[89rem] items-center gap-2 px-[var(--gutter)] sm:gap-3">
          <LogoMark className="h-8 w-8 lg:hidden" />
          <div aria-hidden className="h-6 w-px shrink-0 bg-line-2 lg:hidden" />
          <div className="min-w-0 flex-1">
            <HeaderTitle granted={granted} />
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <div className="lg:hidden">
              <AccountSwitcher accounts={accounts} activeId={activeAccountId} look="mark" />
            </div>
            <CommandPalette accountId={activeAccountId} granted={granted} />
            {/* The letter shortcuts + the "?" list, in shortcut mode only —
                renders nothing until a key asks for it. */}
            <KeyboardShortcuts granted={granted} manyBrands={accounts.length > 1} />
            {/* Comments + Activity on an entity's page — HERE only below lg; on
                a desktop they live in the rail at the page's right edge
                (2026-11-07). Elsewhere they don't render at all. */}
            <PanelToggles orientation="horizontal" className="lg:hidden" />
            {/* The bell is the ONLY entry to notifications — there is no menu
                item for them, on purpose. */}
            <NotificationBell userId={user.id} accountId={activeAccountId} toastScope={toastScope} />
            <UserMenu
              user={{
                name: user.name,
                email: user.email,
                role: user.role,
                avatarUrl: user.avatarUrl,
              }}
            />
          </div>
        </div>
      </header>
      {/* Suspense: its links read useSearchParams (Budget month links). */}
      <Suspense fallback={null}>
        <ModulePages granted={granted} />
      </Suspense>
    </>
  );
}
