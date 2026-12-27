"use server";

import { requirePermission } from "@/lib/auth";
import { AUDIT_EXPORT_CAP, auditEventsForExport, type AuditFeedRow } from "@/db/queries/audit";
import { actionError } from "@/lib/action-error";
import { auditLabel, type AuditEntityType } from "@/lib/audit";
import { AUDIT_CATEGORY_LABEL, auditCategory } from "@/lib/audit-categories";
import { auditTime } from "@/lib/audit-groups";
import { metaSummary } from "@/lib/audit-summary";
import { rowsToCsv, type CsvColumn } from "@/lib/csv-export";
import { isoDate } from "@/lib/format";
import { AUDIT_GATE } from "@/lib/page-gates";
import { auditExportParamsSchema, parseAuditFilters } from "@/validators/audit";

const COLUMNS: CsvColumn<AuditFeedRow>[] = [
  { key: "at", label: "Time (Riyadh)", value: (r) => `${isoDate(r.at)} ${auditTime(r.at)}` },
  { key: "person", label: "Person", value: (r) => r.actor?.name ?? "" },
  { key: "email", label: "Email", value: (r) => r.actor?.email ?? "" },
  { key: "action", label: "Action", value: (r) => auditLabel(r.action) },
  { key: "item", label: "Item", value: (r) => r.entityLabel ?? "" },
  { key: "detail", label: "Detail", value: (r) => metaSummary(r) ?? "" },
  {
    key: "category",
    label: "Category",
    value: (r) => AUDIT_CATEGORY_LABEL[r.entityType as AuditEntityType] ?? r.entityType,
  },
];

/** The log as the page is filtered, every page of it (capped), newest first. */
export async function exportAuditLog(
  input: unknown,
): Promise<{ ok: boolean; csv?: string; truncated?: boolean; error?: string }> {
  try {
    await requirePermission(AUDIT_GATE); // brand scoping happens in the query
    const params = auditExportParamsSchema.parse(input ?? {});
    const { actor, range, q } = parseAuditFilters(params);
    const rows = await auditEventsForExport({
      actorUserId: actor,
      range,
      q,
      category: auditCategory(params.category),
    });
    return {
      ok: true,
      csv: rowsToCsv(rows.slice(0, AUDIT_EXPORT_CAP), COLUMNS),
      truncated: rows.length > AUDIT_EXPORT_CAP,
    };
  } catch (err) {
    return { ok: false, error: actionError(err, "audit_export") };
  }
}
