import { cache } from "react";
import { and, desc, eq, gte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/lib/db";
import { accounts, auditEvents, psUserState, psVersions, storeProducts, users } from "@/db/schema";
import { parseUsdToSar } from "@/db/queries/fx";
import { parseDeliveryRate } from "@/db/queries/delivery-rate";
import { getActiveAccountId } from "@/lib/tenant";
import { versionDataSchema } from "@/price-structure/schema";
import { FIXED_VAT, type VersionData } from "@/price-structure/engine/types";

/**
 * Price Structure versions — the query layer. Every read injects the active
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
}

export interface VersionRow extends VersionSummary {
  data: VersionData;
}

type RawRow = typeof psVersions.$inferSelect;

interface Names {
  createdByName: string | null;
  updatedByName: string | null;
}
const NO_NAMES: Names = { createdByName: null, updatedByName: null };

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
});

/** What the BRAND decides for every version (2026-12-05) — never the document. */
export interface BrandSettings {
  usdToSar: number;
  deliveryRate: number;
}

/** Store product id → its name today: what a product picked from the Store is called. */
type StoreNames = Readonly<Record<string, string>>;

/**
 * Parse a stored row; null (and a log line) when the document fails the schema.
 * The brand's settings replace the document's on every read (2026-12-05):
 * the USD→SAR rate (`db/queries/fx.ts`) and the delivery rate
 * (`db/queries/delivery-rate.ts`) are set on Configuration → Brands, and VAT
 * is always Saudi 15% with prices including it — so every version, old ones
 * included, computes at what Configuration says, whatever it stored.
 */
function rowOf(r: RawRow, brand: BrandSettings, names: Names = NO_NAMES, store: StoreNames = {}): VersionRow | null {
  const parsed = versionDataSchema.safeParse(r.data);
  if (!parsed.success) {
    console.error(`[price-structure] version ${r.id} has an invalid document:`, parsed.error.issues[0]);
    return null;
  }
  return { ...summaryOf(r, names), data: withStoreNames(withBrandSettings(parsed.data, brand), store) };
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
 * named on Store → Products only), so a rename there reads everywhere at once.
 * A Store product that is gone leaves the name the document kept.
 */
export function withStoreNames(data: VersionData, store: StoreNames): VersionData {
  if (!data.products.some((p) => p.storeProductId && (store[p.storeProductId] ?? p.name) !== p.name)) return data;
  return {
    ...data,
    products: data.products.map((p) => ({ ...p, name: (p.storeProductId && store[p.storeProductId]) || p.name })),
  };
}

const storeNamesOf = (acct: SQL) => sql<StoreNames | null>`(
  SELECT jsonb_object_agg(sp.id, sp.name) FROM ${storeProducts} sp WHERE sp.account_id = ${acct})`;

/** The brand's Store products by id, for a save to name its products with. */
export async function storeProductNames(acct: string): Promise<StoreNames> {
  const rows = await db.select({ id: storeProducts.id, name: storeProducts.name }).from(storeProducts).where(eq(storeProducts.accountId, acct));
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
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
  storeNames: storeNamesOf(sql`${psVersions.accountId}`),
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

/** `psVersions` with its creator's and last saver's names, and the brand's rates. */
function selectWithNames(exec: Exec) {
  return exec
    .select(WITH_NAMES)
    .from(psVersions)
    .innerJoin(accounts, eq(accounts.id, psVersions.accountId))
    .leftJoin(creator, eq(creator.id, psVersions.createdBy))
    .leftJoin(updater, eq(updater.id, psVersions.updatedBy));
}

const namedRowOf = (r: { v: RawRow; rate: string; deliveryRate: string; storeNames: StoreNames | null } & Names) =>
  rowOf(r.v, brandOf(r), r, r.storeNames ?? {});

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
 * The brand's first version, created ONCE even when two tabs ask at the same
 * moment: the transaction takes a brand-wide advisory lock before counting.
 * Returns the existing most-recent version when one already exists.
 */
export async function bootstrapVersion(
  acct: string,
  userId: string,
  make: () => { name: string; notes: string; data: VersionData },
): Promise<{ version: VersionRow; created: boolean }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${acct}))`);
    const existing = await listVersions(acct, tx);
    if (existing[0]) return { version: existing[0], created: false };
    return { version: await insertVersion(tx, acct, userId, make()), created: true };
  });
}

/**
 * Save a version IF the caller's revision is still the live one. Returns the
 * saved row, or null when someone else saved first (the action then fetches
 * the live row and hands it back as a conflict).
 */
export async function updateVersionIfRevision(
  acct: string,
  id: string,
  revision: number,
  patch: { name: string; notes: string; data: VersionData },
  userId: string,
): Promise<VersionRow | null> {
  const [row] = await db
    .update(psVersions)
    .set({
      name: patch.name,
      notes: patch.notes,
      data: patch.data,
      revision: sql`${psVersions.revision} + 1`,
      updatedBy: userId,
      updatedAt: new Date(),
    })
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id), eq(psVersions.revision, revision)))
    .returning();
  if (!row) return null;
  return rowOf(row, await brandSettings(acct));
}

export async function deleteVersion(acct: string, id: string): Promise<boolean> {
  const rows = await db
    .delete(psVersions)
    .where(and(eq(psVersions.accountId, acct), eq(psVersions.id, id)))
    .returning({ id: psVersions.id });
  return rows.length > 0;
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
