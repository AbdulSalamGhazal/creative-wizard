import { z } from "zod";
import { totalsTo100 } from "@/price-structure/actual/ad-shares";
import { platformEnum, storeFieldTypeEnum } from "@/lib/enums";
import { SORT_DIRS, csvEnum, csvList } from "@/validators/shared";
import { ORDER_STAGES } from "@/store/order-status";
import { CHANNEL_DESTINATIONS, UNMAPPED_CHANNEL } from "@/store/channels";
import { UNATTRIBUTED } from "@/store/sources";

/**
 * URL filters for the Store orders table — range, search (order + customer,
 * 2026-11-27), the status tab and the Filters dialog's lists.
 * A malformed or impossible date is DROPPED (the saved range then applies),
 * never a thrown parse: `?from=abc` used to error the whole page (2026-10-31).
 */
export const storeOrdersFiltersSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
  q: z
    .string()
    .optional()
    .transform((s) => (s && s.trim() ? s.trim() : undefined)),
  page: z.coerce.number().int().min(1).catch(1),
  /** Any column of the table (2026-12-07): a core key, a built-in `_` column
   *  or a custom field's key. Only the shape is checked — the query resolves
   *  it against the brand's own fields and falls back to the date. */
  sort: z
    .string()
    .regex(/^[a-z0-9_]{1,64}$/)
    .catch("order_date"),
  dir: z.enum(SORT_DIRS).catch("desc"),
  /** The status tab (2026-11-27); absent = All. An unknown stage reads as All. */
  stage: z.enum(ORDER_STAGES).optional().catch(undefined),
  /** Filters (2026-11-27). Free values (a payment slug, a SKU, a coupon) are
   *  matched exactly, so an unknown one simply matches nothing. */
  payments: csvList(),
  paymentTypes: csvList(),
  /** Raw `utm_source` values, or the `NO_SOURCE` sentinel (2026-12-07) — the
   *  values themselves, not their mapped platform, so the list is open. */
  utmSources: csvList(),
  channels: csvEnum([...CHANNEL_DESTINATIONS, UNMAPPED_CHANNEL]),
  /** Product keys (SKU, or the name when Salla sent none). Not `products`:
   *  that remembered key holds the ads pages' product ids. */
  skus: csvList(),
  coupons: csvList(),
  offers: csvList(),
  /** The shipping country as Salla sends it (2026-11-27). */
  countries: csvList(),
});

/**
 * The Orders CSV button's payload: the page's raw URL params, as strings.
 * Only the shape is checked here — `resolveStoreOrderFilters` resolves and
 * parses them exactly as the page does.
 */
export const storeOrdersExportParamsSchema = z
  .record(z.string().max(64), z.string().max(4000))
  .catch({});

/**
 * Filters for the order-cleanup tool (mirror of the ads `cleanupFiltersSchema`).
 * All present filters combine with AND; at least one must be set — the tool
 * refuses to match "everything" by accident. `orderIds` accepts an exact id or a
 * comma-separated list (already split into an array by the client).
 */
export const storeCleanupFiltersSchema = z
  .object({
    // Real dates, not just the shape — `2026-02-30` reached Postgres (22008).
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    batchId: z.string().uuid().optional(),
    orderIds: z.array(z.string().trim().min(1)).default([]),
  })
  .refine(
    (f) => (!!f.from && !!f.to) || !!f.batchId || f.orderIds.length > 0,
    { message: "Select at least one filter before previewing or deleting." },
  );

/** The previewed order count a delete must match (W1-7). */
export const storeCleanupExpectedSchema = z.object({
  expectedRows: z
    .number({ required_error: "Preview the impact before deleting." })
    .int()
    .min(1),
});

/**
 * Assign a raw source value: one of the 4 platforms, "none" ("not an ad
 * platform" → a row with platform NULL), or "unset" (delete the row → unmapped).
 */
export const storeSourceMappingSchema = z.object({
  rawValue: z.string().trim().min(1).max(128),
  assignment: z.enum([...platformEnum, "none", "unset"]),
});

/**
 * Assign a raw CHANNEL value: 'website', 'application', or "unset" (delete the
 * row → the value returns to the Unmapped bucket). Derived from
 * `CHANNEL_DESTINATIONS`, never re-listed.
 */
export const storeChannelMappingSchema = z.object({
  rawValue: z.string().trim().min(1).max(128),
  assignment: z.enum([...CHANNEL_DESTINATIONS, "unset"]),
});

/**
 * Product costs (Store → Product costs). A cost is SAR per unit, ≥ 0, two
 * decimals, from a day (the cost in force for every order on or after it until
 * a later one). The product key is an order line's SKU, or its name.
 */
/** A Store line key (SKU, or name when Salla sent none). */
const storeSku = z.string().trim().min(1).max(500);
/** A product name the user chooses. */
const storeProductName = z.string().trim().min(1, "Name the product").max(200, "Keep the name under 200 characters");

const costTarget = z.union([z.object({ productId: z.string().uuid() }), z.object({ sku: storeSku })]);

