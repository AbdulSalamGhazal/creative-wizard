"use server";

import { revalidatePath } from "next/cache";
import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { getActiveAccountId } from "@/lib/tenant";
import { can, requirePermission, type SessionUser } from "@/lib/auth";
import { AUDIT_ACTIONS, logAudit, writeAudit } from "@/lib/audit";
import { actionError } from "@/lib/action-error";
import { todayIso } from "@/lib/date-presets";
import { monthDay } from "@/lib/format";
import type { Permission } from "@/lib/permissions";
import {
  REPORT_TEMPLATE_META,
  templateDoc,
  type ReportResults,
} from "@/lib/reports";
import { sheetFileName, tableSheet } from "@/lib/report-table-sheet";
import {
  REPORT_CONFLICT_MESSAGE,
  REPORT_GONE_MESSAGE,
  REPORT_EDIT_REFUSED,
  REPORT_SHARE_REFUSED,
  VERSION_GONE_MESSAGE,
} from "@/lib/report-messages";
import {
  computeReport,
  deleteReportLinkRow,
  deleteReportRow,
  deleteReportVersionRow,
  getReport,
  getReportVersion,
  insertReport,
  insertReportLink,
  insertReportVersion,
  listReportLinks,
  updateReportIfRevision,
  updateReportLinkRow,
  withholdFor,
} from "@/db/queries/reports";
import {
  createReportLinkSchema,
  createReportSchema,
  exportReportTableSchema,
  reportIdSchema,
  reportLinkIdSchema,
  reportVersionIdSchema,
  saveReportSchema,
  saveReportVersionSchema,
  updateReportLinkSchema,
} from "@/validators/reports";

/**
 * Reports — the server actions (docs/decisions/reports.md). Opening the page
 * is `open.reports`; changing a report or saving a version is `reports.edit`;
 * anything about a public link is `reports.share`, its own grant. The server
 * decides each one; the client only disables.
 *
 * `saveReport` (the editor's autosave) does NOT revalidate: the editor holds
 * the report and takes the refreshed numbers from the result. The actions
 * that change what the page lists (a version, a link) do.
 */

