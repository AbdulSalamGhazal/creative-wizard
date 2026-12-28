"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "@/components/nav/link";
import { useTheme } from "next-themes";
import {
  Camera,
  CircleHelp,
  Copy,
  Keyboard,
  KeyRound,
  List,
  Loader2,
  LogOut,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";
import { useExplainMode } from "@/components/explain/explain-mode";
import { useShortcutMode } from "@/components/layout/shortcut-mode";
import { SwitchMark } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DropdownMenuSegmented } from "@/components/ui/dropdown-menu-segmented";
import { signOut, signOutEverywhere } from "@/app/actions/session";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { ChangePasswordDialog } from "@/components/auth/change-password-dialog";
import { UserAvatar } from "@/components/user/user-avatar";
import { usePhotoChange } from "@/components/user/user-photo-control";
import { captureScreenshot } from "@/lib/screenshot";
import { openShortcutSheet } from "@/lib/shortcut-sheet";
import { cn } from "@/lib/utils";

interface Props {
  user: {
    name: string;
    email: string;
    role: "admin" | "editor" | "viewer";
    /** Profile photo, or null → initials (`UserAvatar`). */
    avatarUrl: string | null;
  };
}

const ROLE_NAME = { admin: "Admin", editor: "Editor", viewer: "Viewer" } as const;

/** Persisted by next-themes; Auto (`system`) follows the device. */
const THEMES = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Auto" },
] as const;

const itemClass = "gap-2.5 font-medium";

/**
 * The account menu, as drawn in redesign/approach-c/22-states.html
 * (2026-12-27): who you are, then your photo, password and theme, the
 * occasional tools, and the two ways out. Which arrivals pop up is the bell's
 * own switch now, not a submenu here.
 */
