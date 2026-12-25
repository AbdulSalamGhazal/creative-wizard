"use client";

import { useEffect, useRef } from "react";
import Link from "@/components/nav/link";
import { useRouter } from "@/lib/brand-nav";
import { useNavTransition } from "@/lib/nav-progress";

export interface PageTab {
  key: string;
  label: string;
  href: string;
  /** A count after the label (Store orders' status tabs). */
  count?: number;
}

/**
 * The one in-page tab row. Extracted from the Configuration admin (which grew
 * it first) so the surfaces that now host relocated admin sections — Library,
 * the ads Uploads page, Store uploads — all read identically instead of each
 * re-rolling the underline treatment.
 *
 * Tabs are permission-filtered by the CALLER (it holds the session), so this
 * is presentational. A single remaining tab renders nothing: a one-item tab
 * row is dead UI, and the page then just shows that tab's content — which is
 * exactly what a viewer with no admin permissions should see.
 *
 * A row wider than its frame (the Library's four tabs at 375px) SCROLLS
 * sideways instead of wrapping a label onto two lines; the active tab is kept
 * in view by moving the ROW's `scrollLeft` only — never `scrollIntoView`,
 * which also scrolls the window and yanked a reader back to the tab row on
 * every Back navigation. The border lives on the inner row, so each tab's
 * `-mb-px` underline still lands ON the line without growing the scroll box.
 */
export function PageTabs({
  tabs,
  active,
}: {
  tabs: readonly PageTab[];
  active: string;
}) {
  const router = useRouter();
  const [, startNav] = useNavTransition();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const row = scrollerRef.current;
    const tab = activeRef.current;
    if (!row || !tab || row.scrollWidth <= row.clientWidth) return;
    // offsetLeft is relative to the scroller (it is `relative`).
    const start = tab.offsetLeft;
    const end = start + tab.offsetWidth;
    if (start < row.scrollLeft) row.scrollLeft = start;
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
  }, [active]);
  if (tabs.length < 2) return null;
  return (
    <div
      ref={scrollerRef}
      className="relative overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div className="flex w-full min-w-max items-center gap-1.5">
        {tabs.map((t) => {
          const isActive = t.key === active;
          return (
            <Link
              key={t.key}
              ref={isActive ? activeRef : undefined}
              aria-current={isActive ? "page" : undefined}
              href={t.href}
              scroll={false}
              // Through the nav transition so the progress bar shows: a tab
              // switch re-renders a whole server page and otherwise looks inert.
              onClick={(e) => {
                if (
                  e.defaultPrevented ||
                  e.metaKey ||
                  e.ctrlKey ||
                  e.shiftKey ||
                  e.altKey ||
                  e.button !== 0
                ) {
                  return;
                }
                e.preventDefault();
                startNav(() => router.push(t.href, { scroll: false }));
              }}
              className={
                // Inset focus ring: the row scrolls sideways, so an outer
                // ring is clipped to two stray vertical bars.
                "relative inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:-outline-offset-2 sm:h-10 " +
                (isActive
                  ? "border-transparent bg-ink text-surface"
                  : "border-line bg-surface text-ink-2 hover:text-ink")
              }
            >
              {t.label}
              {t.count !== undefined && (
                <span className={
                    "ml-2 rounded-full px-1.5 py-0.5 text-xs leading-none tabular-nums " +
                    (isActive ? "bg-surface/20" : "bg-surface-3")
                  }>
                  {t.count.toLocaleString("en-US")}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
