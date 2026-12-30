/**
 * Sentences the Reports actions answer with — in a plain module, because a
 * `"use server"` file may export only async functions and the editor reads
 * some of these too.
 */
export const REPORT_EDIT_REFUSED = "You don't have permission to change reports.";
export const REPORT_SHARE_REFUSED = "You don't have permission to create public links.";
export const REPORT_GONE_MESSAGE = "This report was deleted.";
export const VERSION_GONE_MESSAGE = "That version was deleted.";
export const REPORT_CONFLICT_MESSAGE = "Someone else changed this report. Reload to see their changes.";
