import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/**
 * Admin → Brands (2026-12-25): starting a brand from another, copying column
 * names, what a brand still misses, and deleting one with everything in it.
 */
const USER_ID = "11111111-1111-1111-1111-111111111111"; // seeded by the fixtures
let role: "admin" | "editor" = "admin";
vi.mock("@/lib/tenant", async () => {
  const { db } = await import("@/lib/db");
  const { accounts } = await import("@/db/schema");
  return {
    ACCOUNT_COOKIE: "ccms_account",
    getActiveAccountId: vi.fn(async () => ACCOUNT_A),
    getActiveAccount: vi.fn(),
    listAccounts: vi.fn(async () => db.select().from(accounts)),
    getActiveStatusWindowHours: vi.fn(async () => 24),
  };
});
vi.mock("@/lib/auth", async (importOriginal) => {
  const orig = await importOriginal<typeof import("@/lib/auth")>();
  const actor = async () => ({ id: USER_ID, role, permissions: null, allAccounts: true });
  return { ...orig, auth: vi.fn(actor), requireAuth: vi.fn(actor), requirePermission: vi.fn(actor) };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { and, eq, getTableName, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  accounts,
  auditEvents,
  notificationRoutes,
  performanceRecords,
  platformFieldMappings,
  platformRatingRules,
  ratingRules,
} from "@/db/schema";
import { createAccount, deleteAccount, previewBrandDeletion } from "@/app/actions/account";
import { copyHeaderMappings } from "@/app/actions/platform-mapping";
import { BRAND_TABLES, brandActivity, brandMissingSteps, missingColumnNames } from "@/db/queries/brands";
import { DEFAULT_ROUTED_EVENTS } from "@/lib/notifications";
import { resetAndSeed } from "./fixtures";

const name = (accountId: string, platform: "tiktok" | "snapchat", headerName: string, priority: number) => ({
  accountId,
  platform,
  internalField: "spend" as const,
  headerName,
  priority,
  createdByUserId: USER_ID,
});
const headers = async (acct: string) =>
  (
    await db
      .select({ h: platformFieldMappings.headerName, p: platformFieldMappings.priority })
      .from(platformFieldMappings)
      .where(eq(platformFieldMappings.accountId, acct))
      .orderBy(platformFieldMappings.priority)
  ).map((r) => r.h);

beforeEach(async () => {
  role = "admin";
  await resetAndSeed();
  await db.delete(platformFieldMappings);
  await db.insert(platformFieldMappings).values([
    name(ACCOUNT_A, "tiktok", "Cost", 0),
    name(ACCOUNT_A, "tiktok", "Total cost", 1),
    name(ACCOUNT_B, "tiktok", "cost", 0),
    name(ACCOUNT_B, "tiktok", "Amount", 1),
  ]);
});

describe("deleting a brand", () => {
  it("covers every table that belongs to a brand", async () => {
    const rows = await db.execute<{ table_name: string }>(sql`
      SELECT table_name FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'account_id'`);
    const owned = [...rows].map((r) => r.table_name).sort();
    expect(BRAND_TABLES.map((t) => getTableName(t)).sort()).toEqual(owned);
  });

  it("takes everything of that brand, nothing of another, and leaves one line here", async () => {
    const before = await db.$count(performanceRecords, eq(performanceRecords.accountId, ACCOUNT_A));
    const preview = await previewBrandDeletion({ id: ACCOUNT_B });
    expect(preview).toMatchObject({ ok: true, summary: { creatives: 1, campaigns: 1, adRecords: 1, spend: 777 } });
    const [b] = await db.select().from(accounts).where(eq(accounts.id, ACCOUNT_B));

    expect(await deleteAccount({ id: ACCOUNT_B, name: b!.name })).toEqual({ ok: true });
    expect(await db.$count(accounts, eq(accounts.id, ACCOUNT_B))).toBe(0);
    for (const t of BRAND_TABLES) expect(await db.$count(t, eq(t.accountId, ACCOUNT_B)), getTableName(t)).toBe(0);
    expect(await db.$count(performanceRecords, eq(performanceRecords.accountId, ACCOUNT_A))).toBe(before);
    const [line] = await db.select().from(auditEvents).where(eq(auditEvents.action, "account.delete"));
    expect(line).toMatchObject({ accountId: ACCOUNT_A, entityLabel: b!.name });
  });

  it("refuses a non-admin, the brand you are on, and a name that isn't its name", async () => {
    const [b] = await db.select().from(accounts).where(eq(accounts.id, ACCOUNT_B));
    const [a] = await db.select().from(accounts).where(eq(accounts.id, ACCOUNT_A));
    expect((await deleteAccount({ id: ACCOUNT_B, name: "nope" })).ok).toBe(false);
    expect((await deleteAccount({ id: ACCOUNT_A, name: a!.name })).ok).toBe(false);
    role = "editor";
    expect((await deleteAccount({ id: ACCOUNT_B, name: b!.name })).ok).toBe(false);
    expect((await previewBrandDeletion({ id: ACCOUNT_B })).ok).toBe(false);
    expect(await db.$count(accounts)).toBe(2);
  });
});

describe("a new brand", () => {
  it("starts from another's settings, tells the admins, and misses everything", async () => {
    await db.update(accounts).set({ statusWindowHours: 72, usdToSarRate: "3.8100", deliveryRate: "0.7000" }).where(eq(accounts.id, ACCOUNT_A));
    await db.delete(ratingRules).where(eq(ratingRules.accountId, ACCOUNT_A));
    await db.insert(ratingRules).values({ accountId: ACCOUNT_A, minSpend: "300", goodRoas: "3", decentRoas: "2", updatedByUserId: USER_ID });
    const res = await createAccount({ name: "Third", from: ACCOUNT_A });
    expect(res.ok).toBe(true);
    const id = res.id!;
    const [row] = await db.select().from(accounts).where(eq(accounts.id, id));
    expect(row).toMatchObject({ statusWindowHours: 72, usdToSarRate: "3.8100", deliveryRate: "0.7000" });
    expect(await headers(id)).toEqual(["Cost", "Total cost"]);
    expect(await db.$count(ratingRules, eq(ratingRules.accountId, id))).toBe(1);
    expect(await db.$count(platformRatingRules, eq(platformRatingRules.accountId, id))).toBe(
      await db.$count(platformRatingRules, eq(platformRatingRules.accountId, ACCOUNT_A)),
    );
    expect(await db.$count(notificationRoutes, and(eq(notificationRoutes.accountId, id), eq(notificationRoutes.userId, USER_ID)))).toBe(DEFAULT_ROUTED_EVENTS.length);
    expect(await db.$count(performanceRecords, eq(performanceRecords.accountId, id))).toBe(0);
    expect(await brandMissingSteps(id)).toEqual(["orders", "product", "costs", "ads", "budget"]);
    expect((await brandActivity([id])).get(id)).toEqual({ salla: false, sallaFailed: false, lastOrderAt: null, lastAdsUploadAt: null });
  });

  it("starts empty when no brand is named, and refuses an unknown one", async () => {
    const res = await createAccount({ name: "Fourth" });
    expect(await headers(res.id!)).toEqual([]);
    expect(await createAccount({ name: "Fifth", from: "99999999-9999-4999-8999-999999999999" })).toEqual({ ok: false, error: "Unknown brand" });
  });

  it("a brand with ads and a product no longer misses them", async () => {
    const missing = await brandMissingSteps(ACCOUNT_A);
    expect(missing).not.toContain("ads");
    expect(missing).not.toContain("product");
  });
});

describe("copying column names", () => {
  it("adds only the names this brand doesn't have, after its own", async () => {
    expect(await missingColumnNames(ACCOUNT_A, [ACCOUNT_B])).toEqual(new Map([[ACCOUNT_B, 1]]));
    expect(await copyHeaderMappings(ACCOUNT_B)).toEqual({ ok: true, added: 1 });
    expect(await headers(ACCOUNT_A)).toEqual(["Cost", "Total cost", "Amount"]);
    expect(await headers(ACCOUNT_B)).toEqual(["cost", "Amount"]);
    expect(await copyHeaderMappings(ACCOUNT_B)).toEqual({ ok: true, added: 0 });
    expect((await copyHeaderMappings(ACCOUNT_A)).ok).toBe(false);
  });
});
