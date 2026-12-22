"use client";

import { useState, useTransition } from "react";
import { useRouter } from "@/lib/brand-nav";
import { AlertTriangle, CheckCircle2, Download, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/upload/dropzone";
import {
  previewBulkCreatives,
  commitBulkCreatives,
  type BulkPreview,
} from "@/app/actions/creative-bulk";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { useNavTransition } from "@/lib/nav-progress";
import { plural } from "@/lib/format";
import { DownloadCsvButton } from "@/components/ui/download-csv-button";
import { matrixToCsv, rowsToCsv, todayStamp } from "@/lib/csv-export";
import { cn } from "@/lib/utils";
import { panelClass } from "@/components/ui/panel";
import { FUNNEL_STAGES, STAGE_SHORT } from "@/lib/funnel-stages";

interface Props {
  /** Existing product names — shown as a hint and used in the CSV template. */
  products: string[];
}

export function BulkCreativeImport({ products }: Props) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BulkPreview | null>(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [isPending, startTransition] = useTransition();
  // Navigations show the progress bar (W3-6).
  const [, startNav] = useNavTransition();

  const onFile = (f: File | null) => {
    setFile(f);
    setPreview(null);
  };

  const validate = () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    startTransition(async () => {
      const res = await safeAction(() => previewBulkCreatives(fd));
      if (!("rows" in res)) {
        // The call itself failed: keep the file picked, say why.
        toastActionFailure(res, "Couldn't read the file");
        return;
      }
      setPreview(res);
      if (!res.ok) toast.error(res.error ?? "Couldn't read the file");
    });
  };

  const create = () => {
    if (!file || !preview?.allValid) return;
    const fd = new FormData();
    fd.append("file", file);
    // Pinned to the brand the preview ran under — the server refuses a moved one.
    if (preview.brand) fd.append("brand", preview.brand);
    startTransition(async () => {
      const res = await safeAction(() => commitBulkCreatives(fd));
      if (!res.ok) {
        toastActionFailure(res, "Bulk create failed");
        if ("stale" in res && res.stale) return;
        // A race may have invalidated a name — re-validate to show fresh errors.
        const fresh = await safeAction(() => previewBulkCreatives(fd));
        if ("rows" in fresh) setPreview(fresh);
        return;
      }
      toast.success(`Created ${plural(res.created ?? 0, "creative")}`);
      // ONE render: the action doesn't revalidate; the navigation renders the
      // Library fresh (W2-1) — once the router is done with the action.
      await actionSettled();
      startNav(() => router.push("/library"));
    });
  };

  // Flagged rows first (stable by row number), and only them while the
  // "with errors" count is pressed (R-122).
  const shownRows = preview?.ok
    ? [...preview.rows]
        .filter((r) => !(onlyFlagged && preview.errorCount > 0) || !r.ok)
        .sort((a, b) => Number(a.ok) - Number(b.ok) || a.rowNumber - b.rowNumber)
    : [];

  const downloadTemplate = () => {
    const sampleProduct = products[0] ?? "Your Product";
    // Through the shared writer: a product name with a comma stays one cell,
    // and one starting with = + - @ is written as text.
    const csv = matrixToCsv(
      // Stage and notes are optional too (2026-12, Ads list 2.26).
      ["name", "product", "type", "launch_date", "angles", "stages", "notes"],
      [
        ["URJ_VID_100", sampleProduct, "video", "2026-05-01", "launch;ugc", "Awareness", "Hook: before/after"],
        ["URJ_IMG_101", sampleProduct, "image", "", "evergreen", "", ""],
      ],
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "creatives-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Format guidance */}
      <div className={`${panelClass()} space-y-3`}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-sm text-ink">
            <Sparkles className="w-4 h-4 text-brand" />
            Expected columns
          </div>
          <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
            <Download className="w-3.5 h-3.5" />
            Download template
          </Button>
        </div>
        <ul className="text-xs text-ink-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
          <li><span className="font-mono text-ink">name</span> — required, unique</li>
          <li><span className="font-mono text-ink">product</span> — required, must match a product</li>
          <li><span className="font-mono text-ink">type</span> — video / image / slides (default video)</li>
          <li><span className="font-mono text-ink">launch_date</span> — optional (YYYY-MM-DD or DD/MM/YYYY)</li>
          <li><span className="font-mono text-ink">angles</span> — optional, <code>;</code> or <code>,</code> separated</li>
          <li><span className="font-mono text-ink">stages</span> — optional: {FUNNEL_STAGES.map((st) => STAGE_SHORT[st]).join(" / ")} or N/A, <code>;</code> separated</li>
          <li><span className="font-mono text-ink">notes</span> — optional, free text</li>
        </ul>
        {products.length > 0 && (
          <p className="text-[11px] text-ink-3">
            Valid products:{" "}
            <span className="text-ink-2">{products.join(" · ")}</span>
          </p>
        )}
      </div>

      <Dropzone file={file} onFile={onFile} disabled={isPending} />

      <div className="flex items-center gap-3">
        <Button type="button" onClick={validate} disabled={!file || isPending}>
          {isPending && !preview ? "Validating…" : "Validate file"}
        </Button>
        {preview?.ok && (
          <span className="text-xs text-ink-2 tabular-nums">
            {preview.total} row{preview.total === 1 ? "" : "s"} ·{" "}
            <span className="text-pos">{preview.validCount} valid</span>
            {preview.errorCount > 0 && (
              <>
                {" · "}
                {/* The count IS the filter (R-122): with 200 rows and 3 bad
                    ones, it takes the user straight to the three. */}
                <button
                  type="button"
                  aria-pressed={onlyFlagged}
                  onClick={() => setOnlyFlagged((v) => !v)}
                  title={onlyFlagged ? "Show every row" : "Show only the rows with errors"}
                  className={cn(
                    "rounded-sm px-1 -mx-1 text-neg underline-offset-2 hover:underline",
                    onlyFlagged && "bg-neg/10 underline",
                  )}
                >
                  {preview.errorCount} with errors
                </button>
              </>
            )}
          </span>
        )}
      </div>

      {preview?.notices && preview.notices.length > 0 && (
        <ul className="space-y-1 rounded-lg border border-line bg-surface-2 p-3 text-xs text-ink-2">
          {preview.notices.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      {/* Preview */}
      {preview?.ok && preview.rows.length > 0 && (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-left text-eyebrow text-ink-3 border-b border-line">
                  <th className="font-medium px-3 py-2 w-10">Row</th>
                  <th className="font-medium px-3 py-2 w-8"></th>
                  <th className="font-medium px-3 py-2">Name</th>
                  <th className="font-medium px-3 py-2">Product</th>
                  <th className="font-medium px-3 py-2">Type</th>
                  <th className="font-medium px-3 py-2">Angles / issue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shownRows.map((r) => (
                  <tr key={r.rowNumber} className={r.ok ? "" : "bg-neg/[0.04]"}>
                    <td className="px-3 py-2 text-ink-3">{r.rowNumber}</td>
                    <td className="px-3 py-2">
                      {r.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-pos" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-neg" />
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-ink whitespace-nowrap">
                      {r.name || <span className="text-ink-3">—</span>}
                    </td>
                    <td className="px-3 py-2 text-ink-2 whitespace-nowrap">
                      {r.productName || <span className="text-ink-3">—</span>}
                    </td>
                    <td className="px-3 py-2 text-ink-2 capitalize">{r.type}</td>
                    <td className="px-3 py-2">
                      {r.ok ? (
                        <span className="text-ink-3">{r.angles.join(", ") || "—"}</span>
                      ) : (
                        <span className="text-neg">{r.errors.join(" ")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!preview.allValid && (
            <DownloadCsvButton
              csvContent={rowsToCsv(
                preview.rows.filter((r) => !r.ok),
                [
                  { key: "row", label: "row", value: (r) => r.rowNumber },
                  { key: "name", label: "name", value: (r) => r.name },
                  { key: "product", label: "product", value: (r) => r.productName },
                  { key: "type", label: "type", value: (r) => r.type },
                  { key: "issue", label: "issue", value: (r) => r.errors.join(" ") },
                ],
              )}
              filename={`flagged-creatives-${todayStamp()}.csv`}
              label="Download flagged rows"
            />
          )}

          {preview.allValid ? (
            <Button type="button" onClick={create} disabled={isPending}>
              {isPending ? "Creating…" : `Create ${plural(preview.validCount, "creative")}`}
            </Button>
          ) : (
            <p className="text-xs text-neg">
              Fix the {preview.errorCount} flagged row{preview.errorCount === 1 ? "" : "s"}{" "}
              and re-validate — it&apos;s all-or-nothing, nothing is created while any row has an error.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
