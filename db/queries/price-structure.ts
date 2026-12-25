import { cache } from "react";
import { and, asc, desc, eq, gte, isNotNull, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import {
  accounts,
  auditEvents,
  psLivePeriods,
  psTrials,
  psUserState,
  psVersions,
  storeProductCosts,
  storeProducts,
  users,
} from "@/db/schema";
import { parseUsdToSar } from "@/db/queries/fx";
import { parseDeliveryRate } from "@/db/queries/delivery-rate";
import { getActiveAccountId } from "@/lib/tenant";
import { isolate } from "@/lib/bidi";
import { notifyRoutes } from "@/db/queries/notifications";
import { BUSINESS_TZ, todayIso } from "@/lib/date-presets";
import { versionDataSchema } from "@/price-structure/schema";
import { FIXED_VAT, type VersionData } from "@/price-structure/engine/types";

/**
 * Pricing setups (`ps_versions`: one is live, the rest are scenarios) — the
 * query layer. Every read injects the active
 * brand's `account_id`; every write stamps it. The jsonb document is parsed
 * through the module's Zod schema on the way OUT as well as in: a row the
 * schema rejects is reported and skipped, never handed to the engine.
 */
type Exec = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface VersionSummary {
  id: string;
  name: string;
  notes: string;
  revision: number;
  createdAt: string;
  openedAt: string;
  updatedAt: string;
  /**
   * Who created / last saved it — a PK join off `created_by` / `updated_by`
   * on the reads (null when the person is gone, or on a write's own row,
   * which the caller fills from the session).
   */
  createdByName: string | null;
  updatedByName: string | null;
  /** When this setup last went live, if it is the brand's live one; null for a scenario. */
  liveSince: string | null;
}

export interface VersionRow extends VersionSummary {
  data: VersionData;
}

type RawRow = typeof psVersions.$inferSelect;

interface Names {
  createdByName: string | null;
  updatedByName: string | null;
  liveSince: Date | null;
}
const NO_NAMES: Names = { createdByName: null, updatedByName: null, liveSince: null };

const summaryOf = (
  r: Pick<RawRow, "id" | "name" | "notes" | "revision" | "createdAt" | "openedAt" | "updatedAt">,
  names: Names = NO_NAMES,
): VersionSummary => ({
  id: r.id,
  name: r.name,
  notes: r.notes,
  revision: r.revision,
  createdAt: r.createdAt.toISOString(),
  openedAt: r.openedAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  createdByName: names.createdByName,
  updatedByName: names.updatedByName,
  liveSince: names.liveSince?.toISOString() ?? null,
});

/** What the BRAND decides for every version (2026-12-05) — never the document. */
export interface BrandSettings {
  usdToSar: number;
  deliveryRate: number;
}

/** Store product id → its name and unit cost today: what a product picked from the Store is called and costs. */
export type StoreFacts = Readonly<Record<string, { name: string; cost: number | null }>>;

/**
 * Parse a stored row; null (and a log line) when the document fails the schema.
 * The brand's settings replace the document's on every read (2026-12-05):
 * the USD→SAR rate (`db/queries/fx.ts`) and the delivery rate
 * (`db/queries/delivery-rate.ts`) are set on Admin → Brands, and VAT
 * is always Saudi 15% with prices including it — so every version, old ones
 * included, computes at what Brands says, whatever it stored.
 */
function rowOf(r: RawRow, brand: BrandSettings, names: Names = NO_NAMES, store: StoreFacts = {}): VersionRow | null {
  const parsed = versionDataSchema.safeParse(r.data);
  if (!parsed.success) {
    console.error(`[price-structure] version ${r.id} has an invalid document:`, parsed.error.issues[0]);
    return null;
  }
  return { ...summaryOf(r, names), data: withStoreFacts(withBrandSettings(parsed.data, brand), store) };
}

/**
 * A document with the BRAND's settings in place of its own — what every read
 * returns, and what a save is compared and stored as: a tab opened before the
 * rate changed still sends the old one, which is no edit of the version
 * (audit, 2026-12-05: it refused a rename and logged a "settings" edit).
 */
export function withBrandSettings(data: VersionData, brand: BrandSettings): VersionData {
  return {
    ...data,
    settings: { ...data.settings, ...FIXED_VAT, usdToSar: brand.usdToSar, deliveryRate: brand.deliveryRate },
  };
}

/**
 * Products picked from the Store carry its name (2026-12-24: products are
 * named on Store → Products only) and its unit cost (2026-12-25), so a change
 * there reads everywhere at once. A cost typed in the Lab to test one
 * (`costTyped`) stays; a Store product that is gone, or that has no cost,
 * leaves what the document kept.
 */
export function withStoreFacts(data: VersionData, store: StoreFacts): VersionData {
  return {
    ...data,
    products: data.products.map((p) => {
      const s = p.storeProductId ? store[p.storeProductId] : undefined;
      if (!s) return p;
      return { ...p, name: s.name || p.name, unitCost: p.costTyped || s.cost === null ? p.unitCost : s.cost };
    }),
  };
}

/**
 * A Store product's unit cost today: the cost entered on the product, else the
 * plain average of its SKUs' own costs (a product costed SKU by SKU).
 */
const storeCostToday = (today: string) => sql`COALESCE(
  (SELECT c.unit_cost_sar FROM ${storeProductCosts} c
    WHERE c.store_product_id = sp.id AND c.effective_from <= ${today}
    ORDER BY c.effective_from DESC LIMIT 1),
  (SELECT ROUND(AVG(x.cost), 2) FROM (
    SELECT DISTINCT ON (c.product_key) c.unit_cost_sar AS cost
    FROM store_product_skus k
    JOIN ${storeProductCosts} c ON c.account_id = k.account_id AND c.product_key = k.sku AND c.effective_from <= ${today}
    WHERE k.store_product_id = sp.id
    ORDER BY c.product_key, c.effective_from DESC) x))`;

const storeFactsOf = (acct: SQL) => sql<StoreFacts | null>`(
  SELECT jsonb_object_agg(sp.id, jsonb_build_object('name', sp.name, 'cost', ${storeCostToday(todayIso())}))
  FROM ${storeProducts} sp WHERE sp.account_id = ${acct})`;

/** The brand's Store products by id, for a save to name and cost its products with. */
export async function storeFacts(acct: string): Promise<StoreFacts> {
  const [row] = await db.select({ facts: storeFactsOf(sql`${accounts.id}`) }).from(accounts).where(eq(accounts.id, acct));
  return row?.facts ?? {};
}

/** The Store products a Pricing product is picked from: id, name and unit cost today, by name. */
export async function storeProductChoices(): Promise<Array<{ id: string; name: string; unitCost: number | null }>> {
  const facts = await storeFacts(await getActiveAccountId());
  return Object.entries(facts)
    .map(([id, f]) => ({ id, name: f.name, unitCost: f.cost }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// The two people a version names: PK joins off columns the row already carries;
// the brand's rates ride the same read (a PK join off `account_id`).
const creator = alias(users, "ps_creator");
const updater = alias(users, "ps_updater");
const WITH_NAMES = {
  v: psVersions,
  createdByName: creator.name,
  updatedByName: updater.name,
  rate: accounts.usdToSarRate,
  deliveryRate: accounts.deliveryRate,
  liveSince: psLivePeriods.startedAt,
};

const brandOf = (r: { rate: string | null; deliveryRate: string | null }): BrandSettings => ({
  usdToSar: parseUsdToSar(r.rate),
  deliveryRate: parseDeliveryRate(r.deliveryRate),
});

/** The brand's rates on their own, for a document that comes from no version row. */
export async function brandSettings(acct: string): Promise<BrandSettings> {
  const [brand] = await db
    .select({ rate: accounts.usdToSarRate, deliveryRate: accounts.deliveryRate })
    .from(accounts)
    .where(eq(accounts.id, acct))
    .limit(1);
  return brandOf(brand ?? { rate: null, deliveryRate: null });
}

/** `psVersions` with its creator's and last saver's names, the brand's rates and Store products, and whether it is live. */
function selectWithNames(exec: Exec) {
  return exec
    .select({ ...WITH_NAMES, storeFacts: storeFactsOf(sql`${psVersions.accountId}`) })
    .from(psVersions)
    .innerJoin(accounts, eq(accounts.id, psVersions.accountId))
    .leftJoin(creator, eq(creator.id, psVersions.createdBy))
    .leftJoin(updater, eq(updater.id, psVersions.updatedBy))
    .leftJoin(psLivePeriods, and(eq(psLivePeriods.versionId, psVersions.id), isNull(psLivePeriods.endedAt)));
}

const namedRowOf = (r: { v: RawRow; rate: string; deliveryRate: string; storeFacts: StoreFacts | null } & Names) =>
  rowOf(r.v, brandOf(r), r, r.storeFacts ?? {});

const byOpened = [desc(psVersions.openedAt), desc(psVersions.createdAt)];

/**
 * Every Pricing product the brand's versions hold, by id — a copied version
 * keeps its products' ids, so one id is one product; its name is the most
 * recently opened version's. What "Plan product" on Store → Products offers.
 */
export async function brandPricingProducts(
  acct: string,
  exec: Exec = db,
): Promise<Array<{ id: string; name: string; storeProductId: string | null }>> {
  const out = new Map<string, { id: string; name: string; storeProductId: string | null }>();
  for (const v of await listVersions(acct, exec)) {
    for (const p of v.data.products) {
      if (!out.has(p.id)) out.set(p.id, { id: p.id, name: p.name, storeProductId: p.storeProductId ?? null });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Every version of the active brand, most recently opened first, with its data. */
export async function listVersions(acct?: string, exec: Exec = db): Promise<VersionRow[]> {
  const account = acct ?? (await getActiveAccountId());
  const rows = await selectWithNames(exec)
    .where(eq(psVersions.accountId, account))
    .orderBy(...byOpened);
  return rows.map(namedRowOf).filter((r): r is VersionRow => r !== null);
}

export async function getVersion(acct: string, id: string, exec: Exec = db): Promise<VersionRow | null> {
  const [row] = await selectWithNames(exec).where(
    and(eq(psVersions.accountId, acct), eq(psVersions.id, id)),
  );
  return row ? namedRowOf(row) : null;
}

export async function insertVersion(
  exec: Exec,
  acct: string,
  userId: string,
  input: { name: string; notes: string; data: VersionData },
): Promise<VersionRow> {
  const [row] = await exec
    .insert(psVersions)
    .values({
      accountId: acct,
      name: input.name,
      notes: input.notes,
      data: input.data,
      createdBy: userId,
      updatedBy: userId,
    })
    .returning();
  // Re-read through the SAME executor (a transaction's own connection) for
  // the creator's name — one PK read.
  const parsed = row ? await getVersion(acct, row.id, exec) : null;
  if (!parsed) throw new Error("insertVersion returned no row");
  return parsed;
}

/**
 * The brand's first setup, created ONCE and live from the start, even when
 * two tabs ask at the same moment: the transaction takes a brand-wide advisory
 * lock before counting. A brand that has setups gets its live one back (the
 * most recently opened one goes live if none is).
 */
export async function bootstrapVersion(
  acct: string,
  userId: string,
  make: () => { name: string; notes: string; data: VersionData },
): Promise<{ version: VersionRow; created: boolean }> {
  return db.transaction(async (tx) => {
    await lockBrand(tx, acct);
    const existing = await listVersions(acct, tx);
    const live = existing.find((v) => v.liveSince);
    if (live) return { version: live, created: false };
    const row = existing[0] ?? (await insertVersion(tx, acct, userId, make()));
    await openLivePeriod(tx, acct, userId, row);
    await notifyLiveChanged(tx, acct, userId, row, `${isolate(row.name)} is now the live pricing setup`);
    return { version: (await getVersion(acct, row.id, tx))!, created: existing.length === 0 };
  });
}

/**
 * Save a version IF the caller's revision is still the live one. Returns the
 * saved row, or null when someone else saved first (the action then fetches
 * the stored row and hands it back as a conflict). A LIVE setup's document is
 * never written here — only its name and notes: the `NOT EXISTS` is in the
 * statement, so a scenario made live a moment ago can't take a late autosave.
 */
export async function updateVersionIfRevision(
  acct: string,
  id: string,
  revision: number,
  patch: { name: string; notes: string; data: VersionData },
  userId: string,
  { documentToo }: { documentToo: boolean } = { documentToo: true },
): Promise<VersionRow | null> {
  const notLive = sql`NOT EXISTS (SELECT 1 FROM ${psLivePeriods} lp WHERE lp.version_id = ${psVersions.id} AND lp.ended_at IS NULL)`;
  const [row] = await db
    .update(psVersions)
    .set({
      name: patch.name,
      notes: patch.notes,
      ...(documentToo ? { data: patch.data } : {}),
      revision: sql`${psVersions.revision} + 1`,
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id), eq(psVersions.revision, revision), documentToo ? notLive : undefined))
    .returning();
  return row ? getVersion(acct, id) : null;
}

/** Delete a scenario. False when it is gone — or live: the `NOT EXISTS` is in the statement. */
/** The setups whose plan was ever committed to Budget. */
export async function committedSetups(acct: string): Promise<string[]> {
  const rows = await db
    .select({ id: psVersions.id })
    .from(psVersions)
    .where(and(eq(psVersions.accountId, acct), isNotNull(psVersions.committedAt)));
  return rows.map((r) => r.id);
}

/** Its plan is in Budget now; from here on the Plan page says when the two part. */
export async function markCommitted(exec: Exec, acct: string, id: string): Promise<void> {
  await exec
    .update(psVersions)
    .set({ committedAt: new Date() })
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id)));
}

export async function deleteVersion(acct: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(psVersions)
    .where(
      and(
        eq(psVersions.accountId, acct),
        eq(psVersions.id, id),
        sql`NOT EXISTS (SELECT 1 FROM ${psLivePeriods} lp WHERE lp.version_id = ${psVersions.id} AND lp.ended_at IS NULL)`,
      ),
    )
    .returning({ id: psVersions.id });
  return rows.length > 0;
}

// ── The live setup (2026-12-25) ─────────────────────────────────────────────

const lockBrand = (tx: Exec, acct: string) => tx.execute(sql`select pg_advisory_xact_lock(hashtext(${acct}))`);

/**
 * The setups that were live, oldest first, from the one live on `from` on:
 * each with the document as it was (`open` = still live). One that no longer
 * parses is left out, so its days fall to the one before it.
 */
export async function livePeriods(acct: string, from: string): Promise<Array<{ from: string; name: string; data: VersionData; open: boolean }>> {
  const brand = await brandSettings(acct);
  const day = (at: AnyColumn) => sql<string>`(${at} AT TIME ZONE ${sql.raw(`'${BUSINESS_TZ}'`)})::date::text`;
  const rows = await db
    .select({ from: day(psLivePeriods.startedAt), name: psLivePeriods.name, data: psLivePeriods.data, endedAt: psLivePeriods.endedAt })
    .from(psLivePeriods)
    .where(and(eq(psLivePeriods.accountId, acct), or(isNull(psLivePeriods.endedAt), gte(day(psLivePeriods.endedAt), from))))
    .orderBy(asc(psLivePeriods.startedAt));
  return rows.flatMap((r) => {
    const parsed = versionDataSchema.safeParse(r.data);
    return parsed.success ? [{ from: r.from, name: r.name, data: withBrandSettings(parsed.data, brand), open: r.endedAt === null }] : [];
  });
}

/**
 * Make `row` the brand's live setup as of now: close the open period, open a
 * new one holding the document. Several changes to the SAME live setup in one
 * day (Riyadh) are one period — a day is judged by what it ended with.
 */
async function openLivePeriod(
  tx: Exec,
  acct: string,
  userId: string,
  row: { id: string; name: string; data: VersionData },
): Promise<void> {
  const now = new Date();
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ }).format(d);
  const [open] = await tx
    .select({ id: psLivePeriods.id, versionId: psLivePeriods.versionId, startedAt: psLivePeriods.startedAt })
    .from(psLivePeriods)
    .where(and(eq(psLivePeriods.accountId, acct), isNull(psLivePeriods.endedAt)));
  if (open && open.versionId === row.id && day(open.startedAt) === day(now)) {
    await tx.update(psLivePeriods).set({ name: row.name, data: row.data, setBy: userId }).where(eq(psLivePeriods.id, open.id));
    return;
  }
  if (open) await tx.update(psLivePeriods).set({ endedAt: now }).where(eq(psLivePeriods.id, open.id));
  await tx.insert(psLivePeriods).values({ accountId: acct, versionId: row.id, name: row.name, data: row.data, startedAt: now, setBy: userId });
}

/** Tell whoever the brand routed it to, with the write it describes. */
async function notifyLiveChanged(
  tx: Exec,
  acct: string,
  userId: string,
  setup: { id: string; name: string },
  title: string,
): Promise<void> {
  await notifyRoutes(tx, acct, "pricing.live_changed", {
    title,
    href: `/price-structure/lab?v=${setup.id}`,
    actorUserId: userId,
    entity: { type: "ps_version", id: setup.id },
  });
}

/**
 * "Make live". Null when the setup is gone; "moved" when either setup is no
 * longer the one the preview compared; `was` is the setup it replaces.
 */
export async function makeVersionLive(
  acct: string,
  userId: string,
  { id, revision, replaces }: { id: string; revision: number; replaces: { id: string; revision: number } | null },
): Promise<{ version: VersionRow; was: VersionRow | null } | "moved" | null> {
  return db.transaction(async (tx) => {
    await lockBrand(tx, acct);
    const all = await listVersions(acct, tx);
    const row = all.find((v) => v.id === id);
    if (!row) return null;
    const was = all.find((v) => v.liveSince) ?? null;
    if (was?.id === id) return { version: row, was: null };
    if (row.revision !== revision || was?.id !== replaces?.id || was?.revision !== replaces?.revision) return "moved";
    await openLivePeriod(tx, acct, userId, row);
    return { version: (await getVersion(acct, id, tx))!, was };
  });
}

/**
 * "Apply to live": write a document onto the live setup IF the caller's
 * revision still stands and the setup is still the live one, open its new
 * period, and drop the member's trial — in one transaction. Null = refused.
 */
export async function applyToLive(
  acct: string,
  userId: string,
  id: string,
  revision: number,
  data: VersionData,
): Promise<VersionRow | null> {
  return db.transaction(async (tx) => {
    await lockBrand(tx, acct);
    const before = await getVersion(acct, id, tx);
    if (!before?.liveSince) return null;
    const [row] = await tx
      .update(psVersions)
      .set({ data, revision: sql`${psVersions.revision} + 1`, updatedBy: userId, updatedAt: new Date() })
      .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id), eq(psVersions.revision, revision)))
      .returning({ id: psVersions.id });
    if (!row) return null;
    await openLivePeriod(tx, acct, userId, { id, name: before.name, data });
    await notifyLiveChanged(tx, acct, userId, before, "The live pricing setup was changed");
    await tx.delete(psTrials).where(and(eq(psTrials.userId, userId), eq(psTrials.versionId, id)));
    return getVersion(acct, id, tx);
  });
}

