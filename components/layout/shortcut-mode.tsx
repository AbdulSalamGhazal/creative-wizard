"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { setShortcutMode } from "@/app/actions/user-prefs";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";

interface ShortcutModeValue {
  on: boolean;
  setOn: (next: boolean) => void;
}

// No provider (sign-in, the refusal pages) reads as off.
const ShortcutModeContext = createContext<ShortcutModeValue>({ on: false, setOn: () => {} });

/** Whether letter shortcuts work. Anything that prints a key asks this first. */
export function useShortcutMode(): ShortcutModeValue {
  return useContext(ShortcutModeContext);
}

/**
 * Shortcut mode (2026-12-28): one switch per person, in the account menu, off
 * until they turn it on. Off: no letter key does anything and no key is shown
 * (⌘K and Esc are not letters and always work). Built like explanation mode:
 * the provider IS the state, a flip shows at once and is written behind it, a
 * failed write flips back and says so.
 */
export function ShortcutModeProvider({ saved, children }: { saved: boolean; children: ReactNode }) {
  const [on, setOnState] = useState(saved);
  useEffect(() => setOnState(saved), [saved]);
  const [, startTransition] = useTransition();

  const setOn = useCallback((next: boolean) => {
    setOnState(next);
    startTransition(async () => {
      const res = await safeAction(() => setShortcutMode(next));
      if (!res.ok) {
        setOnState(!next);
        toastActionFailure(res, "Couldn't save shortcut mode");
      }
    });
  }, []);

  const value = useMemo<ShortcutModeValue>(() => ({ on, setOn }), [on, setOn]);
  return <ShortcutModeContext.Provider value={value}>{children}</ShortcutModeContext.Provider>;
}
