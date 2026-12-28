"use client";

import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react";

/**
 * What the single-key shortcuts act on (2026-12-28): the brand switcher (R)
 * and the page's date picker (D, [ and ]). The key listener lives in the
 * header and the controls live elsewhere, so each control registers itself
 * here while it is mounted, and the listener asks for the one on screen (the
 * brand switcher is drawn twice: in the menu, and in the header below `lg`).
 */
interface Target {
  /** The button on the page: a target whose button isn't drawn is skipped. */
  trigger: RefObject<HTMLElement | null>;
}

export interface BrandTarget extends Target {
  open: () => void;
}

export interface DatesTarget extends Target {
  open: () => void;
  /** The previous / next period of the same length; nothing past today. */
  step: (dir: -1 | 1) => void;
}

/** Pure: the newest registered target whose button is on screen. */
export function shownTarget<T extends Target>(targets: readonly T[]): T | null {
  return targets.findLast((t) => (t.trigger.current?.getClientRects().length ?? 0) > 0) ?? null;
}

function registry<T extends Target>() {
  let targets: readonly T[] = [];
  const listeners = new Set<() => void>();
  const set = (next: readonly T[]) => {
    targets = next;
    for (const l of listeners) l();
  };
  return {
    add(target: T): () => void {
      set([...targets, target]);
      return () => set(targets.filter((t) => t !== target));
    },
    shown: () => shownTarget(targets),
    any: () => targets.length > 0,
    subscribe(cb: () => void): () => void {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}

const brands = registry<BrandTarget>();
const dates = registry<DatesTarget>();

export const brandTarget = (): BrandTarget | null => brands.shown();
export const datesTarget = (): DatesTarget | null => dates.shown();

/** Whether the page on screen has dates to change (the "?" list asks). */
export function useHasDates(): boolean {
  return useSyncExternalStore(dates.subscribe, dates.any, () => false);
}

export function useBrandTarget(target: BrandTarget): void {
  const latest = useRef(target);
  latest.current = target;
  const { trigger } = target;
  useEffect(() => brands.add({ trigger, open: () => latest.current.open() }), [trigger]);
}

/** `active` false: a tool's own dates, which no key reaches. */
export function useDatesTarget(target: DatesTarget, active: boolean): void {
  const latest = useRef(target);
  latest.current = target;
  const { trigger } = target;
  useEffect(() => {
    if (!active) return;
    return dates.add({
      trigger,
      open: () => latest.current.open(),
      step: (dir) => latest.current.step(dir),
    });
  }, [trigger, active]);
}
