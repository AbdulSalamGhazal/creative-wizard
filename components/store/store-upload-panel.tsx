"use client";

import { useState } from "react";
import { useRouter } from "@/lib/brand-nav";
import { Check, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Dropzone } from "@/components/upload/dropzone";
import { useCan } from "@/components/auth/permissions-context";
import { int, plural } from "@/lib/format";
import { ValidationReport } from "@/components/upload/validation-report";
import {
  validateStoreUpload,
  commitStoreUpload,
  type StoreUploadReport,
} from "@/app/actions/store-upload";
import { useNavTransition } from "@/lib/nav-progress";
import { safeAction } from "@/lib/action-failure";
import { actionSettled } from "@/lib/router-queue";
import { toastActionFailure } from "@/lib/action-toast";
import { Chip } from "@/components/ui/chip";
import { STORE_CARD_TITLE } from "@/components/store/store-card";
import { panelClass } from "@/components/ui/panel";

type Stage =
  | { s: "idle" }
  | { s: "validating" }
  | { s: "invalid"; report: Extract<StoreUploadReport, { ok: false }> }
  | { s: "valid"; report: Extract<StoreUploadReport, { ok: true }> }
  | { s: "committing"; report: Extract<StoreUploadReport, { ok: true }> }
  | { s: "committed"; inserted: number; updated: number };

/**
 * Store upload flow: pick a file → optional upsert toggle → Validate → error
 * report OR a "N new · M updated" summary → Confirm → transactional commit. The
 * same file is submitted to validate and commit (re-validated server-side).
 */
