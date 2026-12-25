import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { ACCOUNT_A, ACCOUNT_B } from "./config";

let activeAccount = ACCOUNT_A;
const USER_ID = "11111111-1111-1111-1111-111111111111";
/** The member's grants: "all" (an admin) or an explicit set. */
let grants: "all" | Set<string> = "all";
vi.mock("@/lib/tenant", () => ({
  ACCOUNT_COOKIE: "ccms_account",
  getActiveAccountId: vi.fn(async () => activeAccount),
  getActiveAccount: vi.fn(),
  listAccounts: vi.fn(async () => []),
  getActiveStatusWindowHours: vi.fn(async () => 24),
}));
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({ id: USER_ID, role: "admin" })),
  requireAuth: vi.fn(async () => ({ id: USER_ID, role: "admin" })),
  auth: vi.fn(async () => ({ id: USER_ID, role: "admin" })),
  can: vi.fn((_user: unknown, perm: string) => grants === "all" || grants.has(perm)),
}));

import { db } from "@/lib/db";
import { auditEvents, psLivePeriods, psTrials, psUserState, psVersions } from "@/db/schema";
import {
  getLastVersionId,
  getVersion,
  insertVersion,
  listTrials,
  listVersions,
  pollVersions,
  touchVersionOpened,
  updateVersionIfRevision,
} from "@/db/queries/price-structure";
import {
  applyToLive,
  bootstrapVersion,
  clearTrial,
  createVersion,
  deleteVersion,
  makeLive,
  openVersion,
  pollVersions as pollVersionsAction,
  saveTrial,
  saveVersion,
} from "@/app/actions/price-structure";
import { blankVersionData, sampleVersionData } from "@/price-structure/engine/sample";
import { resetAndSeed } from "./fixtures";

beforeAll(async () => {
  await resetAndSeed();
});

beforeEach(async () => {
  activeAccount = ACCOUNT_A;
  grants = "all";
  await db.delete(psUserState);
  await db.delete(psLivePeriods);
  await db.delete(psVersions);
});

describe("versions are brand-scoped", () => {
  it("Account B's versions never appear for Account A, and B cannot read A's", async () => {
    const a = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "A", notes: "", data: blankVersionData() });
    await insertVersion(db, ACCOUNT_B, USER_ID, { name: "B", notes: "", data: blankVersionData() });
    expect((await listVersions(ACCOUNT_A)).map((v) => v.name)).toEqual(["A"]);
    expect(await getVersion(ACCOUNT_B, a.id)).toBeNull();
    activeAccount = ACCOUNT_B;
    const res = await deleteVersion({ id: a.id });
    expect(res.ok).toBe(false);
    expect(await getVersion(ACCOUNT_A, a.id)).not.toBeNull();
  });
});

describe("optimistic concurrency", () => {
  it("a save with the live revision goes through and bumps it", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Main", notes: "", data: blankVersionData() });
    expect(v.revision).toBe(1);
    // A version-owned field (settings are the brand's since 2026-12-05).
    const data = { ...v.data, plans: v.data.plans.map((p) => ({ ...p, ordersPerDay: 250 })) };
    const res = await saveVersion({ id: v.id, revision: 1, name: "Main", notes: "n", data });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.revision).toBe(2);
    const row = await getVersion(ACCOUNT_A, v.id);
    expect(row?.data.plans[0]?.ordersPerDay).toBe(250);
    expect(row?.notes).toBe("n");
  });

  it("a save on a stale revision is refused and hands back the live row", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Main", notes: "", data: blankVersionData() });
    const first = await saveVersion({ id: v.id, revision: 1, name: "Tab 1", notes: "", data: v.data });
    expect(first.ok).toBe(true);
    const second = await saveVersion({ id: v.id, revision: 1, name: "Tab 2", notes: "", data: v.data });
    expect(second.ok).toBe(false);
    if (second.ok || !("conflict" in second) || !second.conflict) throw new Error("expected a conflict");
    expect(second.conflict.name).toBe("Tab 1");
    expect(second.conflict.revision).toBe(2);
    // Nothing of Tab 2's reached the row.
    expect((await getVersion(ACCOUNT_A, v.id))?.name).toBe("Tab 1");
  });

  it("a save on a deleted version says so", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Main", notes: "", data: blankVersionData() });
    await db.delete(psVersions).where(eq(psVersions.id, v.id));
    const res = await saveVersion({ id: v.id, revision: 1, name: "Main", notes: "", data: v.data });
    expect(res.ok).toBe(false);
    expect(!res.ok && "gone" in res && res.gone).toBe(true);
  });

  it("the query layer returns null on a stale revision without touching the row", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Main", notes: "", data: blankVersionData() });
    expect(await updateVersionIfRevision(ACCOUNT_A, v.id, 7, { name: "x", notes: "", data: v.data }, USER_ID)).toBeNull();
    expect((await getVersion(ACCOUNT_A, v.id))?.name).toBe("Main");
  });

  it("the document is validated on the way in", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Main", notes: "", data: blankVersionData() });
    const res = await saveVersion({ id: v.id, revision: 1, name: "Main", notes: "", data: { ...v.data, plans: [] } });
    expect(res.ok).toBe(false);
  });
});

