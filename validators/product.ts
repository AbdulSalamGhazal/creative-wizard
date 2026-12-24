import { z } from "zod";

/**
 * Library products (`app/actions/product.ts`). A product is created and named
 * on Store → Products (2026-12-24); the Library PICKS one: adding takes a
 * Store product, and one from before is told which Store product it is.
 */
export const productAddSchema = z.object({ storeProductId: z.string().uuid() });
export const productPickSchema = z.object({ productId: z.string().uuid(), storeProductId: z.string().uuid() });
