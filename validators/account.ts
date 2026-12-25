import { z } from "zod";
import { brandColorEnum } from "@/lib/enums";

export const setActiveAccountSchema = z.object({
  accountId: z.string().uuid(),
});

export const createAccountSchema = z.object({
  name: z.string().trim().min(1, "Brand name is required").max(120, "Too long"),
  /** Start from this brand's settings; null = empty. */
  from: z.string().uuid().nullish(),
});

/** Deleting a brand: the name is typed again, and checked again here. */
export const deleteAccountSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1),
});

export const renameAccountSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1, "Brand name is required").max(120, "Too long"),
});

export const setStatusWindowSchema = z.object({
  id: z.string().uuid(),
  // "Active" window in hours. 1h–720h (30d); daily-grain data rounds to days.
  hours: z.coerce
    .number()
    .int("Whole hours only")
    .min(1, "At least 1 hour")
    .max(720, "At most 720 hours (30 days)"),
});

/**
 * The brand's ONE USD→SAR rate (Admin → Brands, 2026-12-05):
 * a real positive number, capped at 100 (fat-finger guard). It is stored at
 * four decimals, so anything that rounds to 0 there is refused — a stored 0
 * would silently read as the 3.77 default (audit, 2026-12-05).
 */
export const setUsdToSarRateSchema = z.object({
  id: z.string().uuid(),
  rate: z.coerce
    .number({ message: "Enter a number" })
    .finite("Enter a number")
    .gt(0, "The rate must be greater than 0")
    .max(100, "The rate must be at most 100")
    .refine((v) => Math.round(v * 10_000) > 0, "The rate must be at least 0.0001"),
});

/**
 * The brand's ONE delivery rate (Admin → Brands, 2026-12-05): the
 * share of placed orders that end delivered, as a fraction 0.01–1 (the
 * control sends the percent ÷ 100).
 */
export const setDeliveryRateSchema = z.object({
  id: z.string().uuid(),
  rate: z.coerce
    .number({ message: "Enter a number" })
    .finite("Enter a number")
    .min(0.01, "The delivery rate must be at least 1%")
    .max(1, "The delivery rate must be at most 100%"),
});

/** A brand's swatch (Admin → Brands, 2026-11). */
export const setBrandColorSchema = z.object({
  id: z.string().uuid(),
  color: z.enum(brandColorEnum),
});

/** Which brand's logo to remove; also the upload route's `accountId` field. */
export const brandTargetSchema = z.object({ id: z.string().uuid() });