describe("bootstrap", () => {
  it("creates an empty, LIVE 'Main' once, and returns the existing version after that", async () => {
    const [first, second] = await Promise.all([bootstrapVersion(), bootstrapVersion()]);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1);
    expect(first.version.id).toBe(second.version.id);
    expect(first.version.name).toBe("Main");
    expect(first.version.liveSince).not.toBeNull();
    expect(first.version.data.products).toEqual([]);
    expect(first.version.data.plans).toHaveLength(1);
    expect(await listVersions(ACCOUNT_A)).toHaveLength(1);
    const third = await bootstrapVersion();
    expect(third.ok && !third.created).toBe(true);
  });
});

describe("last opened", () => {
  it("opening stamps opened_at and remembers the version per user per brand", async () => {
    const v1 = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "One", notes: "", data: blankVersionData() });
    const v2 = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Two", notes: "", data: blankVersionData() });
    expect((await openVersion({ id: v1.id })).ok).toBe(true);
    expect(await getLastVersionId(USER_ID, ACCOUNT_A)).toBe(v1.id);
    expect(await getLastVersionId(USER_ID, ACCOUNT_B)).toBeNull();
    await touchVersionOpened(ACCOUNT_A, USER_ID, v2.id);
    expect(await getLastVersionId(USER_ID, ACCOUNT_A)).toBe(v2.id);
    expect(await db.select().from(psUserState)).toHaveLength(1);
    // Most recently opened first.
    expect((await listVersions(ACCOUNT_A)).map((v) => v.name)).toEqual(["Two", "One"]);
    // A foreign id is refused.
    expect((await openVersion({ id: "00000000-0000-0000-0000-00000000dead" })).ok).toBe(false);
  });

  it("deleting the remembered version clears the pointer (SET NULL)", async () => {
    const v = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "One", notes: "", data: blankVersionData() });
    await touchVersionOpened(ACCOUNT_A, USER_ID, v.id);
    expect((await deleteVersion({ id: v.id })).ok).toBe(true);
    expect(await getLastVersionId(USER_ID, ACCOUNT_A)).toBeNull();
    expect(await listVersions(ACCOUNT_A)).toEqual([]);
  });
});

describe("create", () => {
  it("empty, a copy, and the document on screen", async () => {
    const source = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Base", notes: "", data: sampleVersionData() });
    const copy = await createVersion({ name: "", notes: "", from: { kind: "copy", id: source.id } });
    expect(copy.ok && copy.version.name).toBe("Base (copy)");
    if (!copy.ok) return;
    expect(copy.version.data).toEqual(source.data);
    expect(copy.version.id).not.toBe(source.id);
    expect(copy.version.liveSince).toBeNull();

    const blank = await createVersion({ name: "Ramadan", notes: "x", from: { kind: "blank" } });
    expect(blank.ok && blank.version.name).toBe("Ramadan");

    const doc = { ...source.data, products: source.data.products.slice(0, 2) };
    const saved = await createVersion({ name: "White Friday", notes: "why", from: { kind: "document", data: doc } });
    expect(saved.ok && saved.version.data.products).toHaveLength(2);

    const bad = await createVersion({ name: "", notes: "", from: { kind: "document", data: { nope: 1 } } });
    expect(bad.ok).toBe(false);

    // A copy of another brand's setup is refused.
    activeAccount = ACCOUNT_B;
    expect((await createVersion({ name: "", notes: "", from: { kind: "copy", id: source.id } })).ok).toBe(false);
  });
});