// ── A member's private trials ───────────────────────────────────────────────

export interface TrialRow {
  versionId: string;
  base: VersionData;
  data: VersionData;
}

/** This member's trials in the brand; a stored document the schema rejects is dropped, never shown. */
export async function listTrials(acct: string, userId: string): Promise<TrialRow[]> {
  const [rows, brand, store] = await Promise.all([
    db
      .select({ versionId: psTrials.versionId, base: psTrials.base, data: psTrials.data })
      .from(psTrials)
      .where(and(eq(psTrials.accountId, acct), eq(psTrials.userId, userId))),
    brandSettings(acct),
    storeFacts(acct),
  ]);
  return rows.flatMap((r) => {
    const base = versionDataSchema.safeParse(r.base);
    const data = versionDataSchema.safeParse(r.data);
    if (!base.success || !data.success) return [];
    const read = (d: VersionData) => withStoreFacts(withBrandSettings(d, brand), store);
    return [{ versionId: r.versionId, base: read(base.data), data: read(data.data) }];
  });
}

/** Keep the member's trial on a setup; the setup must be the brand's (tenancy rule 4). */
export async function upsertTrial(acct: string, userId: string, versionId: string, base: VersionData, data: VersionData): Promise<boolean> {
  const [own] = await db.select({ id: psVersions.id }).from(psVersions).where(and(eq(psVersions.accountId, acct), eq(psVersions.id, versionId)));
  if (!own) return false;
  await db
    .insert(psTrials)
    .values({ accountId: acct, userId, versionId, base, data })
    .onConflictDoUpdate({
      target: [psTrials.userId, psTrials.versionId],
      set: { base: sql`excluded.base`, data: sql`excluded.data`, updatedAt: new Date() },
    });
  return true;
}