async function gate(perm: Permission, refused: string): Promise<SessionUser | string> {
  const user = await requirePermission("open.reports");
  return can(user, perm) ? user : refused;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const endsIn = (days: number | null): Date | null => (days === null ? null : new Date(Date.now() + days * DAY_MS));

export async function createReport(input: unknown): Promise<{ ok: boolean; error?: string; id?: string }> {
  try {
    const me = await gate("reports.edit", REPORT_EDIT_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = createReportSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { template, period } = parsed.data;
    const name = parsed.data.name || REPORT_TEMPLATE_META[template].name;
    const data = { ...templateDoc(template), ...(period ? { period } : {}) };
    const id = await insertReport(db, acct, me.id, { name, data });
    await logAudit({
      action: AUDIT_ACTIONS.REPORT_CREATE,
      entityType: "report",
      entityId: id,
      entityLabel: name,
      actorUserId: me.id,
      meta: { template, blocks: data.blocks.length },
    });
    // The list is the page being left: Back must show the new report.
    revalidatePath("/reports");
    return { ok: true, id };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.create") };
  }
}

export type SaveReportResult =
  | { ok: true; revision: number; results: ReportResults | null }
  | { ok: false; error: string; conflict?: boolean; gone?: boolean };

/** The editor's autosave. A save based on an older revision is refused, never merged. */
export async function saveReport(input: unknown): Promise<SaveReportResult> {
  try {
    const me = await gate("reports.edit", REPORT_EDIT_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = saveReportSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const { id, revision, name, data, refill } = parsed.data;
    const existing = await getReport(acct, id);
    if (!existing) return { ok: false, error: REPORT_GONE_MESSAGE, gone: true };
    const next = await updateReportIfRevision(acct, id, revision, { name, data }, me.id);
    if (next === null) return { ok: false, error: REPORT_CONFLICT_MESSAGE, conflict: true };
    if (existing.name !== name) {
      await logAudit({
        action: AUDIT_ACTIONS.REPORT_RENAME,
        entityType: "report",
        entityId: id,
        entityLabel: name,
        actorUserId: me.id,
        meta: { from: existing.name, to: name },
      });
    }
    const results = refill
      ? await computeReport(data, { brand: acct, today: todayIso(), see: (p) => can(me, p) })
      : null;
    return { ok: true, revision: next, results };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.save") };
  }
}

/** Delete a report with its versions; every public link to it stops. */
export async function deleteReport(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await gate("reports.edit", REPORT_EDIT_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = reportIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const existing = await getReport(acct, parsed.data.id);
    if (!existing) return { ok: false, error: REPORT_GONE_MESSAGE };
    await db.transaction(async (tx) => {
      const links = await listReportLinks(acct, existing.id, tx);
      // The audit row first: it names the report while it still exists.
      await writeAudit(tx, {
        accountId: acct,
        action: AUDIT_ACTIONS.REPORT_DELETE,
        entityType: "report",
        entityId: existing.id,
        entityLabel: existing.name,
        actorUserId: me.id,
        meta: { blocks: existing.data.blocks.length, linksStopped: links.filter((l) => l.state === "on").length },
      });
      await deleteReportRow(tx, acct, existing.id);
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.delete") };
  }
}

/**
 * Save a version: the report AS STORED and every number it produces now,
 * frozen whole. Every block is computed, whoever saves — the app withholds
 * per viewer when the version is read.
 */
export async function saveReportVersion(
  input: unknown,
): Promise<{ ok: boolean; error?: string; versionId?: string; number?: number }> {
  try {
    const me = await gate("reports.edit", REPORT_EDIT_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = saveReportVersionSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const acct = await getActiveAccountId();
    const report = await getReport(acct, parsed.data.reportId);
    if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
    // Computed BEFORE the transaction: the block queries run on the pool.
    const results = await computeReport(report.data, { brand: acct, today: todayIso(), see: "all" });
    const label = parsed.data.label || `${monthDay(results.range.from)} – ${monthDay(results.range.to)}`;
    const saved = await db.transaction(async (tx) => {
      const version = await insertReportVersion(tx, acct, me.id, {
        reportId: report.id,
        label,
        snapshot: { name: report.name, doc: report.data, results },
      });
      await writeAudit(tx, {
        accountId: acct,
        action: AUDIT_ACTIONS.REPORT_VERSION_SAVE,
        entityType: "report",
        entityId: report.id,
        entityLabel: report.name,
        actorUserId: me.id,
        meta: { version: version.number, label, from: results.range.from, to: results.range.to },
      });
      return version;
    });
    revalidatePath(`/reports/${report.id}`);
    return { ok: true, versionId: saved.id, number: saved.number };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.saveVersion") };
  }
}

export async function deleteReportVersion(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await gate("reports.edit", REPORT_EDIT_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = reportVersionIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const { reportId, versionId } = parsed.data;
    const report = await getReport(acct, reportId);
    if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
    const gone = await db.transaction(async (tx) => {
      const links = (await listReportLinks(acct, reportId, tx)).filter((l) => l.versionId === versionId);
      const row = await deleteReportVersionRow(tx, acct, reportId, versionId);
      if (!row) return false;
      await writeAudit(tx, {
        accountId: acct,
        action: AUDIT_ACTIONS.REPORT_VERSION_DELETE,
        entityType: "report",
        entityId: reportId,
        entityLabel: report.name,
        actorUserId: me.id,
        meta: { version: row.number, label: row.label, linksStopped: links.filter((l) => l.state === "on").length },
      });
      return true;
    });
    if (!gone) return { ok: false, error: VERSION_GONE_MESSAGE };
    revalidatePath(`/reports/${reportId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.deleteVersion") };
  }
}

export async function createReportLink(
  input: unknown,
): Promise<{ ok: boolean; error?: string; linkId?: string; token?: string }> {
  try {
    const me = await gate("reports.share", REPORT_SHARE_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = createReportLinkSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const { reportId, versionId, days, hideCml } = parsed.data;
    // The version is re-read under the active brand: a caller-supplied id
    // never reaches the insert unchecked.
    const [report, version] = await Promise.all([getReport(acct, reportId), getReportVersion(acct, reportId, versionId)]);
    if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
    if (!version) return { ok: false, error: VERSION_GONE_MESSAGE };
    const link = await db.transaction(async (tx) => {
      const row = await insertReportLink(tx, acct, me.id, { reportId, versionId, expiresAt: endsIn(days), hideCml });
      await writeAudit(tx, {
        accountId: acct,
        action: AUDIT_ACTIONS.REPORT_LINK_CREATE,
        entityType: "report",
        entityId: reportId,
        entityLabel: report.name,
        actorUserId: me.id,
        meta: { version: version.number, days, hideCml },
      });
      return row;
    });
    revalidatePath(`/reports/${reportId}`);
    return { ok: true, linkId: link.id, token: link.token };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.createLink") };
  }
}

export async function updateReportLink(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await gate("reports.share", REPORT_SHARE_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = updateReportLinkSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const { reportId, linkId, enabled, days, hideCml } = parsed.data;
    const report = await getReport(acct, reportId);
    if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
    const patch = {
      ...(enabled === undefined ? {} : { enabled }),
      ...(days === undefined ? {} : { expiresAt: endsIn(days) }),
      ...(hideCml === undefined ? {} : { hideCml }),
    };
    if (!(await updateReportLinkRow(acct, reportId, linkId, patch))) {
      return { ok: false, error: "That link is gone." };
    }
    await logAudit({
      action: AUDIT_ACTIONS.REPORT_LINK_UPDATE,
      entityType: "report",
      entityId: reportId,
      entityLabel: report.name,
      actorUserId: me.id,
      meta: { enabled, days, hideCml },
    });
    revalidatePath(`/reports/${reportId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.updateLink") };
  }
}

export async function deleteReportLink(input: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const me = await gate("reports.share", REPORT_SHARE_REFUSED);
    if (typeof me === "string") return { ok: false, error: me };
    const parsed = reportLinkIdSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const { reportId, linkId } = parsed.data;
    const report = await getReport(acct, reportId);
    if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
    if (!(await deleteReportLinkRow(acct, reportId, linkId))) return { ok: false, error: "That link is gone." };
    await logAudit({
      action: AUDIT_ACTIONS.REPORT_LINK_DELETE,
      entityType: "report",
      entityId: reportId,
      entityLabel: report.name,
      actorUserId: me.id,
    });
    revalidatePath(`/reports/${reportId}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.deleteLink") };
  }
}

export type ExportReportTableResult = { ok: true; fileName: string; base64: string } | { ok: false; error: string };

/**
 * One table of a report as an Excel file. READ-ONLY: it fills the table
 * exactly as the page does — for the person asking, so a number from a page
 * closed to them is as absent from the file as it is from the screen — and
 * writes nothing. A saved version gives its frozen numbers.
 */
export async function exportReportTable(input: unknown): Promise<ExportReportTableResult> {
  try {
    const me = await requirePermission("open.reports");
    const parsed = exportReportTableSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Invalid input" };
    const acct = await getActiveAccountId();
    const { reportId, versionId, blockId } = parsed.data;
    const see = (p: Permission) => can(me, p);

    let name: string;
    let doc;
    let results: ReportResults;
    if (versionId) {
      const version = await getReportVersion(acct, reportId, versionId);
      if (!version) return { ok: false, error: VERSION_GONE_MESSAGE };
      const snapshot = withholdFor(version.snapshot, see);
      ({ name, doc, results } = snapshot);
    } else {
      const report = await getReport(acct, reportId);
      if (!report) return { ok: false, error: REPORT_GONE_MESSAGE };
      name = report.name;
      // Only the one table is filled: the rest of the report is not asked for.
      doc = { ...report.data, blocks: report.data.blocks.filter((b) => b.id === blockId) };
      results = await computeReport(doc, { brand: acct, today: todayIso(), see });
    }
    const block = doc.blocks.find((b) => b.id === blockId);
    const result = results.blocks[blockId];
    if (!block || block.kind !== "table") return { ok: false, error: "That table is no longer in the report." };
    if (!result || result.kind !== "table") return { ok: false, error: "There is nothing in that table to download." };

    const cells = tableSheet(block, result, { currency: doc.currency, rate: results.rate, compared: results.prev !== null });
    const sheet = XLSX.utils.aoa_to_sheet(
      cells.map((row) => row.map((c) => (c.v === null ? null : c.z ? { v: c.v, t: "n", z: c.z } : { v: c.v, t: "s" }))),
    );
    sheet["!cols"] = (cells[0] ?? []).map((c, i) => ({ wch: Math.min(40, Math.max(i === 0 ? 24 : 12, String(c.v ?? "").length + 2)) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Table");
    return {
      ok: true,
      fileName: sheetFileName(name, block.title),
      base64: XLSX.write(book, { type: "base64", bookType: "xlsx" }) as string,
    };
  } catch (err) {
    return { ok: false, error: actionError(err, "report.exportTable") };
  }
}
