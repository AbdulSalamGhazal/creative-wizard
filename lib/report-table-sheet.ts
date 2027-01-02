import { PLATFORM_LABEL, type PlatformKey } from "@/lib/palette";
import {
  REPORT_FIGURE_META,
  REPORT_TABLE_BESIDE_LABEL,
  REPORT_TABLE_ROWS_LABEL,
  inReportCurrency,
  isTimeRows,
  type BlockResult,
  type FigureFormat,
  type ReportCurrency,
  type ReportFigure,
  type ReportTableBeside,
  type TableBlock,
  type TableCell,
} from "@/lib/reports";

/**
 * A report's table as a spreadsheet's cells (2026-12-31): the numbers the
 * table prints, as NUMBERS with their format, so they add and sort in Excel.
 * It reads what the report already holds and works nothing new out beyond
 * the differences the table itself shows. No spreadsheet library here: the
 * server action writes the workbook (SheetJS never reaches a client bundle).
 */

export interface SheetCell {
  v: string | number | null;
  /** An Excel number format; absent = text. */
  z?: string;
}

const FORMAT: Record<FigureFormat, string> = {
  money0: "#,##0",
  money: "#,##0.00",
  roas: "0.00",
  int: "#,##0",
  pct: "0.00%",
  share: "0.0%",
  signed: "+0.0%;-0.0%",
};
const isRate = (f: FigureFormat) => f === "pct" || f === "share" || f === "signed";

export function tableSheet(
  block: TableBlock,
  result: Extract<BlockResult, { kind: "table" }>,
  money: { currency: ReportCurrency; rate: number; compared: boolean },
): SheetCell[][] {
  const columns = result.columns.map((col) => {
    const meta = REPORT_FIGURE_META[col.figure];
    const asked = block.columns.find((c) => c.figure === col.figure)?.beside ?? [];
    const shown = meta.unit ? inReportCurrency(0, meta.unit, money.currency, money.rate).unit : null;
    const to = (v: number | null | undefined): number | null =>
      v == null ? null : meta.unit ? inReportCurrency(v, meta.unit, money.currency, money.rate).value : v;
    return {
      figure: col.figure as ReportFigure,
      meta,
      label: shown ? `${meta.label} (${shown})` : meta.label,
      beside: col.closed || col.note ? [] : asked.filter((b) => money.compared || b === "plan" || b === "vs_plan"),
      to,
    };
  });

  const head: SheetCell[] = [{ v: REPORT_TABLE_ROWS_LABEL[block.rows] }];
  for (const col of columns) {
    head.push({ v: col.label });
    for (const b of col.beside) {
      const points = isRate(col.meta.format) && b !== "previous" && b !== "plan";
      head.push({ v: `${col.meta.label} · ${REPORT_TABLE_BESIDE_LABEL[b].toLowerCase()}${points ? ", pts" : ""}` });
    }
  }

  const beside = (col: (typeof columns)[number], b: ReportTableBeside, cell: TableCell): SheetCell => {
    const value = col.to(cell.value);
    const base = col.to(b === "plan" || b === "vs_plan" ? cell.plan : cell.previous);
    const z = FORMAT[col.meta.format];
    if (b === "previous" || b === "plan") return { v: base, z };
    if (value == null || base == null) return { v: null };
    // A rate moves in points; anything else by an amount, or by a share of where it was.
    if (isRate(col.meta.format)) return { v: (value - base) * 100, z: "+0.0;-0.0;0.0" };
    if (b === "change") return { v: value - base, z };
    return base === 0 ? { v: null } : { v: value / base - 1, z: "+0.0%;-0.0%;0.0%" };
  };
  const line = (name: string, cells: TableCell[]): SheetCell[] => {
    const out: SheetCell[] = [{ v: name }];
    columns.forEach((col, i) => {
      const cell = cells[i] ?? { value: null };
      out.push({ v: col.to(cell.value), z: FORMAT[col.meta.format] });
      for (const b of col.beside) out.push(beside(col, b, cell));
    });
    return out;
  };

  const rowName = (row: { key: string; label: string }) => {
    if (isTimeRows(block.rows)) {
      const [from, to] = row.label.split("..");
      return from === to || !to ? (from ?? row.key) : `${from} to ${to}`;
    }
    return block.rows === "platform" ? (PLATFORM_LABEL[row.key as PlatformKey] ?? row.key) : row.label;
  };

  return [
    head,
    ...result.rows.map((row) => line(rowName(row), row.cells)),
    ...(result.total ? [line("Total", result.total)] : []),
  ];
}

/** A file name a disk accepts, from words a person typed. */
export function sheetFileName(report: string, block: string): string {
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const name = [clean(report), clean(block)].filter(Boolean).join(" - ").slice(0, 120);
  return `${name || "Table"}.xlsx`;
}
