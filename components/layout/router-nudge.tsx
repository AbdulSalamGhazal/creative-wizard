"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { navProgress } from "@/lib/nav-progress";

/**
 * Finishes a navigation React forgot about (2026-12-26).
 *
 * The router reads a server answer INSIDE React's render, a piece at a time.
 * When reading one piece completes another the same render is waiting for, the
 * React bundled with Next 15.5 gets that wake-up mid-render and drops it
 * (`pingSuspendedRoot`). The answer is there, nothing asks for it, and the old
 * page stays until some other update comes along: on a page at rest, the
 * person's next click. Proven by making React keep the wake-up: 0 stuck.
 *
 * Any state update makes React look again. This one renders nothing, waits for
 * the browser to be idle so it never interrupts a render that is working, and
 * runs after each answer or code chunk, and every half second while a filter
 * or date change is still pending. Remove it once React keeps the wake-up:
 * docs/decisions/ui-system.md says how to test that.
 */
const AFTER_ARRIVAL_MS = [30, 300];
const WHILE_PENDING_MS = 500;

export function RouterNudge() {
  const [, nudge] = useState(0);
  const pending = useSyncExternalStore(navProgress.subscribe, navProgress.isActive, () => false);

  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;
    let timers: number[] = [];
    const observer = new PerformanceObserver((list) => {
      const arrived = (list.getEntries() as PerformanceResourceTiming[]).some(
        (e) => e.initiatorType === "fetch" || e.initiatorType === "script",
      );
      if (!arrived) return;
      timers.forEach((t) => window.clearTimeout(t));
      timers = AFTER_ARRIVAL_MS.map((ms) => window.setTimeout(() => whenIdle(() => nudge((n) => n + 1)), ms));
    });
    observer.observe({ type: "resource" });
    return () => {
      observer.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    if (!pending) return;
    const id = window.setInterval(() => whenIdle(() => nudge((n) => n + 1)), WHILE_PENDING_MS);
    return () => window.clearInterval(id);
  }, [pending]);

  return null;
}

/** Safari has no requestIdleCallback; there it runs at once. */
function whenIdle(run: () => void) {
  if ("requestIdleCallback" in window) window.requestIdleCallback(run);
  else run();
}