export async function deleteTrial(acct: string, userId: string, versionId: string): Promise<void> {
  await db.delete(psTrials).where(and(eq(psTrials.accountId, acct), eq(psTrials.userId, userId), eq(psTrials.versionId, versionId)));
}

/** Stamp `opened_at` and remember the version as this user's last for the brand. */
export async function touchVersionOpened(acct: string, userId: string, id: string): Promise<boolean> {
  const rows = await db
    .update(psVersions)
    .set({ openedAt: new Date() })
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id)))
    .returning({ id: psVersions.id });
  if (rows.length === 0) return false;
  await db
    .insert(psUserState)
    .values({ userId, accountId: acct, lastVersionId: id })
    .onConflictDoUpdate({
      target: [psUserState.userId, psUserState.accountId],
      set: { lastVersionId: sql`excluded.last_version_id`, updatedAt: new Date() },
    });
  return true;
}

/** The version this user opened last for the brand, if it still exists. */
export async function getLastVersionId(userId: string, acct: string): Promise<string | null> {
  const [row] = await db
    .select({ id: psUserState.lastVersionId })
    .from(psUserState)
    .where(and(eq(psUserState.userId, userId), eq(psUserState.accountId, acct)));
  return row?.id ?? null;
}

/**
 * What changed since the client last looked: every version's summary, the
 * full rows whose revision differs from (or is unknown to) the client, and
 * the ids the client knows that no longer exist.
 */
