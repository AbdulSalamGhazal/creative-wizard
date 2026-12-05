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

import { readFileSync } from "node:fs";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, auditEvents, psVersions } from "@/db/schema";
import { setDeliveryRate, setUsdToSarRate } from "@/app/actions/account";
import { brandUsdToSar } from "@/db/queries/fx";
import { brandDeliveryRate } from "@/db/queries/delivery-rate";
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
  await db.update(accounts).set({ usdToSarRate: "3.7700", deliveryRate: "0.8500" });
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

describe("the brand's ONE delivery rate, and VAT fixed (2026-12-05)", () => {
  it("sets the named brand's rate, leaves the other alone, audits before → after, refuses nonsense", async () => {
    expect(await setDeliveryRate({ id: ACCOUNT_B, rate: 0.8 })).toEqual({ ok: true });
    expect(await brandDeliveryRate(ACCOUNT_B)).toBe(0.8);
    expect(await brandDeliveryRate(ACCOUNT_A)).toBe(0.85);
    const [row] = await db
      .select({ meta: auditEvents.meta })
      .from(auditEvents)
      .where(and(eq(auditEvents.action, "account.delivery_rate_update"), eq(auditEvents.entityId, ACCOUNT_B)));
    expect(row).toMatchObject({ meta: { fromRate: 0.85, toRate: 0.8 } });

    expect(await setDeliveryRate({ id: OTHER_BRAND, rate: 0.8 })).toEqual({ ok: false, error: "Unknown brand" });
    for (const bad of [0, 0.005, 1.01, 80, "abc"]) expect((await setDeliveryRate({ id: ACCOUNT_A, rate: bad })).ok).toBe(false);
    expect(await brandDeliveryRate(ACCOUNT_A)).toBe(0.85);
  });

  it("every Pricing version reads the brand's delivery rate and 15% VAT incl., whatever it stored — on every read path", async () => {
    const blank = blankVersionData();
    const stored = { ...blank, settings: { ...blank.settings, deliveryRate: 0.6, vatRate: 0.05, pricesIncludeVat: false } };
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Old", notes: "", data: stored });
    expect(v.data.settings).toMatchObject({ deliveryRate: 0.85, vatRate: 0.15, pricesIncludeVat: true });

    await setDeliveryRate({ id: ACCOUNT_A, rate: 0.78 });
    expect((await getVersion(ACCOUNT_A, v.id))!.data.settings.deliveryRate).toBe(0.78);
    expect((await listVersions(ACCOUNT_A))[0]!.data.settings.deliveryRate).toBe(0.78);
    const saved = await updateVersionIfRevision(ACCOUNT_A, v.id, v.revision, { name: "Old", notes: "", data: stored }, USER_ID);
    expect(saved!.data.settings).toMatchObject({ deliveryRate: 0.78, vatRate: 0.15, pricesIncludeVat: true });

    await setDeliveryRate({ id: ACCOUNT_B, rate: 0.5 });
    expect((await getVersion(ACCOUNT_A, v.id))!.data.settings.deliveryRate).toBe(0.78);
  });

  it("the deploy backfill takes each brand's most recently OPENED valid version rate, and is idempotent", async () => {
    const blank = blankVersionData();
    const withRate = (deliveryRate: unknown) => ({ ...blank, settings: { ...blank.settings, deliveryRate } });
    const put = async (accountId: string, deliveryRate: unknown, openedAt: string) => {
      const [row] = await db
        .insert(psVersions)
        .values({ accountId, name: "v", data: withRate(deliveryRate), openedAt: new Date(openedAt) })
        .returning({ id: psVersions.id });
      return row!.id;
    };
    // Brand A: older 0.7, newest-opened 0.72, and a newer-still nonsense one that must be skipped.
    await put(ACCOUNT_A, 0.7, "2026-11-01T00:00:00Z");
    await put(ACCOUNT_A, 0.72345, "2026-12-01T00:00:00Z");
    await put(ACCOUNT_A, "abc", "2026-12-03T00:00:00Z");
    await put(ACCOUNT_A, 80, "2026-12-04T00:00:00Z");
    // Brand B: only an out-of-range rate → keeps the default.
    await put(ACCOUNT_B, 1.5, "2026-12-01T00:00:00Z");

    const file = path.join(process.cwd(), "db/migrations/0100_brand_delivery_rate_backfill.sql");
    await db.execute(sql.raw(readFileSync(file, "utf8")));
    expect(await brandDeliveryRate(ACCOUNT_A)).toBe(0.7235);
    expect(await brandDeliveryRate(ACCOUNT_B)).toBe(0.85);
    await db.execute(sql.raw(readFileSync(file, "utf8")));
    expect(await brandDeliveryRate(ACCOUNT_A)).toBe(0.7235);
  });
});
