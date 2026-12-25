"use client";

import { useCallback, useState } from "react";
import {
  sectionForPath,
  type NavItem,
  type NavSectionKey,
} from "@/components/layout/nav-items";
import { initialOpen, navOpenCookie, openOnArrival, toggleGroup } from "@/components/layout/nav-open";

/**
 * The menu's open groups (`nav-open.ts` holds the rules). `stored` is what the
 * server read from this person's cookie, so the first paint is already right.
 * Only a person's own click is remembered: arriving on a page opens its group
 * without rewriting their choice.
 */
export function useOpenGroups(
  sections: ReadonlyArray<{ key: NavSectionKey; items: NavItem[] }>,
  pathname: string,
  userId: string,
  stored: readonly NavSectionKey[] | null,
): [readonly NavSectionKey[], (key: NavSectionKey) => void] {
  const current = sectionForPath(sections, pathname);
  const [open, setOpen] = useState(() => initialOpen(stored, current, sections[0]?.key ?? null));

  // Follow navigation during render (React's "storing information from
  // previous renders"), so the group is open in the same paint as the page.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen(openOnArrival(open, current));
  }

  const toggle = useCallback(
    (key: NavSectionKey) => {
      const next = toggleGroup(open, key);
      setOpen(next);
      document.cookie = navOpenCookie(userId, next);
    },
    [open, userId],
  );
  return [open, toggle];
}