export async function pollVersions(
  acct: string,
  known: ReadonlyArray<{ id: string; revision: number }>,
): Promise<{ summaries: VersionSummary[]; changed: VersionRow[]; deleted: string[] }> {
  const rows = await selectWithNames(db)
    .where(eq(psVersions.accountId, acct))
    .orderBy(...byOpened);
  const knownRev = new Map(known.map((k) => [k.id, k.revision]));
  const summaries: VersionSummary[] = [];
  const changed: VersionRow[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    seen.add(r.v.id);
    summaries.push(summaryOf(r.v, r));
    if (knownRev.get(r.v.id) !== r.v.revision) {
      const parsed = namedRowOf(r);
      if (parsed) changed.push(parsed);
    }
  }
  return { summaries, changed, deleted: known.map((k) => k.id).filter((id) => !seen.has(id)) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A version's name for `generateMetadata`, `cache()`-deduped per request and
 * scoped to the active brand. A malformed or foreign id reads as null.
 */
export const versionNameFor = cache(async (id: string | undefined): Promise<string | null> => {
  if (!id || !UUID.test(id)) return null;
  const acct = await getActiveAccountId();
  const [row] = await db
    .select({ name: psVersions.name })
    .from(psVersions)
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id)));
  return row?.name ?? null;
});

/**
 * The sections one person's edit lines on one version already name since
 * `since` — their current SITTING (2026-11-07). A save that adds nothing new
 * writes no history line (`newEditSections`). Read through the audit's
 * `(entity_type, entity_id)` index; never inside a transaction.
 */
export async function sittingEditSections(
  acct: string,
  versionId: string,
  userId: string,
  since: Date,
): Promise<string[]> {
  const rows = await db
    .select({ meta: auditEvents.meta })
    .from(auditEvents)
    .where(
      and(
        eq(auditEvents.entityType, "price_structure"),
        eq(auditEvents.entityId, versionId),
        eq(auditEvents.accountId, acct),
        eq(auditEvents.action, "price_structure.version_edit"),
        eq(auditEvents.actorUserId, userId),
        gte(auditEvents.at, since),
      ),
    );
  return rows.flatMap((r) => {
    const sections = (r.meta as { sections?: unknown } | null)?.sections;
    return Array.isArray(sections) ? sections.filter((x): x is string => typeof x === "string") : [];
  });
}
