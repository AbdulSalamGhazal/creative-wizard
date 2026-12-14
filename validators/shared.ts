import { z } from "zod";
import { parseCsvEnum } from "@/lib/csv-params";

// The zod-free half, re-exported so a server caller keeps one import.
export * from "@/lib/csv-params";

/** `parseCsvEnum` as a Zod field (the validators' form). Never throws. */
export function csvEnum<T extends string>(allowed: readonly T[]) {
  return z
    .string()
    .optional()
    .catch(undefined)
    .transform((s) => parseCsvEnum(s, allowed));
}

/**
 * A comma-separated list with no vocabulary (ids, names): split, empty parts
 * dropped, never throws. The query layer re-validates ids (an `allow` list).
 */
export function csvList() {
  return z
    .string()
    .optional()
    .catch(undefined)
    .transform((s) => (s ? s.split(",").filter(Boolean) : []));
}

/**
 * One id from a caller, checked before it reaches a query: the server actions
 * that take a bare id (`deleteCampaign`, `deleteCreative`, a store batch, a
 * mapping) share this rather than writing `z.string().uuid()` inline
 * (2026-11-19, the validators-only rule).
 */
export const uuidSchema = z.string().uuid();
