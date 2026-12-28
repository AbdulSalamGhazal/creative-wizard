import { z } from "zod";
import { creativeTypeEnum, platformEnum } from "@/lib/enums";
import { CREATIVE_STATUSES } from "@/lib/creative-status";
import { PRIORITY_FILTER_VALUES } from "@/lib/priority";
import {
  CREATIVE_STAGE_OPTIONS,
  NA_STAGE,
  STAGE_FILTER_VALUES,
  sortStages,
} from "@/lib/funnel-stages";
import { hasLandingMarker } from "@/lib/landing-code";
import { isBlobStorageUrl } from "@/lib/url";
import { NOTES_MAX } from "@/lib/creative-fields";
import { csvEnum, csvList } from "@/validators/shared";
import { creativeSortValues, creativeViewValues } from "@/lib/creative-sort";

export type { CreativeSort, CreativeView } from "@/lib/creative-sort";

// Initial sketch; see docs/prd.md §5.1.
// The creative attribute set is expected to evolve during development.
// Status is no longer a manual attribute — it's derived dynamically (see
// lib/creative-status.ts), with per-platform termination as the only manual
// lever (creativeTerminationSchema below).
/**
 * The creative's source link (the live post/ad or asset URL). A single
 * optional http(s) URL. Preprocessing trims and treats blank as "unset"
 * (→ undefined) so an empty field clears the value instead of failing.
 */
export const sourceLinkSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined),
  z
    .string()
    .max(2048)
    .url()
    .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://")
    .optional(),
);

/**
 * Manual PRIORITY — the team's own judgment of a creative's importance,
 * independent of performance. Integer 1..3 (3 = highest), shown as a 1..3 icon
 * control on the detail page. `null` = unrated (a real, default state — never a
 * numeric 0, never auto-set). Deliberately DISTINCT from the computed
 * performance concept in `lib/rating.ts` / `rating_rules` (the ROAS-driven
 * "Rate"): Rate = computed performance, Priority = the team's manual judgment.
 */
export const prioritySchema = z.number().int().min(1).max(3).nullable();

/**
 * Manual STAGE(S) — where the team declares this creative sits in the funnel.
 * Any 1..3 of `FUNNEL_STAGES`, or the exclusive `N/A`; empty = unassigned.
 * THREE STATES: unassigned = "not yet declared", N/A = "declared: no clear
 * stage", otherwise the declared stages (see lib/funnel-stages.ts).
 *
 * NEVER auto-derived — not from the campaign objective it happens to run
 * under, not from where it spends. A creative declared Retargeting running in
 * an Awareness campaign is information, not an error.
 *
 * Deduped and kept in funnel order, so `{Retargeting, Awareness, Awareness}`
 * stores as `[Awareness, Retargeting]` and a set never depends on click order.
 */
export const stagesSchema = z
  .array(z.enum(CREATIVE_STAGE_OPTIONS))
  .max(CREATIVE_STAGE_OPTIONS.length)
  // N/A is EXCLUSIVE — "no clear stage" and "Awareness" can't both be true.
  // The picker normalizes to that; this REJECTS it, so a hand-rolled request
  // can never store the contradiction.
  .refine((v) => !v.includes(NA_STAGE) || v.length === 1, {
    message: `"${NA_STAGE}" can't be combined with a funnel stage.`,
  })
  .transform((v) => sortStages(v));

/** Shown wherever a creative name is refused for carrying the marker. */
export const LANDING_MARKER_NAME_ERROR =
  "A creative name can't contain “ @” — uploads read what follows it as a landing page code.";

/**
 * A creative's name. It may not contain ` @`: an upload splits the ad name
 * there (lib/landing-code.ts), so such a creative could never be matched.
 */
export const creativeNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine((v) => !hasLandingMarker(v), { message: LANDING_MARKER_NAME_ERROR });

/** An uploaded thumbnail — a URL from our Blob store and nothing else. */
const thumbnailUrlSchema = z
  .string()
  .url()
  .refine(isBlobStorageUrl, { message: "That isn't an uploaded image." });

export const creativeCreateSchema = z.object({
  name: creativeNameSchema,
  productId: z.string().uuid(),
  type: z.enum(creativeTypeEnum),
  thumbnailUrl: thumbnailUrlSchema.optional(),
  launchDate: z.string().date().optional(),
  notes: z.string().optional(),
  sourceLink: sourceLinkSchema,
  angles: z.array(z.string().min(1).max(64)).default([]),
  stages: stagesSchema.default([]),
  // Manual Priority at creation (2026-12, Ads list 2.22); absent = unrated.
  priority: prioritySchema.optional(),
});

