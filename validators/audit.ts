import { z } from "zod";
import { auditDefaultRange } from "@/lib/audit-range";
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

/** The CSV button's params: the page's own, minus its cursor. */
export const auditExportParamsSchema = z.object({
  category: z.string().optional(),
  actor: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  q: z.string().optional(),
});

const actorSchema = z.string().uuid();
const searchSchema = z.string().trim().max(120);

export interface AuditPageFilters {
  actor: string | undefined;
  /** The days picked, or the last 7. */
  range: DateRangeValue;
  /** The URL picked the days. */
  daysPicked: boolean;
  q: string;
}

/** `?actor=&from=&to=&q=`: a value that isn't one is no filter; no days = the last 7. */
export function parseAuditFilters(raw: {
  actor?: string;
  from?: string;
  to?: string;
  q?: string;
}): AuditPageFilters {
  const actor = actorSchema.safeParse(raw.actor);
  const q = searchSchema.safeParse(raw.q ?? "");
  const picked = explicitRange(raw.from, raw.to);
  return {
    actor: actor.success ? actor.data : undefined,
    range: picked ?? auditDefaultRange(),
    daysPicked: picked !== null,
    q: q.success ? q.data : "",
  };
}
