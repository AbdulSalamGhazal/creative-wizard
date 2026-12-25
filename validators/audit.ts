import { z } from "zod";
import { explicitRange, type DateRangeValue } from "@/lib/date-presets";

/**
 * The audit log's "Load older" cursor (`?before=<event id>`, R-117): the feed
 * shows events strictly older than it. Anything that isn't a positive integer
 * means "start at the newest".
 */
const beforeSchema = z.coerce.number().int().positive();

export function parseAuditBefore(raw: string | undefined): number | undefined {
  const r = beforeSchema.safeParse(raw);
  return r.success ? r.data : undefined;
}

const actorSchema = z.string().uuid();
const searchSchema = z.string().trim().max(120);

export interface AuditPageFilters {
  actor: string | undefined;
  range: DateRangeValue | null;
  q: string;
}

/** `?actor=&from=&to=&q=`: a value that isn't one is no filter. */
export function parseAuditFilters(raw: {
  actor?: string;
  from?: string;
  to?: string;
  q?: string;
}): AuditPageFilters {
  const actor = actorSchema.safeParse(raw.actor);
  const q = searchSchema.safeParse(raw.q ?? "");
  return {
    actor: actor.success ? actor.data : undefined,
    range: explicitRange(raw.from, raw.to),
    q: q.success ? q.data : "",
  };
}