/**
 * Manual per-platform termination lever. A creative is "Terminated" on a
 * platform when a `creative_platform_overrides` row exists for it; this schema
 * backs the detail header's Terminate dialog. ONE call carries every platform
 * the dialog changed (2026-10): it used to be one call — and so one page
 * render — per platform toggled.
 */
export const creativeTerminationSchema = z.object({
  creativeId: z.string().uuid(),
  changes: z
    .array(z.object({ platform: z.enum(platformEnum), terminated: z.boolean() }))
    .min(1)
    .max(platformEnum.length)
    .refine((cs) => new Set(cs.map((c) => c.platform)).size === cs.length, {
      message: "Each platform once.",
    }),
});

// -----------------------------------------------------------------------------
// Library URL filters (creator + launchFrom/launchTo deferred until a user
// picker and date-range primitive exist; PRD §5.1 lists both as required).
// -----------------------------------------------------------------------------

// `csvEnum` drops only the INVALID tokens, keeping valid siblings — a single
// stale value (e.g. a legacy `platforms=meta` link) must not silently disable
// the whole filter. It is the ONE shared helper (validators/shared.ts).

export const creativeListFiltersSchema = z.object({
  q: z
    .string()
    .optional()
    .transform((s) => (s && s.trim() ? s.trim() : undefined)),
  productIds: csvList(),
  types: csvEnum(creativeTypeEnum),
  // Library status filter uses the NEW dynamic status set
  // (new|active|pause|terminated), NOT the OLD manual `creativeStatusEnum`.
  statuses: csvEnum(CREATIVE_STATUSES),
  // Keep only creatives with performance data on the selected platform(s).
  platforms: csvEnum(platformEnum),
  angles: csvList(),
  // Manual Priority: 3 · 2 · 1 · Unrated (a first-class choice, not an absence).
  priorities: csvEnum(PRIORITY_FILTER_VALUES),
  // Manual Stage, OVERLAP semantics: a creative matches if ANY selected stage
  // is on it; "unassigned" matches an empty set.
  stages: csvEnum(STAGE_FILTER_VALUES),
  sort: z.enum(creativeSortValues).catch("launched-desc"),
  // Table is the default view; "grid" is the opt-in (carried as ?view=grid).
  view: z.enum(creativeViewValues).catch("table"),
});

/**
 * The creative detail page's inline-edit patch (`patchCreative` in
 * app/actions/creative.ts). Every field is optional; only the fields present
 * are written.
 *
 * "Is there anything to update?" is DERIVED from the object's own keys —
 * every key except the non-field `id`. It used to be a hand-written list of
 * fields, and `stages` was never added to it when the field shipped, so a
 * patch changing ONLY the stage failed with "No fields to update." Derived,
 * the next field added here can't repeat that.
 */
export const creativePatchSchema = z
  .object({
    id: z.string().uuid(),
    name: creativeNameSchema.optional(),
    productId: z.string().uuid().optional(),
    type: z.enum(creativeTypeEnum).optional(),
    thumbnailUrl: thumbnailUrlSchema.nullable().optional(),
    launchDate: z
      .string()
      .date()
      .nullable()
      .optional()
      .transform((v) => (v ? v : v === null ? null : undefined)),
    // Manual Priority (1..3; null = unrated). Sent only when changed.
    priority: prioritySchema.optional(),
    // Manual Stage(s). Sent only when changed; [] clears to unassigned.
    stages: stagesSchema.optional(),
    angles: z.array(z.string().min(1).max(64)).max(50).optional(),
    // Notes and the source link ride the same Save (2026-12-28). Absent =
    // untouched; "" or null clears. (A patch can't reuse `sourceLinkSchema`:
    // that one reads a blank as "unset", and here unset means "not sent".)
    notes: z
      .string()
      .max(NOTES_MAX, `Notes too long (${NOTES_MAX} char max).`)
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v || null)),
    sourceLink: z
      .preprocess(
        (v) => (typeof v === "string" ? v.trim() || null : v),
        z
          .string()
          .max(2048)
          .url("Not a link")
          .refine((u) => /^https?:\/\//i.test(u), "Must start with http:// or https://")
          .nullable()
          .optional(),
      ),
  })
  .refine(
    (d) => Object.entries(d).some(([key, value]) => key !== "id" && value !== undefined),
    { message: "No fields to update." },
  );
