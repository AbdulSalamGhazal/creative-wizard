import { z } from "zod";
import { platformEnum } from "@/lib/enums";
import { CREATIVE_STATUSES } from "@/lib/creative-status";
import { STAGE_FILTER_VALUES } from "@/lib/funnel-stages";
import {
  CANVAS_BOX_FIELDS,
  CANVAS_LEVELS,
  CANVAS_MAX_NODES,
  parseCanvasFocus,
  parseCanvasLevel,
  parseCanvasView,
} from "@/lib/canvas";
import { csvEnum } from "@/validators/shared";

/**
 * URL-state filters for the Canvas page. A bad token is dropped and its valid
 * siblings kept (`csvEnum`), never thrown. The date range is NOT defaulted here: the page resolves it
 * server-side (`resolvePreferredRange` → saved range → last 30 days) so the
 * picker's label and the query's bounds are one value.
 */
/**
 * Creative statuses shown when the URL names none: everything but Terminated.
 * A terminated creative is one the team has already ruled on, so by default
 * it isn't part of the picture; the Status filter brings it back.
 */
export const CANVAS_DEFAULT_STATUSES = CREATIVE_STATUSES.filter(
  (s) => s !== "terminated",
);

export const canvasFiltersSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
  platforms: csvEnum(platformEnum),
  statuses: csvEnum(CREATIVE_STATUSES),
  productIds: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(",").filter(Boolean) : []))
    .pipe(z.array(z.string().uuid()))
    .catch([]),
  stages: csvEnum(STAGE_FILTER_VALUES),
  /**
   * `?view=` — network (default) · campaign · creative. URL-backed ON PURPOSE:
   * a comment snapshots the query string, so its reader lands on the exact
   * view it was written about. The client reads the same param through the
   * same `parseCanvasView`, so server and client can't disagree.
   */
  view: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => parseCanvasView(v)),
  /**
   * `?level=` — what the campaign side holds: ad sets (default, the clean
   * URL) or `campaign`. Unlike `view`, the SERVER reads it: the level decides
   * how the scan is folded, before the totals and the cap.
   */
  level: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => parseCanvasLevel(v)),
  /**
   * `?focus=` — the inspected creative, ad set or campaign (`k:<uuid>` /
   * `c:<uuid>` / `p:<uuid>`). Malformed → null (no focus), never thrown. Same
   * parser as the client.
   */
  focus: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => parseCanvasFocus(v)),
});

// ── A person's own Canvas (2026-12, Ads list 8.18–8.21) ─────────────────────

/** A network node id: `c:` ad set, `p:` campaign, `k:` creative + a uuid. */
const NODE_ID = /^[ckp]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Far beyond any drawn canvas, near enough to refuse garbage. */
const COORD = z.number().finite().min(-1_000_000).max(1_000_000);

/** Boxes moved in one drop (a drag moves one; the cap is the map's own). */
export const canvasPositionsSchema = z.object({
  level: z.enum(CANVAS_LEVELS),
  positions: z
    .record(z.string().regex(NODE_ID), z.tuple([COORD, COORD]))
    .refine((m) => Object.keys(m).length > 0 && Object.keys(m).length <= CANVAS_MAX_NODES, {
      message: "Between one and the map's limit of boxes.",
    }),
});

export const canvasResetSchema = z.object({ level: z.enum(CANVAS_LEVELS) });

export const canvasBoxFieldsSchema = z.object({
  fields: z.array(z.enum(CANVAS_BOX_FIELDS)).max(CANVAS_BOX_FIELDS.length),
});
