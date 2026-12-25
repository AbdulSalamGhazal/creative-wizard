"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { requireAuth, requirePermission } from "@/lib/auth";
import { AUDIT_ACTIONS, logAudit, writeAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { accounts, userAccounts, storeOrderFields } from "@/db/schema";
import { coreFieldRows, systemRequiredFieldRows } from "@/store/fields";
import { ACCOUNT_COOKIE, getActiveAccountId, listAccounts } from "@/lib/tenant";
import {
  brandDeletionSummary,
  copyBrandSettings,
  deleteBrand,
  routeDefaultsToAdmins,
} from "@/db/queries/brands";
import type { BrandDeletionSummary } from "@/lib/brand-setup";
import {
  createAccountSchema,
  deleteAccountSchema,
  renameAccountSchema,
  setActiveAccountSchema,
  setStatusWindowSchema,
  setUsdToSarRateSchema,
  setDeliveryRateSchema,
  setBrandColorSchema,
  brandTargetSchema,
} from "@/validators/account";
import { writeBrandLogo } from "@/lib/brand-logo-write";
import { sniffImageType } from "@/lib/image-sniff";
import { avatarStore, discardImage, storeImage } from "@/lib/avatar-storage";
import { actionError } from "@/lib/action-error";
import { slugify } from "@/lib/url";
import { isReservedSlug } from "@/lib/brand-path";

const COOKIE_MAX_AGE = 365 * 24 * 60 * 60; // 1 year

export interface ActionResult {
  ok: boolean;
  error?: string;
  id?: string;
}

const existingName = (all: ReadonlyArray<{ id: string; name: string }>, id: string) =>
  all.find((a) => a.id === id)?.name ?? null;
const brandSlug = (name: string): string => slugify(name, "brand", 100);

/**
 * Set the active brand for this user (writes the `ccms_account` cookie). Any
 * signed-in user may switch to any brand. Revalidates everything so all data
 * re-reads under the new account.
 */
export async function setActiveAccount(input: unknown): Promise<ActionResult> {
  try {
    await requireAuth();
    const parsed = setActiveAccountSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid account" };

    const all = await listAccounts();
    if (!all.some((a) => a.id === parsed.data.accountId)) {
      return { ok: false, error: "Unknown brand" };
    }

    const jar = await cookies();
    jar.set({
      name: ACCOUNT_COOKIE,
      value: parsed.data.accountId,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: COOKIE_MAX_AGE,
    });

    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/**
 * Create a new brand (admin). It holds no creatives, products or orders;
 * `from` hands it another brand's settings (column names, rate rules, active
 * window, the two rates). Its admins are told about the defaults from day one.
 */
export async function createAccount(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = createAccountSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid name" };
    }

    const from = parsed.data.from ?? null;
    if (from && !(await listAccounts()).some((a) => a.id === from)) {
      return { ok: false, error: "Unknown brand" };
    }

    // Ensure a unique slug.
    const existing = new Set(
      (await db.select({ slug: accounts.slug }).from(accounts)).map((r) => r.slug),
    );
    const base = brandSlug(parsed.data.name);
    let slug = base;
    let n = 2;
    // A slug is the brand's URL segment (2026-11): it may never be a page
    // name (`/store/…` would be ambiguous) or an existing brand's.
    while (existing.has(slug) || isReservedSlug(slug)) slug = `${base}-${n++}`;

    // A restricted (non-all_accounts) creator would otherwise create a brand
    // they immediately can't see. Grant themselves membership in the same
    // transaction. Admins / all-accounts users already see every brand.
    const restricted = user.role !== "admin" && !user.allAccounts;
    const row = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(accounts)
        .values({ name: parsed.data.name, slug })
        .returning({ id: accounts.id });
      if (restricted && created) {
        await tx
          .insert(userAccounts)
          .values({ userId: user.id, accountId: created.id });
      }
      // Seed the three locked Store core fields for the new brand (existing
      // brands got them in migration 0030). See store/fields.ts.
      if (created) {
        // Five rows: the 3 core identity fields + the 2 system-required
        // attribute fields (utm_source, channel) every account must carry.
        await tx
          .insert(storeOrderFields)
          .values([
            ...coreFieldRows(created.id),
            ...systemRequiredFieldRows(created.id),
          ]);
        await routeDefaultsToAdmins(tx, created.id);
        if (from) await copyBrandSettings(tx, from, created.id, user.id);
      }
      return created;
    });

    // Logged under the admin's CURRENT brand (where they took the action), so
    // it surfaces in the feed they're looking at. The new brand starts empty.
    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_CREATE,
      entityType: "account",
      entityId: row?.id ?? null,
      entityLabel: parsed.data.name,
      actorUserId: user.id,
      meta: { slug, ...(from ? { from: existingName(await listAccounts(), from) } : {}) },
    });

    revalidatePath("/", "layout");
    return { ok: true, id: row?.id };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/** Deleting a brand is an ADMIN's call, whatever else a member may configure. */
