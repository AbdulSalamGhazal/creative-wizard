"use server";

import { requireAuth } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import {
  resetCanvasPositions as resetPositions,
  saveCanvasBoxFields as saveBoxFields,
  saveCanvasPositions as savePositions,
} from "@/db/queries/canvas-prefs";
import {
  canvasBoxFieldsSchema,
  canvasPositionsSchema,
  canvasResetSchema,
} from "@/validators/canvas";

/**
 * A person's own Canvas (2026-12, Ads list 8.18–8.21). SELF-ONLY — the
 * session user and the active brand are the subject, there is no user id in
 * the input — and NOT audited (an arrangement is a preference). NO
 * `revalidatePath`: what is on screen is already right; the saved spots are
 * for the next visit (one render per action).
 */
type Result = { ok: true } | { ok: false; error: string };

export async function saveCanvasPositions(input: unknown): Promise<Result> {
  const parsed = canvasPositionsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That arrangement couldn't be read." };
  const user = await requireAuth();
  const acct = await getActiveAccountId();
  await savePositions(user.id, acct, parsed.data.level, parsed.data.positions);
  return { ok: true };
}

export async function resetCanvasPositions(input: unknown): Promise<Result> {
  const parsed = canvasResetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That reset couldn't be read." };
  const user = await requireAuth();
  const acct = await getActiveAccountId();
  await resetPositions(user.id, acct, parsed.data.level);
  return { ok: true };
}

export async function saveCanvasBoxFields(input: unknown): Promise<Result> {
  const parsed = canvasBoxFieldsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "That choice couldn't be read." };
  const user = await requireAuth();
  const acct = await getActiveAccountId();
  await saveBoxFields(user.id, acct, parsed.data.fields);
  return { ok: true };
}
