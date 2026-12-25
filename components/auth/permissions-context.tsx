"use client";

import { createContext, useCallback, useContext, useMemo } from "react";
import type { Permission } from "@/lib/permissions";

/**
 * The signed-in user's effective permission set, made available to Client
 * Components so they can hide affordances the user can't act on. This mirrors
 * the server's `can()` — the server IS the security boundary, so this is a UX
 * layer only (hiding a button never grants or denies anything on its own).
 */
const PermissionsContext = createContext<ReadonlySet<string>>(new Set());

export function PermissionsProvider({
  granted,
  children,
}: {
  granted: string[];
  children: React.ReactNode;
}) {
  const set = useMemo(() => new Set(granted), [granted]);
  return (
    <PermissionsContext.Provider value={set}>
      {children}
    </PermissionsContext.Provider>
  );
}

/** Whether the current user holds `perm`. Use to gate rendered UI. */
export function useCan(perm: Permission): boolean {
  return useContext(PermissionsContext).has(perm);
}

/** The whole question at once, for a gate from `lib/page-gates.ts`. */
export function useHas(): (perm: Permission) => boolean {
  const granted = useContext(PermissionsContext);
  return useCallback((perm) => granted.has(perm), [granted]);
}

/** Renders `children` only for a holder of `perm` — for a server component's link. */
export function IfCan({ perm, children }: { perm: Permission; children: React.ReactNode }) {
  return useCan(perm) ? children : null;
}