/** An empty brand's live setup, plus a scenario beside it. */
async function liveAndScenario() {
  const boot = await bootstrapVersion();
  if (!boot.ok) throw new Error(boot.error);
  const scenario = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Ramadan", notes: "", data: sampleVersionData() });
  return { live: boot.version, scenario };
}
const at = (v: { id: string; revision: number }) => ({ id: v.id, revision: v.revision });

describe("the live setup (2026-12-25)", () => {
  it("Make live swaps the two and keeps the past; the old live one becomes a scenario", async () => {
    const { live, scenario } = await liveAndScenario();
    const res = await makeLive({ ...at(scenario), replaces: at(live) });
    expect(res.ok && res.version.liveSince).toBeTruthy();
    const all = await listVersions(ACCOUNT_A);
    expect(all.filter((v) => v.liveSince).map((v) => v.id)).toEqual([scenario.id]);
    const periods = await db.select().from(psLivePeriods).where(eq(psLivePeriods.accountId, ACCOUNT_A));
    expect(periods).toHaveLength(2);
    expect(periods.filter((p) => p.endedAt === null).map((p) => p.versionId)).toEqual([scenario.id]);
    // The one it replaced can be deleted now, and its past stays by name.
    expect((await deleteVersion({ id: live.id })).ok).toBe(true);
    const past = await db.select().from(psLivePeriods).where(eq(psLivePeriods.name, "Main"));
    expect(past).toHaveLength(1);
    expect(past[0]!.versionId).toBeNull();
  });

  it("refuses when either setup moved since the preview, and hands back what is there", async () => {
    const { live, scenario } = await liveAndScenario();
    const stale = await makeLive({ id: scenario.id, revision: 9, replaces: at(live) });
    expect(!stale.ok && stale.moved?.length).toBe(2);
    expect((await makeLive({ ...at(scenario), replaces: null })).ok).toBe(false);
    expect((await getVersion(ACCOUNT_A, live.id))!.liveSince).not.toBeNull();
  });

  it("can't be deleted, and an autosave can't write its document", async () => {
    const { live } = await liveAndScenario();
    expect((await deleteVersion({ id: live.id })).ok).toBe(false);
    const data = { ...live.data, plans: live.data.plans.map((p) => ({ ...p, ordersPerDay: 9 })) };
    const save = await saveVersion({ ...at(live), name: live.name, notes: "", data });
    expect(!save.ok && "nowLive" in save && save.nowLive?.id).toBe(live.id);
    // The statement itself refuses too: a scenario made live a moment ago takes no late autosave.
    expect(await updateVersionIfRevision(ACCOUNT_A, live.id, live.revision, { name: "x", notes: "", data }, USER_ID)).toBeNull();
    // Its name and note can change.
    expect((await saveVersion({ ...at(live), name: "December", notes: "n", data: live.data })).ok).toBe(true);
  });

  it("another brand's setup can't go live here", async () => {
    const { live } = await liveAndScenario();
    const foreign = await insertVersion(db, ACCOUNT_B, USER_ID, { name: "B", notes: "", data: blankVersionData() });
    expect((await makeLive({ ...at(foreign), replaces: at(live) })).ok).toBe(false);
    expect((await listVersions(ACCOUNT_B))[0]!.liveSince).toBeNull();
  });
});