export function UserMenu({ user }: Props) {
  const explain = useExplainMode();
  const shortcuts = useShortcutMode();
  const [isPending, startTransition] = useTransition();
  const [changeOpen, setChangeOpen] = useState(false);
  // Which sign-out was chosen — both items wait while either runs.
  const [leaving, setLeaving] = useState<"device" | "everywhere" | null>(null);
  const signingOut = isPending && leaving !== null;
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  // Your own photo: no id travels (the session user is the subject).
  const photo = usePhotoChange({ name: user.name });

  // No theme is marked until mounted: the stored one is only known on the
  // client, and marking a guess is a hydration mismatch.
  useEffect(() => {
    setMounted(true);
  }, []);

  // "Sign out" ends THIS device; "Sign out everywhere" ends every session
  // the person has (F2, user decision 2026-10-24).
  // Both redirect to /signin; `safeAction` lets that redirect through and
  // turns a failed CALL (no network, a stale tab) into a toast — it used to
  // show nothing at all, with both items left waiting (W2-2).
  const handleSignOut = (scope: "device" | "everywhere") => {
    setLeaving(scope);
    startTransition(async () => {
      const res = await safeAction(async () => {
        await (scope === "device" ? signOut() : signOutEverywhere());
        return { ok: true as const };
      });
      if (!res.ok) {
        setLeaving(null);
        toastActionFailure(res, "Couldn't sign out");
      }
    });
  };

  return (
    <>
      {photo.input}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="relative shrink-0 rounded-full transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
            aria-label="Account menu"
          >
            <UserAvatar name={user.name} src={user.avatarUrl} size="lg" className="h-9 w-9" />
            {photo.busy && (
              <span className="absolute inset-0 flex items-center justify-center rounded-full bg-background/60">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-ink" />
              </span>
            )}
          </button>
        </DropdownMenuTrigger>
        {/* Excluded from screenshots: the menu is open while the capture runs. */}
        <DropdownMenuContent
          align="end"
          className="max-h-[80vh] w-[min(290px,calc(100vw-1.5rem))] overflow-y-auto p-2"
          data-screenshot-exclude
        >
          <DropdownMenuLabel className="flex items-center gap-2.5 p-2.5">
            <UserAvatar
              name={user.name}
              src={user.avatarUrl}
              size="lg"
              className="h-10 w-10 text-sm"
            />
            <div className="min-w-0 flex-1">
              <bdi className="block truncate text-left text-sm font-semibold text-ink" title={user.name}>
                {user.name}
              </bdi>
              {/* A long email gives way; the role never does. */}
              <div className="flex text-xs font-normal text-ink-2">
                <span className="truncate" title={user.email}>
                  {user.email}
                </span>
                <span className="shrink-0 whitespace-pre"> · {ROLE_NAME[user.role]}</span>
              </div>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuItem className={itemClass} onSelect={photo.pick} disabled={photo.busy}>
            <Camera />
            Change photo
          </DropdownMenuItem>
          {user.avatarUrl && (
            <DropdownMenuItem
              className={itemClass}
              onSelect={() => void photo.remove()}
              disabled={photo.busy}
            >
              <Trash2 />
              Remove photo
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={itemClass}
            onSelect={(e) => {
              e.preventDefault();
              setChangeOpen(true);
            }}
          >
            <KeyRound />
            Change password
          </DropdownMenuItem>
          <div className="flex min-h-9 items-center gap-2.5 px-2.5 text-sm font-medium">
            <Sun aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span aria-hidden className="flex-1">
              Theme
            </span>
            <DropdownMenuSegmented
              ariaLabel="Theme"
              options={THEMES}
              value={mounted ? THEMES.find((t) => t.value === theme)?.value : undefined}
              onChange={setTheme}
            />
          </div>
          {/* Explanation mode (2026-12-28): on, the important numbers open a
              panel saying how they were worked out. Flipping keeps the menu
              open, like the theme, so the result is seen. */}
          <DropdownMenuItem
            role="menuitemcheckbox"
            aria-checked={explain.on}
            className={itemClass}
            onSelect={(e) => {
              e.preventDefault();
              explain.setOn(!explain.on);
            }}
          >
            <CircleHelp />
            <span className="flex-1">Explanation mode</span>
            {shortcuts.on && (
              <DropdownMenuShortcut className="ml-0 hidden tracking-normal md:inline">E</DropdownMenuShortcut>
            )}
            <SwitchMark checked={explain.on} />
          </DropdownMenuItem>
          {/* Shortcut mode (2026-12-28): off, no letter key does anything and
              none is shown. Turning it on brings its list up right under it.
              Neither is on a phone: it has no keyboard to use them with. */}
          <DropdownMenuItem
            role="menuitemcheckbox"
            aria-checked={shortcuts.on}
            className={cn(itemClass, "hidden md:flex")}
            onSelect={(e) => {
              e.preventDefault();
              shortcuts.setOn(!shortcuts.on);
            }}
          >
            <Keyboard />
            <span className="flex-1">Shortcut mode</span>
            <SwitchMark checked={shortcuts.on} />
          </DropdownMenuItem>
          {shortcuts.on && (
            <DropdownMenuItem
              className={cn(itemClass, "hidden md:flex")}
              onSelect={() => {
                // After the menu closes, so its focus return doesn't race the dialog.
                window.setTimeout(openShortcutSheet, 0);
              }}
            >
              <List />
              Keyboard shortcuts
              <DropdownMenuShortcut className="tracking-normal">?</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            className={itemClass}
            onSelect={() => {
              // Let the menu close first so it isn't in the frame — the
              // exclude attribute covers it, but a closed menu is cleaner.
              window.setTimeout(() => void captureScreenshot(), 0);
            }}
          >
            <Copy />
            Copy screenshot
          </DropdownMenuItem>
          <DropdownMenuItem asChild className={itemClass}>
            <Link href="/account/api">
              <Sparkles />
              Connect your AI
              <DropdownMenuShortcut className="tracking-normal">MCP</DropdownMenuShortcut>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={itemClass}
            onSelect={() => handleSignOut("device")}
            disabled={signingOut}
          >
            <LogOut />
            {signingOut && leaving === "device" ? "Signing out…" : "Sign out"}
          </DropdownMenuItem>
          <DropdownMenuItem
            className={itemClass}
            variant="destructive"
            onSelect={() => handleSignOut("everywhere")}
            disabled={signingOut}
          >
            <LogOut />
            {signingOut && leaving === "everywhere"
              ? "Signing out everywhere…"
              : "Sign out everywhere"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={changeOpen} onOpenChange={setChangeOpen} />
    </>
  );
}
