"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { useRouter } from "@/lib/brand-nav";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useNavTransition } from "@/lib/nav-progress";
import {
  armBackGuard,
  atGuardBase,
  disarmBackGuard,
  forgetBackGuard,
  guardedDestination,
  leaveFreely,
  rearmBackGuard,
  setLeaveGate,
  staysOnPage,
} from "@/lib/unsaved-guard";

type Pending = { href: string } | { back: true };

/**
 * The house unsaved-changes guard for an editor with an explicit Save: while
 * `dirty`, leaving the page asks first. Layers, because App Router has no
 * route-change event to veto:
 *
 * - **In-app links** (sidebar, pager, "Back to …", any `<Link>`): a
 *   capture-phase click listener on `document` runs BEFORE React's root
 *   listener, so the Link never sees the click; the guard opens the dialog
 *   and navigates itself once the person chose. Which clicks count is
 *   `lib/unsaved-guard.ts` — a new-tab click, a download, a hash jump or a
 *   cross-origin link pass.
 * - **A real leave** (reload, closing the tab, typing a URL): `beforeunload`,
 *   which shows the browser's own prompt — a page cannot draw its own there.
 * - **`strict`** (the creative page, 2026-12-28) adds the two ways out the
 *   layers above cannot see: programmatic navigations (⌘K, the brand switch,
 *   a shortcut key) through the leave gate `lib/brand-nav.ts`'s router asks,
 *   and the browser's Back through one extra history entry (both in
 *   `lib/unsaved-guard.ts`). A strict page also lets its OWN query changes
 *   through (the dates, a sort): the draft survives them.
 *
 * The dialog: "Keep editing" / "Discard and leave" — or, when the editor
 * hands over `onSave`, "Keep editing" / "Discard" / "Save". A save that fails
 * closes the dialog and stays on the page: the editor shows why and keeps
 * the input.
 *
 * Mount it once inside the editor; it renders nothing until it has to.
 */
export function UnsavedChangesGuard({
  dirty,
  onDiscard,
  onSave,
  changes,
  strict = false,
  title,
  description,
}: {
  dirty: boolean;
  /** Reset the editor to its saved state — called before the guard navigates. */
  onDiscard: () => void;
  /** Save the draft; resolves true when it is saved. Adds "Save" to the dialog. */
  onSave?: () => Promise<boolean>;
  /** The fields that changed, named in the dialog. */
  changes?: string[];
  /** Also ask on Back and on programmatic navigations (see above). */
  strict?: boolean;
  title?: string;
  description: string;
}) {
  const router = useRouter();
  // The navigation shows the progress bar (W3-6).
  const [, startNav] = useNavTransition();
  const [pending, setPending] = useState<Pending | null>(null);
  const [saving, setSaving] = useState(false);
  const wasDirty = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest("a[href]") : null;
      const anchor = el instanceof HTMLAnchorElement ? el : null;
      const destination = guardedDestination(
        {
          href: anchor?.href ?? null,
          target: anchor?.target ?? "",
          download: anchor?.hasAttribute("download") ?? false,
          button: e.button,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
          defaultPrevented: e.defaultPrevented,
        },
        window.location.href,
        strict,
      );
      if (!destination) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPending({ href: destination });
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, strict]);

  // Strict: the leave gate and the Back entry, for as long as the draft is dirty.
  useEffect(() => {
    if (!strict || !dirty) return;
    setLeaveGate((href) => {
      if (staysOnPage(href, window.location.href)) return false;
      setPending({ href });
      return true;
    });
    armBackGuard();
    const onPop = () => {
      if (!atGuardBase()) return;
      rearmBackGuard();
      setPending({ back: true });
    };
    window.addEventListener("popstate", onPop);
    return () => {
      setLeaveGate(null);
      window.removeEventListener("popstate", onPop);
    };
  }, [strict, dirty]);

  // Clean again while still on the page (saved, or discarded): Back means Back.
  useEffect(() => {
    if (!strict) return;
    if (dirty) {
      wasDirty.current = true;
    } else if (wasDirty.current) {
      wasDirty.current = false;
      void disarmBackGuard();
    }
  }, [strict, dirty]);
  useEffect(() => () => forgetBackGuard(), []);

  /** Leave for where the person was going — the draft is already settled. */
  const go = async (to: Pending) => {
    setLeaveGate(null);
    if (strict) await disarmBackGuard(); // back on the page's own entry first
    if ("back" in to) window.history.back();
    else leaveFreely(() => startNav(() => router.push(to.href)));
  };

  const discard = () => {
    const to = pending;
    if (!to) return;
    setPending(null);
    onDiscard();
    void go(to);
  };

  const save = async () => {
    const to = pending;
    if (!to || !onSave) return;
    setSaving(true);
    const ok = await onSave();
    setSaving(false);
    setPending(null);
    if (ok) void go(to);
  };

  const close = () => {
    if (!saving) setPending(null);
  };

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title ?? (onSave ? "Save your changes?" : "Discard unsaved changes?")}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {changes && changes.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Changed">
            {changes.map((c) => (
              <li key={c}>
                <Chip>{c}</Chip>
              </li>
            ))}
          </ul>
        )}
        {onSave ? (
          <DialogFooter className="sm:justify-between">
            <Button variant="ghost" onClick={close} disabled={saving}>
              Keep editing
            </Button>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" className="text-neg" onClick={discard} disabled={saving}>
                Discard
              </Button>
              <Button onClick={save} disabled={saving}>
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                Save
              </Button>
            </div>
          </DialogFooter>
        ) : (
          <DialogFooter>
            <Button variant="ghost" onClick={close}>
              Keep editing
            </Button>
            <Button variant="destructive" onClick={discard}>
              Discard and leave
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
