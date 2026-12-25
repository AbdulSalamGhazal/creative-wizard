import { z } from "zod";

/** Home's URL: its dates only; a bad value falls back to this month so far. */
export const homeParamsSchema = z.object({
  from: z.string().date().optional().catch(undefined),
  to: z.string().date().optional().catch(undefined),
});