const DELETE_REFUSED = "Only an admin can delete a brand.";

/** What goes with a brand — READ-ONLY, for the window that asks. */
export async function previewBrandDeletion(
  input: unknown,
): Promise<{ ok: true; summary: BrandDeletionSummary } | { ok: false; error: string }> {
  try {
    const user = await requireAuth();
    if (user.role !== "admin") return { ok: false, error: DELETE_REFUSED };
    const parsed = brandTargetSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Unknown brand" };
    return { ok: true, summary: await brandDeletionSummary(parsed.data.id) };
  } catch (err) {
    return { ok: false, error: actionError(err, "account.previewDelete") };
  }
}

/**
 * Delete a brand and everything in it (2026-12-25, list 1.12). Admin only,
 * never the brand this tab is on, and the name is typed again. The line it
 * leaves is filed under the brand it was deleted FROM: its own log is gone.
 */
export async function deleteAccount(input: unknown): Promise<ActionResult> {
  try {
    const user = await requireAuth();
    if (user.role !== "admin") return { ok: false, error: DELETE_REFUSED };
    const parsed = deleteAccountSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Unknown brand" };
    const { id } = parsed.data;
    const here = await getActiveAccountId();
    if (id === here) return { ok: false, error: "Open another brand first, then delete this one." };
    const target = (await listAccounts()).find((a) => a.id === id);
    if (!target) return { ok: false, error: "That brand is already gone." };
    if (target.name.trim() !== parsed.data.name) return { ok: false, error: "The name doesn't match." };

    const summary = await brandDeletionSummary(id);
    // One transaction with its log line: a brand never vanishes unrecorded.
    const gone = await db.transaction(async (tx) => {
      const row = await deleteBrand(tx, id);
      if (row) {
        await writeAudit(tx, {
          action: AUDIT_ACTIONS.ACCOUNT_DELETE,
          entityType: "account",
          entityId: id,
          entityLabel: target.name,
          actorUserId: user.id,
          accountId: here,
          meta: { slug: target.slug, ...summary },
        });
      }
      return row;
    });
    if (!gone) return { ok: false, error: "That brand is already gone." };
    if (gone.logoUrl) await discardImage(gone.logoUrl, "brand-logos");
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account.delete") };
  }
}

/** Set a brand's "Active" status window, in hours (admin). */
export async function setStatusWindow(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = setStatusWindowSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid window" };
    }
    // Membership: can only touch a brand you're allowed to see.
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    // Capture the old window + brand name first — this config silently changes
    // how every creative's status is derived for the brand, so the before→after
    // belongs in that brand's audit history.
    const [before] = await db
      .select({ name: accounts.name, hours: accounts.statusWindowHours })
      .from(accounts)
      .where(eq(accounts.id, parsed.data.id))
      .limit(1);

    await db
      .update(accounts)
      .set({ statusWindowHours: parsed.data.hours })
      .where(eq(accounts.id, parsed.data.id));

    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_WINDOW_UPDATE,
      entityType: "account",
      entityId: parsed.data.id,
      entityLabel: before?.name ?? null,
      actorUserId: user.id,
      accountId: parsed.data.id,
      meta: { fromHours: before?.hours ?? null, toHours: parsed.data.hours },
    });

    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/**
 * Set a brand's ONE USD→SAR rate (2026-12-05, user rule: one rate for the
 * whole system, set only here). Budget, every Pricing version, SAR ad uploads
 * and the MCP read it (`db/queries/fx.ts`); a past upload keeps the rate it
 * converted at (its rows are stored in USD).
 */
export async function setUsdToSarRate(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = setUsdToSarRateSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid rate" };
    }
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    const rate = Math.round(parsed.data.rate * 10_000) / 10_000;
    const [before] = await db
      .select({ name: accounts.name, rate: accounts.usdToSarRate })
      .from(accounts)
      .where(eq(accounts.id, parsed.data.id))
      .limit(1);

    await db
      .update(accounts)
      .set({ usdToSarRate: rate.toFixed(4) })
      .where(eq(accounts.id, parsed.data.id));

    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_RATE_UPDATE,
      entityType: "account",
      entityId: parsed.data.id,
      entityLabel: before?.name ?? null,
      actorUserId: user.id,
      accountId: parsed.data.id,
      meta: { fromRate: before?.rate != null ? Number(before.rate) : null, toRate: rate },
    });

    // Every module reads it — Budget, Pricing, uploads — so everything re-reads.
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/**
 * Set a brand's ONE delivery rate (2026-12-05, user rule: out of every Pricing
 * version, into configuration). Pricing's plan model and Pricing · Results read it
 * (`db/queries/delivery-rate.ts`); CML holds each order day's open orders to it.
 */
