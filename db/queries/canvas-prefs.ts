import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { userCanvasPrefs } from "@/db/schema";
import { auth } from "@/lib/auth";
import { getActiveAccountId } from "@/lib/tenant";
import {
  parseCanvasBoxFields,
  type CanvasBoxField,
  type CanvasLevel,
  type CanvasPositions,
} from "@/lib/canvas";

/**
 * A person's own Canvas (2026-12, Ads list 8.18–8.21): where they moved the
 * network layout's boxes, per level, and which numbers a box shows. SELF-ONLY
 * (the session user, the active brand — never an id from the client) and not
 * audited: an arrangement is a preference, not history.
 */
export interface CanvasPrefs {
  positions: CanvasPositions;
  boxFields: CanvasBoxField[];
}

/** Keep only well-formed [x, y] pairs — the column is jsonb, read defensively. */
function readPositions(raw: unknown): CanvasPositions {
  const out: Record<string, readonly [number, number]> = {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      Array.isArray(v) &&
      v.length === 2 &&
      typeof v[0] === "number" &&
      typeof v[1] === "number" &&
      Number.isFinite(v[0]) &&
      Number.isFinite(v[1])
    ) {
      out[id] = [v[0], v[1]];
    }
  }
  return out;
}

/** The signed-in person's Canvas for the active brand, at one level. */
export async function canvasPrefs(level: CanvasLevel): Promise<CanvasPrefs> {
  const user = await auth();
  if (!user) return { positions: {}, boxFields: parseCanvasBoxFields(null) };
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({
      adset: userCanvasPrefs.adsetPositions,
      campaign: userCanvasPrefs.campaignPositions,
      boxFields: userCanvasPrefs.boxFields,
    })
    .from(userCanvasPrefs)
    .where(and(eq(userCanvasPrefs.userId, user.id), eq(userCanvasPrefs.accountId, acct)))
    .limit(1);
  return {
    positions: readPositions(level === "campaign" ? row?.campaign : row?.adset),
    boxFields: parseCanvasBoxFields(row?.boxFields ?? null),
  };
}

const column = (level: CanvasLevel) =>
  level === "campaign" ? userCanvasPrefs.campaignPositions : userCanvasPrefs.adsetPositions;

/**
 * MERGE the moved boxes into the level's map (jsonb `||`): a drop sends only
 * what moved, and every other saved spot stays.
 */
export async function saveCanvasPositions(
  userId: string,
  accountId: string,
  level: CanvasLevel,
  positions: CanvasPositions,
): Promise<void> {
  const json = JSON.stringify(positions);
  const col = column(level);
  await db
    .insert(userCanvasPrefs)
    .values({
      userId,
      accountId,
      ...(level === "campaign"
        ? { campaignPositions: sql`${json}::jsonb` }
        : { adsetPositions: sql`${json}::jsonb` }),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [userCanvasPrefs.userId, userCanvasPrefs.accountId],
      set: {
        [level === "campaign" ? "campaignPositions" : "adsetPositions"]: sql`${col} || ${json}::jsonb`,
        updatedAt: new Date(),
      },
    });
}

/** Reset: the level's map empties; the other level and the box choice stay. */
export async function resetCanvasPositions(
  userId: string,
  accountId: string,
  level: CanvasLevel,
): Promise<void> {
  await db
    .update(userCanvasPrefs)
    .set(
      level === "campaign"
        ? { campaignPositions: sql`'{}'::jsonb`, updatedAt: new Date() }
        : { adsetPositions: sql`'{}'::jsonb`, updatedAt: new Date() },
    )
    .where(and(eq(userCanvasPrefs.userId, userId), eq(userCanvasPrefs.accountId, accountId)));
}

/** The box numbers — stored as chosen (an empty list is a choice). */
export async function saveCanvasBoxFields(
  userId: string,
  accountId: string,
  fields: readonly CanvasBoxField[],
): Promise<void> {
  await db
    .insert(userCanvasPrefs)
    .values({ userId, accountId, boxFields: [...fields], updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [userCanvasPrefs.userId, userCanvasPrefs.accountId],
      set: { boxFields: [...fields], updatedAt: new Date() },
    });
}
