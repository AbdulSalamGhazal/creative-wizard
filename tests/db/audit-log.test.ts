import { beforeAll, describe, expect, it, vi } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

/** The audit log's filters and what it leaves out until asked (2026-12-25). */
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => ACCOUNT_A),
}));

import { db } from "@/lib/db";
import { auditEvents, users } from "@/db/schema";
import {
  auditActors,
  auditCategoryCounts,
  auditEventsForExport,
  auditPersonCounts,
  auditTotals,
  listAuditEvents,
} from "@/db/queries/audit";
import { resetAndSeed } from "./fixtures";

const USER_ID = "11111111-1111-1111-1111-111111111111"; // seeded by the fixtures
const BOB = "aaaaaaaa-0000-0000-0000-0000000000b0";

beforeAll(async () => {
  await resetAndSeed();
  await db.delete(auditEvents);
  await db.insert(users).values({ id: BOB, email: "bob@test.local", name: "Bob", role: "editor" });
  const line = (label: string, action: string, entityType: string, at: string, actor: string | null, accountId = ACCOUNT_A) => ({
    accountId, action, entityType, entityLabel: label, actorUserId: actor, at: new Date(at), meta: {},
  });
  await db.insert(auditEvents).values([
    line("in", "auth.signin", "auth", "2026-10-01T09:00:00Z", BOB),
    line("out", "auth.signout", "auth", "2026-10-01T09:01:00Z", BOB),
    line("failed", "auth.signin_failed", "auth", "2026-10-01T09:02:00Z", null),
    // 22:30 UTC on the 1st is 01:30 on the 2nd in Riyadh.
    line("50%_off", "creative.update", "creative", "2026-10-01T22:30:00Z", BOB),
    line("50 plain", "creative.update", "creative", "2026-10-03T09:00:00Z", USER_ID),
    line("Other brand", "creative.update", "creative", "2026-10-03T09:00:00Z", USER_ID, ACCOUNT_B),
  ] as (typeof auditEvents.$inferInsert)[]);
});

const labels = async (f: Parameters<typeof listAuditEvents>[0]) =>
  (await listAuditEvents(f)).map((r) => r.entityLabel).sort();

describe("the audit log", () => {
  it("leaves out plain sign-ins and sign-outs, never a failed one, until Sign-ins is chosen", async () => {
    expect(await labels({})).toEqual(["50 plain", "50%_off", "failed"]);
    expect(await labels({ category: "auth" })).toEqual(["failed", "in", "out"]);
    const auth = (await auditCategoryCounts()).find((c) => c.category === "auth");
    expect(auth).toMatchObject({ count: 3, routine: 2 });
  });

  it("narrows by person, by KSA days and by name, taken literally", async () => {
    expect(await labels({ actorUserId: BOB })).toEqual(["50%_off"]);
    expect(await labels({ range: { from: "2026-10-02", to: "2026-10-02" } })).toEqual(["50%_off"]);
    expect(await labels({ range: { from: "2026-10-01", to: "2026-10-01" } })).toEqual(["failed"]);
    expect(await labels({ q: "50%" })).toEqual(["50%_off"]);
    expect(await labels({ q: "PLAIN" })).toEqual(["50 plain"]);
  });

  it("counts people and sign-ins beside the list, sign-ins never in a person's count", async () => {
    const people = await auditPersonCounts();
    expect(people.map((p) => [p.id, p.count]).sort()).toEqual([[USER_ID, 1], [BOB, 1]].sort());
    expect(await auditTotals()).toEqual({ people: 2, signedIn: 1, failed: 1 });
    expect(await auditTotals({ range: { from: "2026-10-02", to: "2026-10-02" } })).toEqual({
      people: 1, signedIn: 0, failed: 0,
    });
    // On Sign-ins, the list shows them, so a person's count does too.
    expect((await auditPersonCounts({ category: "auth" })).map((p) => p.count)).toEqual([2]);
  });

  it("exports the lines the list shows", async () => {
    const out = await auditEventsForExport({ q: "50" });
    expect(out.map((r) => r.entityLabel)).toEqual(["50 plain", "50%_off"]);
  });

  it("offers everyone with a line in this brand's log", async () => {
    expect((await auditActors()).map((a) => a.id).sort()).toEqual([BOB, USER_ID].sort());
  });
});
