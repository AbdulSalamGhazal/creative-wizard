import { z } from "zod";
import { isTableKey } from "@/lib/table-columns";
import { isPersistableFilterKey, type FilterPrefEntry } from "@/lib/filter-keys";

// The zod-free half — a CLIENT module imports it from `lib/filter-keys`.
export * from "@/lib/filter-keys";

/** One key's remembered value. An EMPTY `values` means "delete this row". */
export const filterPrefEntrySchema: z.ZodType<FilterPrefEntry> = z.object({
  key: z
    .string()
    .min(1)
    .max(32)
    .refine(isPersistableFilterKey, { message: "That filter is never remembered." }),
  values: z.array(z.string().min(1).max(64)).max(50),
});

/** The write-through payload — small by construction (one burst of changes). */
export const filterPrefsSchema = z.object({
  entries: z.array(filterPrefEntrySchema).min(1).max(20),
});

/**
 * A table's remembered columns (2026-10). `tableKey` is checked against the
 * REGISTRY, so a hand-made request cannot create rows for tables that don't
 * exist; the arrays are capped because a column config is small by nature.
 */
export const tableColumnsSchema = z.object({
  tableKey: z
    .string()
    .min(1)
    .max(48)
    .refine(isTableKey, { message: "Unknown table." }),
  hidden: z.array(z.string().min(1).max(64)).max(100),
  order: z.array(z.string().min(1).max(64)).max(100),
});

/** Reset = delete the row, so the next bare visit starts at the config. */
export const resetTableColumnsSchema = z.object({
  tableKey: z
    .string()
    .min(1)
    .max(48)
    .refine(isTableKey, { message: "Unknown table." }),
});
