import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

// The active brand and the signed-in person are knobs (a cookie and a session
// in the app).
let activeAccount = ACCOUNT_A;
let currentUser = "11111111-1111-1111-1111-111111111111";
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => activeAccount),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ id: currentUser })),
  requireAuth: vi.fn(async () => ({ id: currentUser })),
}));

import { db } from "@/lib/db";
import { users } from "@/db/schema";
import { canvasPrefs } from "@/db/queries/canvas-prefs";
import {
  resetCanvasPositions,
  saveCanvasBoxFields,
  saveCanvasPositions,
} from "@/app/actions/canvas";
import { USER, resetAndSeed } from "./fixtures";

/**
 * A person's own Canvas (2026-12, Ads list 8.18–8.21): the network's moved
 * boxes per level, merged on each drop, emptied by Reset, and the box numbers
 * — per person, per brand.
 */
const OTHER_USER = "11111111-1111-1111-1111-1111111111f2";
const AD_SET = "c:44444444-4444-4444-4444-444444444001";
const CREATIVE = "k:33333333-3333-3333-3333-333333333001";
const CAMPAIGN = "p:66666666-6666-6666-6666-666666666001";

beforeEach(async () => {
  await resetAndSeed();
  activeAccount = ACCOUNT_A;
  currentUser = USER;
  await db.insert(users).values({ id: OTHER_USER, email: "other@test.local", name: "Other", role: "admin" });
});

describe("canvas arrangement — saved on drop, per person, brand and level", () => {
  it("starts empty with the default box numbers", async () => {
    expect(await canvasPrefs("adset")).toEqual({ positions: {}, boxFields: ["spend", "status"] });
  });

  it("merges each drop into the level's map, and keeps the levels apart", async () => {
    expect(await saveCanvasPositions({ level: "adset", positions: { [AD_SET]: [10, 20] } })).toEqual({ ok: true });
    await saveCanvasPositions({ level: "adset", positions: { [CREATIVE]: [300, -40.5] } });
    await saveCanvasPositions({ level: "adset", positions: { [AD_SET]: [15, 25] } });
    await saveCanvasPositions({ level: "campaign", positions: { [CAMPAIGN]: [1, 2] } });
    expect((await canvasPrefs("adset")).positions).toEqual({ [AD_SET]: [15, 25], [CREATIVE]: [300, -40.5] });
    expect((await canvasPrefs("campaign")).positions).toEqual({ [CAMPAIGN]: [1, 2] });
  });

  it("Reset empties one level and keeps the other and the box numbers", async () => {
    await saveCanvasPositions({ level: "adset", positions: { [AD_SET]: [10, 20] } });
    await saveCanvasPositions({ level: "campaign", positions: { [CAMPAIGN]: [1, 2] } });
    await saveCanvasBoxFields({ fields: ["roas"] });
    expect(await resetCanvasPositions({ level: "adset" })).toEqual({ ok: true });
    expect(await canvasPrefs("adset")).toEqual({ positions: {}, boxFields: ["roas"] });
    expect((await canvasPrefs("campaign")).positions).toEqual({ [CAMPAIGN]: [1, 2] });
  });

  it("is one person's, in one brand", async () => {
    await saveCanvasPositions({ level: "adset", positions: { [AD_SET]: [10, 20] } });
    await saveCanvasBoxFields({ fields: [] });
    currentUser = OTHER_USER;
    expect(await canvasPrefs("adset")).toEqual({ positions: {}, boxFields: ["spend", "status"] });
    currentUser = USER;
    activeAccount = ACCOUNT_B;
    expect(await canvasPrefs("adset")).toEqual({ positions: {}, boxFields: ["spend", "status"] });
    activeAccount = ACCOUNT_A;
    // An empty choice is a choice, not "never chosen".
    expect((await canvasPrefs("adset")).boxFields).toEqual([]);
  });

  it("refuses what isn't a node spot or a box number", async () => {
    expect((await saveCanvasPositions({ level: "adset", positions: { "x:1": [1, 2] } })).ok).toBe(false);
    expect((await saveCanvasPositions({ level: "adset", positions: {} })).ok).toBe(false);
    expect((await saveCanvasPositions({ level: "adset", positions: { [AD_SET]: [1, Number.NaN] } })).ok).toBe(false);
    expect((await saveCanvasBoxFields({ fields: ["revenue"] })).ok).toBe(false);
    expect(await canvasPrefs("adset")).toEqual({ positions: {}, boxFields: ["spend", "status"] });
  });
});
