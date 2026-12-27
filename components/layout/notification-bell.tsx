"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, brandFetch } from "@/lib/brand-nav";
import Link from "@/components/nav/link";
import { toast } from "sonner";
import { ArrowRight, Bell } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { dateTimeLabel, relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BADGE_CAP,
  BELL_FILTERS,
  CATEGORY_LABEL,
  DEFAULT_TOAST_SCOPE,
  POLL_MS,
  announceNotificationsChanged,
  announceToastScope,
  badgeCount,
  bellFilterMatches,
  bellSeenPlan,
  burstSummary,
  mergeOpenFeed,
  navigationLoadDelay,
  onNotificationsChanged,
  onToastScopeChanged,
  popupsOn,
  safeHref,
  scopeForPopups,
  stripUnreadPrefix,
  titleLead,
  titleWithUnread,
  toastPlan,
  toastedStorageKey,
  type BellFilter,
  type ToastScope,
} from "@/lib/notifications";
import {
  markAllRead,
  markNotificationRead,
  markNotificationsRead,
} from "@/app/actions/notifications";
import { setToastScope as saveToastScope } from "@/app/actions/user-prefs";
import { safeAction } from "@/lib/action-failure";
import { useNavTransition } from "@/lib/nav-progress";
import { afterNavigation } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { useNow } from "@/components/layout/server-render";
import { NotificationAvatar } from "@/components/notifications/notification-avatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Switch } from "@/components/ui/switch";
import { pillClass } from "@/components/filters/filter-pill";
import { shellButtonClass } from "@/components/layout/shell-styles";

interface FeedItem {
  id: string;
  /** The stored event type — `toastPlan` needs it to spot a DIRECT event. */
  type: string;
  category: string;
  /** An English template; user-supplied names inside are Unicode-ISOLATED. */
  title: string;
  /** The comment it's about (a preview), when there is one. */
  body: string | null;
  href: string | null;
  actor: string | null;
  actorAvatarUrl: string | null;
  createdAt: string;
  read: boolean;
}

/** The popover's text links (the mockup's `.go`). */
const linkClass =
  "flex items-center gap-1 whitespace-nowrap rounded-xs text-[13px] font-semibold text-module-ink hover:underline";

/**
 * The toasted-pointer store: the newest id this BROWSER has already toasted
 * for this PERSON in this brand (per user since 2026-10-20 — two people
 * sharing a browser used to inherit each other's pointer). Per the house
 * storage discipline every access is guarded — a private window, blocked site
 * data or a thumbnail capture can throw or return nothing, and the bell must
 * work regardless (it just falls back to "first load", which toasts nothing).
 */
function readToasted(userId: string, accountId: string): string | null {
  try {
    return window.localStorage.getItem(toastedStorageKey(userId, accountId));
  } catch {
    return null;
  }
}

function writeToasted(userId: string, accountId: string, id: string): void {
  try {
    window.localStorage.setItem(toastedStorageKey(userId, accountId), id);
  } catch {
    /* storage unavailable — the session simply re-toasts nothing */
  }
}

/**
 * The bell — unread count plus the feed, for the signed-in user in the active
 * brand.
 *
 * OPENING IT = SEEN (user decision, 2026-10-20). The popover LISTS every
 * unread item (up to `BELL_UNREAD_CAP`, the newest read ones filling the
 * rest), so opening it marks read exactly what it showed: the badge drops at
 * once, ONE bounded action marks the listed ids, and the items that were
 * unread keep their "new" look for as long as this popover stays open (a
 * client snapshot) — you still see what was new. Unread beyond the cap stays
 * unread ("+N more unread" under the list) until "Mark all read".
 *
 * AS DRAWN (redesign/approach-c/22-states.html, 2026-12-27): the "N new" chip
 * and "Mark all read" in the header, filter pills over the listed items, rows
 * as soft cards, and the pop-up switch in the footer.
 *
 * FRESHNESS, deliberately cheap: refetch on every route change, on window
 * focus, on an interval while the tab is focused, and when another surface
 * announces a change (`NOTIFICATIONS_CHANGED_EVENT`). A hidden tab polls
 * nothing. `POLL_MS` is the single polling knob (see lib/notifications.ts).
 */
