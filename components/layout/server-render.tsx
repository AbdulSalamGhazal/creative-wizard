"use client";

import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

/**
 * WHAT THE SERVER KNEW WHEN IT DREW THE PAGE (2026-12-26): its clock and the
 * address it was asked for. A component that prints "55m ago" or links with
 * the address bar's params must draw the SAME thing on its first pass in the
 * browser, or React reports a hydration mismatch and keeps the server's text.
 * Both hooks return the server's value for that pass and the browser's own
 * right after it.
 */
interface ServerRender {
  /** `Date.now()` on the server. */
  at: number;
  /** The query string the server was asked for ("?v=…", or ""). */
  search: string;
}

const ServerRenderContext = createContext<ServerRender | null>(null);

export function ServerRenderProvider({
  at,
  search,
  children,
}: ServerRender & { children: React.ReactNode }) {
  const value = useMemo(() => ({ at, search }), [at, search]);
  return <ServerRenderContext.Provider value={value}>{children}</ServerRenderContext.Provider>;
}

const MINUTE = 60_000;
/** Coarse, so the reads of one render agree. */
const STEP = 10_000;
const browserNow = () => Math.floor(Date.now() / STEP) * STEP;

// ONE interval however many components are listening.
const listeners = new Set<() => void>();
let timer: number | null = null;
function subscribeMinute(listener: () => void) {
  listeners.add(listener);
  timer ??= window.setInterval(() => listeners.forEach((l) => l()), MINUTE);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
    }
  };
}

/**
 * The time, for `relativeTime(value, now)`: re-renders once a minute, so
 * "3m ago" stays true while a page sits open.
 */
export function useNow(): number {
  const server = useContext(ServerRenderContext);
  return useSyncExternalStore(subscribeMinute, browserNow, () => server?.at ?? browserNow());
}

const never = () => () => {};

/** The server's query string during hydration, then null: read the live one. */
export function useServerSearch(): URLSearchParams | null {
  const server = useContext(ServerRenderContext);
  const hydrating = useSyncExternalStore(never, () => false, () => true);
  return useMemo(
    () => (hydrating && server ? new URLSearchParams(server.search) : null),
    [hydrating, server],
  );
}