/**
 * Costs typed into Store → Products (2026-12-04): each replaces its target's
 * history and applies to every order; null clears it. A pasted column saves
 * as one batch.
 */
export const storeCostsSchema = z.object({
  items: z
    .array(
      z.object({
        target: costTarget,
        unitCost: z
          .string()
          .trim()
          .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter a cost in SAR, like 84 or 84.50")
          .nullable(),
      }),
    )
    .min(1)
    .max(500),
});

/** Store → Products: the list's own edits (2026-12-02). */
export const storeProductCreateSchema = z.object({ name: storeProductName, skus: z.array(storeSku).max(500).default([]) });
export const storeProductRenameSchema = z.object({ id: z.string().uuid(), name: storeProductName });
/** Move SKUs into a product (by id, or a new one by name), or back to Unassigned (`to: null`). */
export const storeSkuMoveSchema = z.object({
  skus: z.array(storeSku).min(1).max(500),
  to: z.union([z.object({ productId: z.string().uuid() }), z.object({ newName: storeProductName }), z.null()]),
});
export const storeSkuConfirmSchema = z.object({ skus: z.array(storeSku).min(1).max(500) });
export const storeProductMergeSchema = z
  .object({ fromId: z.string().uuid(), intoId: z.string().uuid() })
  .refine((v) => v.fromId !== v.intoId, "Choose another product to merge into");
export const storeProductDeleteSchema = z.object({ id: z.string().uuid() });
/** A store product's "Plan product": the Pricing product it counts toward (null clears it). */
export const storePlanProductSchema = z.object({
  storeProductId: z.string().uuid(),
  planProductId: z.string().min(1).max(200).nullable(),
});

/** A store product's "Ads from": the Library products whose spend belongs to it (replaces the list). */
export const storeAdLinksSchema = z.object({
  storeProductId: z.string().uuid(),
  libraryProductIds: z.array(z.string().uuid()).max(200),
});
/**
 * Who shares one advertised (Library) product's spend (2026-12-24, Ad costs):
 * by revenue (no percentages), or by typed percentages adding to 100. No
 * parts = the spend belongs to no product.
 */
export const storeAdSharingSchema = z
  .object({
    libraryProductId: z.string().uuid(),
    by: z.enum(["revenue", "percent"]),
    parts: z.array(z.object({ storeProductId: z.string().uuid(), pct: z.number().finite().min(0).max(100).nullable() })).max(100),
  })
  .refine((v) => new Set(v.parts.map((p) => p.storeProductId)).size === v.parts.length, "A product is in the list twice")
  .refine((v) => v.by === "revenue" || v.parts.every((p) => p.pct !== null), "Give every product a percentage")
  .refine((v) => v.by === "revenue" || v.parts.length === 0 || totalsTo100(v.parts.map((p) => p.pct ?? 0)), "The percentages must add up to 100%");
/** The Products sheet, pasted (text) — an uploaded file arrives as FormData. */
export const storeProductSheetTextSchema = z.object({ text: z.string().min(1, "Paste some rows first").max(2_000_000) });

/**
 * URL filters for Store Insights — the date range, the two mapped-bucket
 * filters, and the analyzed dimension. `by` is validated against the DERIVED
 * dimension list on the page (a field can be deleted), so it is a plain string
 * here; the csv helpers keep the two bucket lists tied to their vocabularies.
 */
export const storeInsightsFiltersSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
  by: z
    .string()
    .max(64)
    .optional()
    .transform((s) => (s && s.trim() ? s.trim() : undefined)),
  /** Platform buckets: the four platforms, or the Unattributed sentinel. */
  platforms: csvEnum([...platformEnum, UNATTRIBUTED]),
  /** Channel buckets: Website / Application, or the Unmapped sentinel. */
  channels: csvEnum([...CHANNEL_DESTINATIONS, UNMAPPED_CHANNEL]),
  /**
   * `?compare=1` — set the range against the previous window of the same
   * length (user decision 2026-11-27: a toggle, OFF by default, not
   * remembered). Anything else reads as off.
   */
  compare: z
    .string()
    .optional()
    .transform((s) => s === "1"),
});

/** One order row's id — the order panel asking for its customer's other orders. */
export const storeOrderRowIdSchema = z.string().uuid();

/** URL filters for the Attribution page — date range only. */
export const attributionFiltersSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
});

/**
 * Custom order fields (`app/actions/store-field.ts`). Moved here verbatim
 * 2026-11-19 — the same checks and messages.
 */
export const storeFieldHeadersSchema = z.array(z.string().trim().min(1).max(255)).max(20);

export const storeFieldCreateSchema = z.object({
  label: z.string().trim().min(1, "Label is required.").max(64),
  type: z.enum(storeFieldTypeEnum),
  required: z.boolean().default(false),
  headers: storeFieldHeadersSchema.default([]),
});

export const storeFieldUpdateSchema = z.object({
  id: z.string().uuid(),
  label: z.string().trim().min(1).max(64).optional(),
  required: z.boolean().optional(),
  headers: storeFieldHeadersSchema.optional(),
});