export function NotificationBell({
  userId,
  accountId,
  toastScope: savedScope = DEFAULT_TOAST_SCOPE,
}: {
  /** The signed-in person — the toasted pointer is per user. */
  userId: string;
  /** The active brand — the toasted pointer is per brand, like the feed. */
  accountId: string;
  /** This user's setting (migration 0050); `off` silences toasts only. */
  toastScope?: ToastScope;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // The saved setting, then whatever is announced (W2-1): the footer's switch
  // never re-renders the layout to hand this one word down.
  const [toastScope, setToastScope] = useState<ToastScope>(savedScope);
  useEffect(() => setToastScope(savedScope), [savedScope]);
  useEffect(() => onToastScopeChanged(setToastScope), []);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  /** The last load failed and nothing has loaded since (R-095). */
  const [failed, setFailed] = useState(false);
  /** Unread ids LISTED when this popover opened — they look new until it closes. */
  const [seenNow, setSeenNow] = useState<ReadonlySet<string>>(() => new Set());
  const [filter, setFilter] = useState<BellFilter>("all");
  /** The last answer, for the list to return to when the popover closes. */
  const latest = useRef<FeedItem[]>([]);
  const openNow = useRef(false);
  const [, startTransition] = useTransition();
  // Every navigation the bell starts goes through the nav transition, so the
  // progress bar shows (W3-6) — opening a notification is a page load.
  const [, startNav] = useNavTransition();
  /** Set while the bell plays its one-shot shake (unread went UP). */
  const [shake, setShake] = useState(false);
  const prevCount = useRef<number | null>(null);
  const now = useNow();

  const openHref = useCallback(
    (href: string | null) => {
      const safe = safeHref(href);
      if (safe) startNav(() => router.push(safe));
    },
    [router, startNav],
  );

  /**
   * ARRIVAL TOASTS. The poll the bell already runs is the only signal: an item
   * ahead of this browser's pointer is new, a burst collapses into one line,
   * and the FIRST load never toasts (a null pointer just adopts the newest id).
   * Everything about "what counts as new" is pure and lives in
   * lib/notifications.
   */
  const announce = useCallback(
    (fresh: FeedItem[]) => {
      if (fresh.length === 0) return;
      const newest = fresh[0]!; // newest-first, as the feed returns them
      const last = readToasted(userId, accountId);
      const plan = toastPlan(fresh, last, toastScope);
      // The pointer advances even when nothing toasted (first load, or an
      // arrival the scope filtered out) — those items are not new any more.
      writeToasted(userId, accountId, newest.id);

      if (plan.kind === "summary") {
        toast(burstSummary(plan.count), {
          description: "Open notifications to read them.",
          action: { label: "View", onClick: () => openHref("/notifications") },
        });
        return;
      }
      if (plan.kind !== "items") return;
      for (const item of plan.items) {
        const full = fresh.find((f) => f.id === item.id);
        if (!full) continue;
        toast(full.title, {
          description: full.actor ?? undefined,
          action: safeHref(full.href)
            ? {
                label: "Open",
                onClick: () => {
                  // The same flow clicking it in the popover runs: go where
                  // it points, then mark it read BEHIND the navigation — an
                  // action still pending when a navigation starts costs the
                  // destination a second render (lib/router-queue.ts).
                  openHref(full.href);
                  afterNavigation(() =>
                    startTransition(async () => {
                      const res = await safeAction(() =>
                        markNotificationRead({ id: full.id }),
                      );
                      if (!res.ok) toastActionFailure(res, "Couldn't mark that read");
                      else announceNotificationsChanged("bell");
                      void load();
                    }),
                  );
                },
              }
            : undefined,
        });
      }
    },
    // `load` is defined below and stable; the lint rule can't see the cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, accountId, toastScope, router, openHref],
  );

  // The bell's feed. It once carried the page's comment count for the
  // comment icon's badge (W2-7); the badge was dropped on 2026-11-07 (user
  // decision: no "how many comments" indicator), so it asks for the feed only.
  const load = useCallback(async () => {
    try {
      const res = await brandFetch("/api/notifications", { cache: "no-store" });
      // A 401 mid-session: the next navigation redirects. Any non-OK answer
      // marks the list failed, so the popover never says "Loading…" forever.
      if (!res.ok) {
        setFailed(true);
        return;
      }
      const data = (await res.json()) as { count: number; items: FeedItem[] };
      const next = data.items ?? [];
      setCount(data.count ?? 0);
      latest.current = next;
      setItems((shown) => (openNow.current ? mergeOpenFeed(shown, next) : next));
      setLoaded(true);
      setFailed(false);
      announce(next);
    } catch {
      // Offline or navigating away — the next tick tries again; meanwhile
      // the popover offers a Retry instead of an endless "Loading…" (R-095).
      setFailed(true);
    }
  }, [announce]);

  // Route changes are the cheapest signal that something may have happened.
  useEffect(() => {
    const t = window.setTimeout(() => void load(), navigationLoadDelay(true));
    return () => window.clearTimeout(t);
  }, [load, pathname]);

  // Another surface (the panel opening a thread, /notifications) read or
  // cleared something: the badge follows at once — an event, not a timer.
  useEffect(() => onNotificationsChanged("bell", () => void load()), [load]);

  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState === "visible") void load();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timer = window.setInterval(() => {
      // A background tab costs nothing: no request until it comes back.
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(timer);
    };
  }, [load]);

  /**
   * TAB TITLE: "(3) Ads" while anything is unread. Next rewrites the title on
   * every navigation, so this re-applies on `pathname` too and always strips
   * an existing prefix first — otherwise the counts would stack. On unmount it
   * puts back exactly what it found.
   */
  useEffect(() => {
    const apply = () => {
      const want = titleWithUnread(stripUnreadPrefix(document.title), count);
      if (document.title !== want) document.title = want;
    };
    apply();
    // Next also rewrites the title on a REFRESH (a photo change, a setting),
    // which changes neither `count` nor `pathname` — watch the <head> and put
    // the prefix back. Idempotent, so its own write settles the observer.
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = stripUnreadPrefix(document.title);
    };
  }, [count, pathname]);

  /**
   * BELL MOTION: one brief shake when the unread count goes UP — never a
   * persistent animation, and the keyframes are behind
   * `prefers-reduced-motion` in globals.css. The first poll only seeds the
   * baseline, so arriving at a page with unread items doesn't shake.
   */
  useEffect(() => {
    if (!loaded) return;
    const prev = prevCount.current;
    prevCount.current = count;
    if (prev === null || count <= prev) return;
    setShake(true);
    const t = window.setTimeout(() => setShake(false), 700);
    return () => window.clearTimeout(t);
  }, [count, loaded]);

  /** Show items as read now; the server's answer follows. */
  const markLocal = (match: (item: FeedItem) => boolean) => {
    const mark = (list: FeedItem[]) => list.map((i) => (match(i) ? { ...i, read: true } : i));
    latest.current = mark(latest.current);
    setItems(mark);
  };

  /** Everything unread in the brand, past the cap too, and the "new" look. */
  const readAll = () => {
    setSeenNow(new Set());
    setCount(0);
    markLocal(() => true);
    startTransition(async () => {
      const res = await safeAction(() => markAllRead());
      if (!res.ok) toastActionFailure(res, "Couldn't mark those read");
      else announceNotificationsChanged("bell");
      void load();
    });
  };

  // The value the server holds — where a failed save puts the switch back.
  const savedPopups = useRef(savedScope);
  useEffect(() => {
    savedPopups.current = savedScope;
  }, [savedScope]);

  const changePopups = (on: boolean) => {
    const value = scopeForPopups(on);
    setToastScope(value);
    startTransition(async () => {
      const res = await safeAction(() => saveToastScope(value));
      if (!res.ok) {
        setToastScope(savedPopups.current);
        toastActionFailure(res, "Couldn't save that setting");
        return;
      }
      savedPopups.current = value;
      announceToastScope(value);
    });
  };

  /** Opening = seen: snapshot, drop the badge, mark the listed ids read. */
  const onOpenChange = (next: boolean) => {
    setOpen(next);
    openNow.current = next;
    if (!next) {
      // The "new" look lasts for ONE open, and so does a filter.
      setSeenNow(new Set());
      setFilter("all");
      setItems(latest.current);
      return;
    }
    const plan = bellSeenPlan(items, count);
    setSeenNow(new Set(plan.ids));
    if (plan.ids.length === 0) return;
    setCount(plan.beyond);
    markLocal((i) => plan.ids.includes(i.id));
    startTransition(async () => {
      const res = await safeAction(() => markNotificationsRead({ ids: plan.ids }));
      if (!res.ok) toastActionFailure(res, "Couldn't mark those read");
      else announceNotificationsChanged("bell");
      // Either way, the server's count is the truth from here.
      void load();
    });
  };

  const openItem = (item: FeedItem) => {
    const href = safeHref(item.href);
    onOpenChange(false);
    // A notification without a usable link still marks read — it just has
    // nowhere to send you.
    if (href) startNav(() => router.push(href));
    if (!item.read) {
      // Arrived while the popover was open — read it, BEHIND the navigation:
      // an action still pending when the navigation starts costs the
      // destination a second render (lib/router-queue.ts).
      setCount((c) => Math.max(0, c - 1));
      markLocal((i) => i.id === item.id);
      afterNavigation(() =>
        startTransition(async () => {
          const res = await safeAction(() => markNotificationRead({ id: item.id }));
          if (!res.ok) toastActionFailure(res, "Couldn't mark that read");
          else announceNotificationsChanged("bell");
          void load();
        }),
      );
    }
  };

  const badge = badgeCount(count);
  const isNew = (item: FeedItem) => !item.read || seenNow.has(item.id);
  const newCount = items.filter(isNew).length;
  /** Unread the list does NOT show (beyond the cap). */
  const beyond = Math.max(0, count - items.filter((i) => !i.read).length);
  const visible = items.filter((i) => bellFilterMatches(filter, i.category));

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger
        aria-label={
          count > 0
            ? `Notifications — ${count > BADGE_CAP ? `${BADGE_CAP}+` : count} unread`
            : "Notifications"
        }
        className={cn(
          shellButtonClass,
          shake && "bell-shake",
        )}
      >
        <Bell className="h-4 w-4" />
        {badge && (
          <span className="tabular-nums absolute -right-1 -top-1 min-w-4 rounded-full bg-destructive px-1 text-[10px] font-bold leading-4 text-on-fill ring-2 ring-surface">
            {badge}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        // The bell isn't the last button: on a phone, keep off both edges.
        collisionPadding={12}
        aria-label="Notifications"
        className="w-[min(380px,calc(100vw-1.5rem))] p-2"
      >
        <div className="flex min-h-10 items-center justify-between gap-2 px-2.5 py-1">
          <h2 className="flex items-center gap-2 text-base font-bold text-ink">
            Notifications
            {newCount > 0 && (
              <Chip tone="brand" className="tabular-nums">
                {newCount} new
              </Chip>
            )}
          </h2>
          {(newCount > 0 || count > 0) && (
            <button type="button" onClick={readAll} className={linkClass}>
              Mark all read
            </button>
          )}
        </div>

        {items.length === 0 ? (
          !loaded && failed ? (
            <div className="px-3 py-8 text-center text-sm text-ink-2" aria-live="polite">
              Couldn&rsquo;t load notifications
              <div className="mt-2">
                <Button type="button" variant="ghost" size="xs" onClick={() => void load()}>
                  Retry
                </Button>
              </div>
            </div>
          ) : (
            <p className="px-3 py-8 text-center text-sm text-ink-2">
              {loaded ? "Nothing yet." : "Loading…"}
            </p>
          )
        ) : (
          <>
            <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5 px-2.5 pb-2">
              {BELL_FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={pillClass(filter === f, "h-7 px-3 text-xs")}
                >
                  {f === "all" ? "All" : CATEGORY_LABEL[f]}
                </button>
              ))}
            </div>
            {visible.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-ink-2" aria-live="polite">
                {filter === "all" ? "Nothing yet." : `No ${CATEGORY_LABEL[filter].toLowerCase()} here.`}
              </p>
            ) : (
              <ul className="max-h-[min(26rem,55vh)] space-y-0.5 overflow-y-auto">
                {visible.map((item) => {
                  const fresh = isNew(item);
                  const { lead, text } = titleLead(item);
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className={cn(
                          // Inset ring: the scroll box would clip an outer one.
                          "flex w-full items-start gap-2.5 rounded-md p-2.5 text-left transition-colors -outline-offset-2",
                          fresh ? "bg-module-soft hover:bg-module-soft-2" : "hover:bg-surface-2",
                        )}
                      >
                        <NotificationAvatar
                          actor={item.actor}
                          avatarUrl={item.actorAvatarUrl}
                          category={item.category}
                          size="lg"
                          plain
                        />
                        <span className="min-w-0 flex-1">
                          {/* The title is an English template: LTR, with the
                              names inside it already isolated by the producer. */}
                          <span dir="ltr" className="line-clamp-2 break-words text-sm text-ink">
                            {lead && <bdi className="font-semibold">{lead}</bdi>} {text}
                          </span>
                          {item.body && (
                            // The comment itself — its OWN direction.
                            <span
                              dir="auto"
                              className="mt-0.5 line-clamp-2 break-words text-[13px] text-ink-2"
                            >
                              {item.body}
                            </span>
                          )}
                          <span className="mt-0.5 block text-xs text-ink-2">
                            <time dateTime={item.createdAt} title={dateTimeLabel(item.createdAt)}>
                              {relativeTime(item.createdAt, now)}
                            </time>
                            {!fresh && " · read"}
                          </span>
                        </span>
                        {fresh && (
                          <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand">
                            <span className="sr-only">New</span>
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {beyond > 0 && (
              <Link
                href="/notifications?tab=unread"
                onClick={() => onOpenChange(false)}
                className={cn(linkClass, "mx-auto mt-1.5 w-fit tabular-nums")}
              >
                +{beyond} more unread
              </Link>
            )}
          </>
        )}

        <div aria-hidden className="my-1.5 h-px bg-line" />
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-[13px] font-medium text-ink">
            <Switch checked={popupsOn(toastScope)} onCheckedChange={changePopups} />
            Pop-up for new ones
          </label>
          <Link href="/notifications" onClick={() => onOpenChange(false)} className={linkClass}>
            All notifications
            <ArrowRight aria-hidden className="h-3.5 w-3.5" />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
