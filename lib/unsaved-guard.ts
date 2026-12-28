/**
 * The pure half of the unsaved-changes guard (components/ui/unsaved-changes-
 * guard.tsx): given a click and the page it happened on, the in-app
 * destination that click would LEAVE for — or null when the click should
 * pass untouched. App Router has no route-change event to veto, so the guard
 * intercepts anchor clicks itself; this decides which ones count.
 *
 * Passes (null): no anchor; a click the browser would not navigate on (not
 * the main button, a modifier key — those open a new tab and keep the page);
 * an anchor that opens elsewhere (`target`, `download`); a cross-origin href
 * (`beforeunload` covers a real leave); the same page (hash-only, or a link
 * back to where we are). Everything else returns `pathname + search + hash`,
 * ready for `router.push` once the person confirms.
 */
export interface GuardedClick {
  /** The anchor's RESOLVED href (`anchor.href`), or null when no anchor was clicked. */
  href: string | null;
  /** `anchor.target` ("" when unset). */
  target: string;
  /** Whether the anchor carries a `download` attribute. */
  download: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  /** A handler before us already cancelled the click. */
  defaultPrevented: boolean;
}

export function guardedDestination(
  click: GuardedClick,
  currentHref: string,
  /** The page keeps its draft across its own query changes (dates, a sort): let those through. */
  samePathPasses = false,
): string | null {
  if (!click.href || click.defaultPrevented) return null;
  if (click.button !== 0) return null;
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null;
  if (click.target && click.target !== "_self") return null;
  if (click.download) return null;

  let next: URL;
  let current: URL;
  try {
    current = new URL(currentHref);
    next = new URL(click.href, current);
  } catch {
    return null;
  }
  if (next.origin !== current.origin) return null;
  if (next.pathname === current.pathname && next.search === current.search) return null;
  if (samePathPasses && next.pathname === current.pathname) return null;
  return `${next.pathname}${next.search}${next.hash}`;
}

/** Whether `href` stays on the page `currentHref` shows (its query and hash may differ). */
export function staysOnPage(href: string, currentHref: string): boolean {
  try {
    const current = new URL(currentHref);
    const next = new URL(href, current);
    return next.origin === current.origin && next.pathname === current.pathname;
  } catch {
    return false;
  }
}

/* ── The leave gate: navigations no link click announces ─────────────────────
 * ⌘K, the brand switch, a shortcut key and the menu's own handlers call
 * `router.push` directly. `lib/brand-nav.ts`'s router asks this gate first; a
 * STRICT guard (the creative page) registers one while its draft is dirty and
 * answers "I'll take it" — it opens its dialog and navigates itself once the
 * person chose. No gate, or a leave already decided: the navigation runs.
 */
export type LeaveGate = (href: string) => boolean;

let gate: LeaveGate | null = null;
let free = false;

export function setLeaveGate(next: LeaveGate | null): void {
  gate = next;
}

/** True when a guard took the navigation over (the caller must not navigate). */
export function leaveBlocked(href: string): boolean {
  if (free || !gate) return false;
  return gate(href);
}

/**
 * Run a navigation the gate must not question: the guard's own, once the
 * person chose; a rename following its new URL; leaving a deleted creative.
 */
export function leaveFreely(go: () => void): void {
  free = true;
  try {
    go();
  } finally {
    free = false;
  }
}

/* ── The browser's Back ───────────────────────────────────────────────────────
 * There is no event to cancel a Back, so a strict guard makes Back land
 * somewhere harmless: while the draft is dirty the page sits one history
 * entry ABOVE itself (same URL — Next's patched pushState treats it as a
 * shallow write and renders nothing). Back then arrives at the marked entry
 * underneath, still this page; the guard steps forward again and asks.
 */
const BASE = "__cwUnsavedBase";
const TOP = "__cwUnsavedTop";

/** This arming's id — an older arming's marks, still in history, never match. */
let token = 0;
let armed = false;
let dropping: Promise<void> | null = null;

const here = (): Record<string, unknown> | null =>
  window.history.state as Record<string, unknown> | null;

const stateWith = (marks: Record<string, unknown>): Record<string, unknown> => ({
  ...here(),
  [BASE]: false,
  [TOP]: false,
  ...marks,
});

/** Step one entry above the page (idempotent while armed). */
export function armBackGuard(): void {
  if (armed) return;
  armed = true;
  token += 1;
  window.history.replaceState(stateWith({ [BASE]: token }), "", window.location.href);
  window.history.pushState(stateWith({ [TOP]: token }), "", window.location.href);
}

/** Whether the entry we are on is the marked one — i.e. Back was just pressed. */
export function atGuardBase(): boolean {
  return armed && here()?.[BASE] === token;
}

/** Back was pressed: step above the page again, so the next Back asks again. */
export function rearmBackGuard(): void {
  window.history.pushState(stateWith({ [TOP]: token }), "", window.location.href);
}

/**
 * The draft is clean again: drop the extra entry, so Back means Back. Waits a
 * task first — a server action that just resolved is still in the router's
 * queue (lib/router-queue.ts), and the popstate is a navigation to it.
 * Callers that navigate next (a rename) await this.
 *
 * ONLY when the page still sits on that extra entry. A date or Excluded change
 * made with unsaved edits pushed its own entry above it; stepping back from
 * there would undo that change on Save, so the entries are left alone (the old
 * marks carry an old id and match nothing).
 */
export function disarmBackGuard(): Promise<void> {
  if (!armed) return dropping ?? Promise.resolve();
  armed = false;
  const mine = token;
  dropping = new Promise<void>((resolve) => {
    setTimeout(() => {
      if (here()?.[TOP] !== mine) {
        dropping = null;
        resolve();
        return;
      }
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.removeEventListener("popstate", finish);
        if (here()?.[BASE] === mine) {
          window.history.replaceState(stateWith({}), "", window.location.href);
        }
        dropping = null;
        resolve();
      };
      window.addEventListener("popstate", finish);
      setTimeout(finish, 500); // a Back that never reports must not hang a save
      window.history.back();
    }, 0);
  });
  return dropping;
}

/** The page is going away some other way (the guard navigated, or unmounted). */
export function forgetBackGuard(): void {
  armed = false;
}
