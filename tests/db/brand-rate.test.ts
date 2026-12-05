import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * ONE USD→SAR rate per brand (2026-12-05, user rule): set on Configuration →
 * Brands, read by Budget, every Pricing version (whatever it stored), SAR ad
 * uploads and the MCP. Through the REAL action and query layer.
 */
const USER_ID = "11111111-1111-1111-1111-111111111111"; // seeded by the fixtures
let activeAccount = ACCOUNT_A;
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => activeAccount),
  getActiveAccount: vi.fn(),
  // The membership check: this person may see both brands.
  listAccounts: vi.fn(async () => [{ id: ACCOUNT_A }, { id: ACCOUNT_B }]),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/auth")>();
  const actor = { id: "11111111-1111-1111-1111-111111111111", role: "admin" as const };
  return {
    ...orig,
    auth: vi.fn(async () => actor),
    requireAuth: vi.fn(async () => actor),
    requirePermission: vi.fn(async () => actor),
  };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, auditEvents, psVersions } from "@/db/schema";
import { setUsdToSarRate } from "@/app/actions/account";
import { brandUsdToSar } from "@/db/queries/fx";
import { getUsdToSarRate } from "@/db/queries/budget";
import { getVersion, insertVersion, listVersions, updateVersionIfRevision } from "@/db/queries/price-structure";
import { blankVersionData } from "@/price-structure/engine/sample";
import { resetAndSeed } from "./fixtures";

const OTHER_BRAND = "99999999-9999-4999-8999-999999999999";

beforeAll(async () => {
  await resetAndSeed();
});

beforeEach(async () => {
  activeAccount = ACCOUNT_A;
  await db.delete(psVersions);
  await db.update(accounts).set({ usdToSarRate: "3.7700" });
});

describe("setUsdToSarRate (Configuration → Brands)", () => {
  it("sets the named brand's rate, leaves the other alone, and audits before → after", async () => {
    expect(await setUsdToSarRate({ id: ACCOUNT_B, rate: 3.75 })).toEqual({ ok: true });
    expect(await brandUsdToSar(ACCOUNT_B)).toBe(3.75);
    expect(await brandUsdToSar(ACCOUNT_A)).toBe(3.77);
    const [row] = await db
      .select({ meta: auditEvents.meta, accountId: auditEvents.accountId })
      .from(auditEvents)
      .where(and(eq(auditEvents.action, "account.rate_update"), eq(auditEvents.entityId, ACCOUNT_B)));
    expect(row).toMatchObject({ accountId: ACCOUNT_B, meta: { fromRate: 3.77, toRate: 3.75 } });
  });

  it("refuses a brand the person can't see, and a rate that isn't a real positive number up to 100", async () => {
    expect(await setUsdToSarRate({ id: OTHER_BRAND, rate: 3.75 })).toEqual({ ok: false, error: "Unknown brand" });
    expect((await setUsdToSarRate({ id: ACCOUNT_A, rate: 0 })).ok).toBe(false);
    expect((await setUsdToSarRate({ id: ACCOUNT_A, rate: 101 })).ok).toBe(false);
    expect((await setUsdToSarRate({ id: ACCOUNT_A, rate: "abc" })).ok).toBe(false);
    expect(await brandUsdToSar(ACCOUNT_A)).toBe(3.77);
  });
});

describe("every module reads the one rate", () => {
  it("Budget reads it", async () => {
    await setUsdToSarRate({ id: ACCOUNT_A, rate: 3.76 });
    expect(await getUsdToSarRate()).toBe(3.76);
  });

  it("every Pricing version reads the BRAND's rate, whatever it stored — on every read path", async () => {
    const stored = { ...blankVersionData(), settings: { ...blankVersionData().settings, usdToSar: 3.75 } };
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Old", notes: "", data: stored });
    expect(v.data.settings.usdToSar).toBe(3.77);

    await setUsdToSarRate({ id: ACCOUNT_A, rate: 3.8 });
    expect((await getVersion(ACCOUNT_A, v.id))!.data.settings.usdToSar).toBe(3.8);
    expect((await listVersions(ACCOUNT_A))[0]!.data.settings.usdToSar).toBe(3.8);
    const saved = await updateVersionIfRevision(ACCOUNT_A, v.id, v.revision, { name: "Old", notes: "", data: stored }, USER_ID);
    expect(saved!.data.settings.usdToSar).toBe(3.8);

    // Another brand's rate never reaches this brand's versions.
    await setUsdToSarRate({ id: ACCOUNT_B, rate: 3.5 });
    expect((await getVersion(ACCOUNT_A, v.id))!.data.settings.usdToSar).toBe(3.8);
  });
});
