import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));

import { getActiveAccountId } from "@/lib/tenant";
import { db } from "@/lib/db";
import { storeOrders, users } from "@/db/schema";
import { customerOtherOrders, writeStoreBatch } from "@/db/queries/store";
import { resetAndSeed } from "./fixtures";

/**
 * The order panel's "same customer" list (Store list 1.13): matched by phone,
 * else by Salla's customer id, never across brands and never the order itself.
 */
const UPLOADER = "dddddddd-0000-0000-0000-0000000000f7";
const setAccount = (id: string) => vi.mocked(getActiveAccountId).mockResolvedValue(id);

const order = (orderId: string, orderDate: string, attributes: Record<string, string>) => ({
  orderId,
  orderDate,
  totalAmount: "100.00",
  attributes,
});
const rowId = async (acct: string, orderId: string) =>
  (
    await db
      .select({ id: storeOrders.id })
      .from(storeOrders)
      .where(and(eq(storeOrders.accountId, acct), eq(storeOrders.orderId, orderId)))
  )[0]!.id;

beforeAll(async () => {
  await resetAndSeed();
  await db.insert(users).values({ id: UPLOADER, email: "cust@store.test", name: "U", role: "editor" });
  const write = (accountId: string, inserts: ReturnType<typeof order>[]) =>
    writeStoreBatch({
      accountId,
      fileName: "customers.csv",
      uploadedByUserId: UPLOADER,
      upsert: false,
      inserts,
      updates: [],
    });
  await write(ACCOUNT_A, [
    order("P1", "2026-01-01", { phone: "+966501", order_status: "restored" }),
    order("P2", "2026-03-01", { phone: "+966501", salla_customer_id: "9" }),
    order("P3", "2026-02-01", { phone: "+966501" }),
    order("OTHER", "2026-02-02", { phone: "+966502" }),
    // No phone: the customer id decides, among orders that have no phone either.
    order("C1", "2026-02-03", { salla_customer_id: "9" }),
    order("C2", "2026-02-04", { salla_customer_id: "9", phone: "" }),
    order("N1", "2026-02-05", {}),
    order("N2", "2026-02-06", {}),
  ]);
  await write(ACCOUNT_B, [order("B1", "2026-02-01", { phone: "+966501" })]);
});
beforeEach(() => setAccount(ACCOUNT_A));

describe("customerOtherOrders", () => {
  it("lists the same phone's other orders, newest first, with their status", async () => {
    const res = await customerOtherOrders(await rowId(ACCOUNT_A, "P3"));
    expect(res.orders.map((r) => [r.orderId, r.orderDate, r.totalAmount, r.status])).toEqual([
      ["P2", "2026-03-01", 100, null],
      ["P1", "2026-01-01", 100, "restored"],
    ]);
    expect(res.total).toBe(2);
  });

  it("falls back to Salla's customer id when there is no phone", async () => {
    const res = await customerOtherOrders(await rowId(ACCOUNT_A, "C1"));
    expect(res.orders.map((r) => r.orderId)).toEqual(["C2"]);
  });

  it("two orders with no customer are not the same person", async () => {
    expect(await customerOtherOrders(await rowId(ACCOUNT_A, "N1"))).toEqual({ orders: [], total: 0 });
  });

  it("another brand's order id finds nothing", async () => {
    expect(await customerOtherOrders(await rowId(ACCOUNT_B, "B1"))).toEqual({ orders: [], total: 0 });
    setAccount(ACCOUNT_B);
    expect((await customerOtherOrders(await rowId(ACCOUNT_B, "B1"))).total).toBe(0);
  });
});