export function StoreUploadPanel({
  redirectOnCommit,
}: {
  /** When set, navigate here after a successful commit (e.g. back to the
   *  upload history) instead of showing the inline success panel. */
  redirectOnCommit?: string;
} = {}) {
  const router = useRouter();
  const [, startNav] = useNavTransition();
  const canUpsert = useCan("upload.upsert");
  const [file, setFile] = useState<File | null>(null);
  const [upsert, setUpsert] = useState(false);
  const [stage, setStage] = useState<Stage>({ s: "idle" });

  const busy = stage.s === "validating" || stage.s === "committing";

  function formData(): FormData {
    const fd = new FormData();
    fd.set("file", file!);
    fd.set("upsert", upsert ? "true" : "false");
    return fd;
  }

  function reset() {
    setFile(null);
    setStage({ s: "idle" });
  }

  // A call that REJECTS (a network blink, a deploy, a body the server
  // refused) used to leave the stage at validating/committing for good — and
  // `busy` disables every control, so only a reload helped (D5). safeAction
  // turns a rejection into a result; the panel steps back and says why.
  async function onValidate() {
    if (!file) return;
    setStage({ s: "validating" });
    const report = await safeAction(() => validateStoreUpload(formData()));
    if (report.ok) {
      setStage({ s: "valid", report });
    } else if ("errors" in report) {
      setStage({ s: "invalid", report });
    } else {
      toastActionFailure(report, "Couldn't check the file");
      setStage({ s: "idle" });
    }
  }

  async function onCommit() {
    if (stage.s !== "valid" || !file) return;
    const report = stage.report;
    setStage({ s: "committing", report });
    // Pinned to the brand the preview ran under — the server refuses a moved one.
    const fd = formData();
    fd.set("brand", report.brand);
    const res = await safeAction(() => commitStoreUpload(fd));
    if (!res.ok) {
      toastActionFailure(res, "Commit failed");
      setStage({ s: "valid", report });
      return;
    }
    toast.success(
      `Imported ${res.rowsInserted} new order${res.rowsInserted === 1 ? "" : "s"}` +
        (res.rowsUpdated > 0 ? ` · updated ${res.rowsUpdated}` : ""),
    );
    // ONE render (W2-1): the commit doesn't revalidate, so the navigation —
    // or, for a panel that stays put, the refresh — is the only render.
    if (redirectOnCommit) {
      await actionSettled();
      startNav(() => router.push(redirectOnCommit));
      return;
    }
    setStage({ s: "committed", inserted: res.rowsInserted, updated: res.rowsUpdated });
    router.refresh();
  }

  if (stage.s === "committed") {
    return (
      <div className={panelClass()}>
        <div className="flex items-center gap-2 text-sm text-ink">
          <CheckCircle2 className="h-4 w-4 text-pos" />
          Imported {int(stage.inserted)} new order{stage.inserted === 1 ? "" : "s"}
          {stage.updated > 0 && ` · updated ${int(stage.updated)}`}.
        </div>
        <div className="mt-3">
          <Button type="button" size="sm" variant="outline" onClick={reset}>
            Upload another file
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${panelClass()} space-y-3`}>
        <h2 className={STORE_CARD_TITLE}>Upload orders</h2>

        <Dropzone
        file={file}
        onFile={(f) => {
          setFile(f);
          setStage({ s: "idle" });
        }}
        disabled={busy}
      />

        {file && canUpsert && (
        <button
          type="button"
          role="checkbox"
          aria-checked={upsert}
          disabled={busy}
          onClick={() => {
            setUpsert((v) => !v);
            if (stage.s !== "idle") setStage({ s: "idle" });
          }}
          className="flex items-center gap-2 text-left text-xs text-ink-2 hover:text-ink disabled:opacity-60"
        >
          <span
            className={cn(
              "flex size-[18px] shrink-0 items-center justify-center rounded-xs border-[1.5px]",
              upsert
                ? "border-transparent bg-primary text-primary-foreground"
                : "border-line-2",
            )}
            aria-hidden
          >
            {upsert && <Check className="size-3" />}
          </span>
          Upsert — update orders that already exist (instead of erroring)
        </button>
      )}

        {(stage.s === "valid" || stage.s === "committing") && (
        <div className="rounded-md bg-surface-2 px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone="pos">{int(stage.report.summary.newCount)} new</Chip>
            {stage.report.summary.upsert && (
              <Chip tone="info">{int(stage.report.summary.updatedCount)} updated</Chip>
            )}
            <span className="text-ink-2">
              {plural(stage.report.summary.total, "row")} valid
            </span>
          </div>
          {/* Upsert PATCHES attributes: a field with no column in this file
              keeps whatever the order already had. Say so, because the
              alternative reading ("my values were wiped") is the scary one. */}
          {stage.report.summary.upsert &&
            stage.report.summary.absentFieldLabels.length > 0 && (
              <p className="mt-1.5 text-xs text-ink-2">
                {int(stage.report.summary.absentFieldLabels.length)} configured
                field
                {stage.report.summary.absentFieldLabels.length === 1 ? "" : "s"}{" "}
                not in this file — existing values on updated orders are kept:{" "}
                <span className="font-mono">
                  {stage.report.summary.absentFieldLabels.join(", ")}
                </span>
              </p>
            )}
          {/* Orders the Salla feed already delivered: stated plainly, since
              the file changes nothing the feed carries on them. */}
          {stage.report.summary.syncedCount > 0 && (
            <p className="mt-1.5 text-xs text-ink-2">
              {int(stage.report.summary.syncedCount)} already synced from Salla
              — only columns Salla doesn&apos;t send are applied to them.
            </p>
          )}
          {/* Blank UTM sources / channels are INFORMATION, not a problem —
              plenty of orders genuinely have neither. Deliberately neutral:
              plain text, no warn tint, no icon. */}
          {stage.report.summary.blankCounts.length > 0 && (
            <p className="mt-1.5 text-xs text-ink-2">
              {int(stage.report.summary.total)} rows ·{" "}
              {stage.report.summary.blankCounts
                .map((b) => `${int(b.count)} without a ${b.label.toLowerCase()}`)
                .join(" · ")}
            </p>
          )}
          {stage.report.summary.ignoredColumns.length > 0 && (
            <p className="mt-1.5 text-xs text-ink-2">
              Ignored columns:{" "}
              <span className="font-mono">
                {stage.report.summary.ignoredColumns.join(", ")}
              </span>
            </p>
          )}
        </div>
      )}

        <div className="flex items-center gap-2">
          {stage.s === "valid" || stage.s === "committing" ? (
            <>
              <Button type="button" size="sm" onClick={onCommit} disabled={busy}>
                {stage.s === "committing" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : null}
                Confirm import
              </Button>
              <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setStage({ s: "idle" })}
              disabled={busy}
            >
                Cancel
              </Button>
            </>
        ) : (
          <Button type="button" size="sm" onClick={onValidate} disabled={!file || busy}>
            {stage.s === "validating" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : null}
            Validate
          </Button>
        )}
        </div>
      </div>
      {/* Its own card, under the upload one: a card never holds a card. */}
      {stage.s === "invalid" && (
      <ValidationReport
        filename="order-upload-errors"
        errors={stage.report.errors}
        warnings={stage.report.warnings}
      />
    )}
    </div>
  );
}
