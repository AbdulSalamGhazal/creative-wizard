import { z } from "zod";
import { adShareModeEnum } from "@/lib/enums";
import { PLAN_AGAINST } from "@/price-structure/actual/results";
import { versionDataSchema } from "@/price-structure/schema";
import { VERSION_NAME_MAX, VERSION_NOTES_MAX } from "@/price-structure/limits";

/**
 * Inputs of the Price Structure server actions. The document itself is
 * validated by `price-structure/schema.ts` — the one gate shared with the
 * jsonb read-back — so a save and a stored row can never disagree about what
 * a setup looks like.
 */
const versionName = z.string().trim().min(1, "Give it a name.").max(VERSION_NAME_MAX);
const versionNotes = z.string().max(VERSION_NOTES_MAX).default("");

export const saveVersionSchema = z.object({
  id: z.string().uuid(),
  /** The revision the client's copy was based on. */
  revision: z.number().int().min(1),
  name: versionName,
  notes: versionNotes,
  data: versionDataSchema,
});

export const createVersionSchema = z.object({
  /** Empty → the server names it after the source ("{current} (copy)", "Empty"). */
  name: z.string().trim().max(VERSION_NAME_MAX).default(""),
  notes: versionNotes,
  from: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("blank") }),
    z.object({ kind: z.literal("copy"), id: z.string().uuid() }),
    /** "Save as scenario": the trial on screen, as it is. */
    z.object({ kind: z.literal("document"), data: versionDataSchema }),
  ]),
});

export const versionIdSchema = z.object({ id: z.string().uuid() });

export const pollVersionsSchema = z.object({
  known: z.array(z.object({ id: z.string().uuid(), revision: z.number().int().min(0) })).max(500),
});

/** "Apply to live": the document, and the live revision it was prepared against. */
export const applyLiveSchema = z.object({
  id: z.string().uuid(),
  revision: z.number().int().min(1),
  data: versionDataSchema,
});

/** "Make live": the setup and the live one it replaces, each at the revision the preview compared. */
const setupAt = z.object({ id: z.string().uuid(), revision: z.number().int().min(1) });
export const makeLiveSchema = setupAt.extend({ replaces: setupAt.nullable() });

/** A member's private trial on a setup, and the copy it started from. */
export const saveTrialSchema = z.object({ versionId: z.string().uuid(), base: versionDataSchema, data: versionDataSchema });

export type CreateVersionInput = z.infer<typeof createVersionSchema>;

// ── Pricing · Results (2026-12-25; was Actual, then CML) ─────────────────────

/** The page's URL: a range like every range page, and which plan it is held to; a bad value falls back. */
export const resultsParamsSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
  against: z.enum(PLAN_AGAINST).catch("then"),
});

export const adShareModeSchema = z.object({ mode: z.enum(adShareModeEnum) });
