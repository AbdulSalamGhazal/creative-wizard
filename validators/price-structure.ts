import { z } from "zod";
import { versionDataSchema } from "@/price-structure/schema";
import { VERSION_NAME_MAX, VERSION_NOTES_MAX } from "@/price-structure/limits";

/**
 * Inputs of the Price Structure server actions. The document itself is
 * validated by `price-structure/schema.ts` — the one gate shared with the
 * jsonb read-back and the JSON import — so a save, an import and a stored
 * row can never disagree about what a version looks like.
 */
const versionName = z.string().trim().min(1, "Give the version a name.").max(VERSION_NAME_MAX);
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
  /** Empty → the server names it after the source ("{current} (copy)", "Sample data", "Blank", the file). */
  name: z.string().trim().max(VERSION_NAME_MAX).default(""),
  notes: versionNotes,
  from: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("blank") }),
    z.object({ kind: z.literal("sample") }),
    z.object({ kind: z.literal("copy"), id: z.string().uuid() }),
    z.object({
      kind: z.literal("import"),
      /** The parsed JSON document, as uploaded. */
      payload: z.unknown(),
      fileName: z.string().max(255).default(""),
    }),
  ]),
});

export const versionIdSchema = z.object({ id: z.string().uuid() });

export const pollVersionsSchema = z.object({
  known: z.array(z.object({ id: z.string().uuid(), revision: z.number().int().min(0) })).max(500),
});

export type SaveVersionInput = z.infer<typeof saveVersionSchema>;
export type CreateVersionInput = z.infer<typeof createVersionSchema>;

// ── Pricing · Actual (2026-11-27) ───────────────────────────────────────────

/** The Actual page's URL: a range like every range page; a bad value falls back. */
export const actualParamsSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
});

