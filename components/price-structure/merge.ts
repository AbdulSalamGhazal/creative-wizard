import type { VersionData } from "@/price-structure/engine/types";

/**
 * The three-way merge behind autosave (brief §7): when a save is refused
 * because another tab or person saved first, the client re-applies its own
 * pending edits ON TOP of the server copy — but only where the server copy is
 * untouched since the client's base. Anything else is a real clash, and the
 * person is asked which one to keep (2026-12-25). Pure, so the rule is testable without a browser.
 *
 * Edits are addressed by SECTION, not by array index: a product is found by
 * its id wherever it sits, so a reorder in one tab doesn't make a CPA edit in
 * another land on the wrong product.
 *
 *   name · notes · data.settings · data.roasTargetId · data.activePlanId
 *   data.targets                      (the whole list — it is small and edited as one)
 *   data.products.order               (the ids, in order)
 *   data.products.<id>                (one product, offers included)
 *   data.plans.order / data.plans.<id>
 *   data.actuals.order / data.actuals.<id>
 */
export interface VersionDoc {
  name: string;
  notes: string;
  data: VersionData;
}

type Listed = "products" | "plans" | "actuals";
const LISTED: readonly Listed[] = ["products", "plans", "actuals"];

function parse(path: string): { kind: "field"; key: "name" | "notes" } | { kind: "data"; key: "settings" | "roasTargetId" | "activePlanId" | "targets" } | { kind: "order"; list: Listed } | { kind: "item"; list: Listed; id: string } | null {
  if (path === "name" || path === "notes") return { kind: "field", key: path };
  const parts = path.split(".");
  if (parts[0] !== "data") return null;
  const key = parts[1];
  if (key === "settings" || key === "roasTargetId" || key === "activePlanId" || key === "targets") {
    return { kind: "data", key };
  }
  if ((LISTED as readonly string[]).includes(key ?? "") && parts.length === 3) {
    const list = key as Listed;
    return parts[2] === "order" ? { kind: "order", list } : { kind: "item", list, id: parts[2]! };
  }
  return null;
}

export function sectionGet(doc: VersionDoc, path: string): unknown {
  const p = parse(path);
  if (!p) return undefined;
  switch (p.kind) {
    case "field":
      return doc[p.key];
    case "data":
      return doc.data[p.key];
    case "order":
      return (doc.data[p.list] as ReadonlyArray<{ id: string }>).map((x) => x.id);
    case "item":
      return (doc.data[p.list] as ReadonlyArray<{ id: string }>).find((x) => x.id === p.id);
  }
}

/** Return a new doc with the section replaced by `value` (an absent item is appended; `undefined` removes it). */
export function sectionSet(doc: VersionDoc, path: string, value: unknown): VersionDoc {
  const p = parse(path);
  if (!p) return doc;
  switch (p.kind) {
    case "field":
      return { ...doc, [p.key]: value as string };
    case "data":
      return { ...doc, data: { ...doc.data, [p.key]: value } };
    case "order": {
      const ids = value as string[];
      const list = doc.data[p.list] as Array<{ id: string }>;
      const byId = new Map(list.map((x) => [x.id, x]));
      const ordered = ids.map((id) => byId.get(id)).filter((x): x is { id: string } => x !== undefined);
      for (const x of list) if (!ids.includes(x.id)) ordered.push(x);
      return { ...doc, data: { ...doc.data, [p.list]: ordered } };
    }
    case "item": {
      const list = doc.data[p.list] as Array<{ id: string }>;
      if (value === undefined) {
        return { ...doc, data: { ...doc.data, [p.list]: list.filter((x) => x.id !== p.id) } };
      }
      const idx = list.findIndex((x) => x.id === p.id);
      const next = idx >= 0 ? list.map((x, i) => (i === idx ? value : x)) : [...list, value];
      return { ...doc, data: { ...doc.data, [p.list]: next } };
    }
  }
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (typeof a !== "object") return Number.isNaN(a as number) && Number.isNaN(b as number);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((x, i) => deepEqual(x, bb[i]));
  }
  // An optional field set to `undefined` is the same as one left out.
  const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const ka = keys(a as object);
  const kb = keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export type MergeOutcome =
  /** Every pending section was untouched on the server: here is server + ours. */
  | { kind: "reapplied"; doc: VersionDoc }
  /** The server changed something we also changed: ask. */
  | { kind: "clash"; conflicting: string[] };

/**
 * `base` is the last copy the server acknowledged, `local` the client's
 * current copy, `server` the live row that beat us, `paths` the sections the
 * client changed since `base`.
 */
export function mergeOnConflict(
  base: VersionDoc,
  local: VersionDoc,
  server: VersionDoc,
  paths: readonly string[],
): MergeOutcome {
  const conflicting = paths.filter((p) => !deepEqual(sectionGet(base, p), sectionGet(server, p)));
  if (conflicting.length > 0) return { kind: "clash", conflicting };
  let doc = server;
  for (const p of paths) doc = sectionSet(doc, p, sectionGet(local, p));
  return { kind: "reapplied", doc };
}

/** The sections of a document that differ between two copies — what a save, a trial or a rebase has to carry. */
export function changedPaths(before: VersionData, after: VersionData): string[] {
  const out: string[] = [];
  if (!deepEqual(before.targets, after.targets)) out.push("data.targets");
  if (before.roasTargetId !== after.roasTargetId) out.push("data.roasTargetId");
  if (before.activePlanId !== after.activePlanId) out.push("data.activePlanId");
  for (const list of LISTED) {
    const a = before[list] as ReadonlyArray<{ id: string }>;
    const b = after[list] as ReadonlyArray<{ id: string }>;
    const ids = new Set([...a, ...b].map((x) => x.id));
    for (const id of ids) {
      if (!deepEqual(a.find((x) => x.id === id), b.find((x) => x.id === id))) out.push(`data.${list}.${id}`);
    }
    if (!deepEqual(a.map((x) => x.id), b.map((x) => x.id))) out.push(`data.${list}.order`);
  }
  return out;
}

/**
 * A member's trial carried onto a live setup that moved underneath it: what
 * they changed stays theirs, everything they didn't touch follows the live
 * one. Nothing is asked here — "Apply to live" lists every difference from
 * the live setup before anything is written.
 */
export function rebaseTrial(base: VersionData, trial: VersionData, live: VersionData): VersionData {
  const mine: VersionDoc = { name: "", notes: "", data: trial };
  let doc: VersionDoc = { name: "", notes: "", data: live };
  for (const p of changedPaths(base, trial)) doc = sectionSet(doc, p, sectionGet(mine, p));
  return doc.data;
}

/** "Keep mine" after a clash: the server's copy with this tab's sections on top. */
export function keepMine(local: VersionDoc, server: VersionDoc, paths: readonly string[]): VersionDoc {
  let doc = server;
  for (const p of paths) doc = sectionSet(doc, p, sectionGet(local, p));
  return doc;
}