export async function setDeliveryRate(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = setDeliveryRateSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid delivery rate" };
    }
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    const rate = Math.round(parsed.data.rate * 10_000) / 10_000;
    const [before] = await db
      .select({ name: accounts.name, rate: accounts.deliveryRate })
      .from(accounts)
      .where(eq(accounts.id, parsed.data.id))
      .limit(1);

    await db
      .update(accounts)
      .set({ deliveryRate: rate.toFixed(4) })
      .where(eq(accounts.id, parsed.data.id));

    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_DELIVERY_RATE_UPDATE,
      entityType: "account",
      entityId: parsed.data.id,
      entityLabel: before?.name ?? null,
      actorUserId: user.id,
      accountId: parsed.data.id,
      meta: { fromRate: before?.rate != null ? Number(before.rate) : null, toRate: rate },
    });

    // Every Pricing page reads it, through the module's one nested layout.
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/** Rename a brand (admin). Slug is left unchanged (it's just an internal key). */
export async function renameAccount(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = renameAccountSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    }
    // Membership: can only rename a brand you're allowed to see.
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    const [before] = await db
      .select({ name: accounts.name })
      .from(accounts)
      .where(eq(accounts.id, parsed.data.id))
      .limit(1);

    await db
      .update(accounts)
      .set({ name: parsed.data.name })
      .where(eq(accounts.id, parsed.data.id));

    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_RENAME,
      entityType: "account",
      entityId: parsed.data.id,
      entityLabel: parsed.data.name,
      actorUserId: user.id,
      accountId: parsed.data.id,
      meta: { from: before?.name ?? null, to: parsed.data.name },
    });

    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/**
 * Set a brand's colour swatch (config.brands, 2026-11). Audited under THAT
 * brand, like a rename — the colour is how people tell brands apart.
 */
export async function setBrandColor(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = setBrandColorSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Pick one of the colours" };
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    const [before] = await db
      .select({ name: accounts.name, color: accounts.color })
      .from(accounts)
      .where(eq(accounts.id, parsed.data.id))
      .limit(1);
    if (before?.color === parsed.data.color) return { ok: true };

    await db
      .update(accounts)
      .set({ color: parsed.data.color })
      .where(eq(accounts.id, parsed.data.id));

    await logAudit({
      action: AUDIT_ACTIONS.ACCOUNT_STYLE_UPDATE,
      entityType: "account",
      entityId: parsed.data.id,
      entityLabel: before?.name ?? null,
      actorUserId: user.id,
      accountId: parsed.data.id,
      meta: { fromColor: before?.color ?? null, toColor: parsed.data.color },
    });

    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/** Remove a brand's logo (config.brands) — it falls back to its initial. */
export async function removeBrandLogo(input: unknown): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const parsed = brandTargetSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid brand" };
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === parsed.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    const res = await writeBrandLogo({ accountId: parsed.data.id, url: null, actorUserId: user.id });
    if (!res.ok) return res;
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}

/** A backstop: the browser sends a 128 px WebP of a few KB. */
const LOGO_MAX_BYTES = 512 * 1024;
const LOGO_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

/**
 * Upload a brand's logo (config.brands + membership, both checked BEFORE a
 * byte is stored). FormData: `accountId` and `file` — the browser already
 * fitted it into a transparent 128 px WebP (`fitBrandLogo`). The bytes are
 * verified by content, never by the declared type, because the file is
 * served from a public host. A server action rather than a route (unlike
 * avatars) so it revalidates like every other brand edit: one render, no
 * refresh.
 */
export async function uploadBrandLogo(formData: FormData): Promise<ActionResult> {
  try {
    const user = await requirePermission("config.brands");
    const target = brandTargetSchema.safeParse({ id: formData.get("accountId") });
    if (!target.success) return { ok: false, error: "Invalid brand" };
    const allowed = await listAccounts();
    if (!allowed.some((a) => a.id === target.data.id)) {
      return { ok: false, error: "Unknown brand" };
    }
    if (avatarStore() === null) {
      return { ok: false, error: "Image storage isn't configured (BLOB_READ_WRITE_TOKEN)." };
    }
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, error: "No image provided." };
    if (file.size > LOGO_MAX_BYTES) return { ok: false, error: "Image too large." };
    const sniffed = sniffImageType(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
    if (!sniffed || !LOGO_TYPES.has(sniffed)) {
      return { ok: false, error: "Use a JPG, PNG or WebP image." };
    }

    const url = await storeImage(file, sniffed, target.data.id, "brand-logos");
    const written = await writeBrandLogo({ accountId: target.data.id, url, actorUserId: user.id });
    if (!written.ok) {
      await discardImage(url, "brand-logos");
      return written;
    }
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "account") };
  }
}