describe("the deploy backfill", () => {
  it("gives each brand one live setup — the agreed name, else the last opened — and changes nothing else", async () => {
    const put = async (acct: string, name: string, openedAt: string) => {
      const v = await insertVersion(db, acct, USER_ID, { name, notes: "", data: blankVersionData() });
      await db.update(psVersions).set({ openedAt: new Date(openedAt) }).where(eq(psVersions.id, v.id));
      return v.id;
    };
    const agreed = await put(ACCOUNT_A, "12 Dec to 12 Jan", "2026-12-11T00:00:00Z");
    await put(ACCOUNT_A, "Main", "2026-12-20T00:00:00Z");
    await put(ACCOUNT_B, "Old", "2026-11-01T00:00:00Z");
    const latest = await put(ACCOUNT_B, "Main", "2026-12-01T00:00:00Z");
    const before = await db.select().from(psVersions).orderBy(psVersions.id);
    const file = readFileSync(path.join(process.cwd(), "db/migrations/0112_ps_live_setup_backfill.sql"), "utf8");
    await db.execute(sql.raw(file));
    await db.execute(sql.raw(file));
    const live = await db.select().from(psLivePeriods);
    expect(live.map((l) => l.versionId).sort()).toEqual([agreed, latest].sort());
    expect(live.find((l) => l.versionId === agreed)!.startedAt).toEqual(before.find((v) => v.id === agreed)!.createdAt);
    expect(await db.select().from(psVersions).orderBy(psVersions.id)).toEqual(before);
  });
});

describe("a trial on the live setup (2026-12-25)", () => {
  it("is this member's own, survives the visit, and goes with Undo all", async () => {
    const { live } = await liveAndScenario();
    const data = sampleVersionData();
    expect(await saveTrial({ versionId: live.id, base: live.data, data })).toEqual({ ok: true });
    const mine = await listTrials(ACCOUNT_A, USER_ID);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.data.products).toHaveLength(5);
    expect(await listTrials(ACCOUNT_A, "22222222-2222-2222-2222-222222222222")).toEqual([]);
    expect(await listTrials(ACCOUNT_B, USER_ID)).toEqual([]);
    expect((await getVersion(ACCOUNT_A, live.id))!.data.products).toEqual([]);
    expect(await clearTrial({ id: live.id })).toEqual({ ok: true });
    expect(await listTrials(ACCOUNT_A, USER_ID)).toEqual([]);
  });

  it("Apply to live writes it, drops the trial, records it once and keeps one period for the day", async () => {
    const { live } = await liveAndScenario();
    const data = sampleVersionData();
    await saveTrial({ versionId: live.id, base: live.data, data });
    const res = await applyToLive({ ...at(live), data });
    expect(res.ok && res.version.data.products).toHaveLength(5);
    expect(res.ok && res.version.revision).toBe(live.revision + 1);
    expect(await listTrials(ACCOUNT_A, USER_ID)).toEqual([]);
    const periods = await db.select().from(psLivePeriods).where(eq(psLivePeriods.accountId, ACCOUNT_A));
    expect(periods).toHaveLength(1);
    expect((periods[0]!.data as { products: unknown[] }).products).toHaveLength(5);
    const lines = await db.select().from(auditEvents).where(eq(auditEvents.action, "price_structure.live_apply"));
    expect(lines).toHaveLength(1);
    // Applied on a revision that moved: refused, with the setups as they are.
    const again = await applyToLive({ ...at(live), data });
    expect(!again.ok && again.moved?.length).toBe(2);
  });

  it("changes applied on a later day open a new period, so a past day keeps its prices", async () => {
    const { live } = await liveAndScenario();
    await db.update(psLivePeriods).set({ startedAt: new Date(Date.now() - 3 * 86_400_000) });
    expect((await applyToLive({ ...at(live), data: sampleVersionData() })).ok).toBe(true);
    const periods = await db.select().from(psLivePeriods).orderBy(psLivePeriods.startedAt);
    expect(periods.map((p) => p.endedAt === null)).toEqual([false, true]);
    expect((periods[0]!.data as { products: unknown[] }).products).toHaveLength(0);
  });

  it("refuses a trial on another brand's setup", async () => {
    const foreign = await insertVersion(db, ACCOUNT_B, USER_ID, { name: "B", notes: "", data: blankVersionData() });
    expect((await saveTrial({ versionId: foreign.id, base: foreign.data, data: foreign.data })).ok).toBe(false);
    expect(await db.select().from(psTrials)).toEqual([]);
  });
});

