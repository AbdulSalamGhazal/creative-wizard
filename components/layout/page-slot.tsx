"use client";

/**
 * Stands between an HTML element and `{children}` that came from the server
 * (2026-12-26). It draws nothing.
 *
 * Those children arrive in pieces, so on first load they can still be on their
 * way when React reaches them. Directly inside an HTML element, React then
 * starts that ELEMENT again, after it has already stepped past it in the
 * server's HTML: a mismatch (error #418), and the whole page is drawn twice.
 * A component can be started again safely.
 */
export function PageSlot({ children }: { children: React.ReactNode }) {
  return children;
}