describe("poll", () => {
  it("reports summaries, changed rows and deletions relative to what the client knows", async () => {
    const v1 = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "One", notes: "", data: blankVersionData() });
    const v2 = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "Two", notes: "", data: blankVersionData() });
    await updateVersionIfRevision(ACCOUNT_A, v2.id, 1, { name: "Two!", notes: "", data: v2.data }, USER_ID);
    const out = await pollVersions(ACCOUNT_A, [
      { id: v1.id, revision: 1 },
      { id: v2.id, revision: 1 },
      { id: "00000000-0000-0000-0000-00000000dead", revision: 3 },
    ]);
    expect(out.summaries.map((s) => s.name).sort()).toEqual(["One", "Two!"]);
    expect(out.changed.map((c) => c.id)).toEqual([v2.id]);
    expect(out.deleted).toEqual(["00000000-0000-0000-0000-00000000dead"]);
  });
});

describe("the three grants (2026-11-06; the third is Make live since 2026-12-25)", () => {
  const edited = (d: ReturnType<typeof sampleVersionData>) => ({ ...d, plans: d.plans.map((p) => ({ ...p, ordersPerDay: 250 })) });
  const setup = async () => {
    grants = "all";
    return liveAndScenario();
  };

  it("a viewer opens, polls and bootstraps, but changes nothing", async () => {
    grants = new Set(["open.price_lab"]);
    const boot = await bootstrapVersion();
    expect(boot.ok && boot.created).toBe(true);
    if (!boot.ok) return;
    const live = boot.version;
    expect((await openVersion({ id: live.id })).ok).toBe(true);
    const s = await insertVersion(db, ACCOUNT_A, USER_ID, { name: "S", notes: "", data: sampleVersionData() });
    const save = await saveVersion({ ...at(s), name: s.name, notes: "", data: edited(s.data) });
    expect(!save.ok && save.error).toBe("Missing permission: price_structure.edit");
    expect((await saveVersion({ ...at(live), name: "Renamed", notes: "", data: live.data })).ok).toBe(false);
    expect((await saveTrial({ versionId: live.id, base: live.data, data: live.data })).ok).toBe(false);
    expect((await createVersion({ name: "", notes: "", from: { kind: "blank" } })).ok).toBe(false);
    expect((await deleteVersion({ id: s.id })).ok).toBe(false);
    expect((await makeLive({ ...at(s), replaces: at(live) })).ok).toBe(false);
    expect((await applyToLive({ ...at(live), data: s.data })).ok).toBe(false);
  });

  it("an editor works in scenarios and trials, and never touches the live setup", async () => {
    const { live, scenario } = await setup();
    grants = new Set(["open.price_lab", "price_structure.edit"]);
    expect((await saveVersion({ ...at(scenario), name: "Renamed", notes: "n", data: edited(scenario.data) })).ok).toBe(true);
    expect((await saveTrial({ versionId: live.id, base: live.data, data: scenario.data })).ok).toBe(true);
    const made = await createVersion({ name: "Mine", notes: "", from: { kind: "copy", id: live.id } });
    expect(made.ok && (await deleteVersion({ id: made.version.id })).ok).toBe(true);
    const rename = await saveVersion({ ...at(live), name: "Renamed", notes: "", data: live.data });
    expect(!rename.ok && rename.error).toBe("Missing permission: price_structure.versions");
    const apply = await applyToLive({ ...at(live), data: scenario.data });
    expect(!apply.ok && apply.error).toBe("Missing permission: price_structure.versions");
    expect((await makeLive({ id: scenario.id, revision: 2, replaces: at(live) })).ok).toBe(false);
  });

  it("Make live alone changes the live setup, not a scenario", async () => {
    const { live, scenario } = await setup();
    grants = new Set(["open.price_lab", "price_structure.versions"]);
    const save = await saveVersion({ ...at(scenario), name: scenario.name, notes: "", data: edited(scenario.data) });
    expect(!save.ok && save.error).toBe("Missing permission: price_structure.edit");
    expect((await makeLive({ ...at(scenario), replaces: at(live) })).ok).toBe(true);
  });

  it("no grant at all is refused everywhere", async () => {
    grants = new Set();
    expect((await bootstrapVersion()).ok).toBe(false);
    expect((await pollVersionsAction({ known: [] })).ok).toBe(false);
  });
});
