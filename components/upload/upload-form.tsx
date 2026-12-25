"use client";

import Link from "@/components/nav/link";
import { useRouter, brandFetch } from "@/lib/brand-nav";
import { useState } from "react";
import { Check, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { Dropzone } from "@/components/upload/dropzone";
import { ErrorReport } from "@/components/upload/error-report";
import { SummaryCard } from "@/components/upload/summary-card";
import { PlatformPicker, PLATFORMS } from "@/components/upload/platform-picker";
import { PLATFORM_LABEL } from "@/lib/palette";
import { plural } from "@/lib/format";
import { ROLLBACK_WINDOW_HOURS } from "@/lib/upload-batches";
import { useCan } from "@/components/auth/permissions-context";
import type { ValidationError } from "@/csv/errors";
import { Callout } from "@/components/ui/callout";
import { panelClass } from "@/components/ui/panel";

type Platform = (typeof PLATFORMS)[number]["value"];

interface Summary {
  rows: number;
  creatives: number;
  landingPages?: { code: string; rows: number }[];
  dateRange: { from: string; to: string } | null;
  upsert?: true;
  newRows?: number;
  updatedRows?: number;
}

type Stage =
  | { kind: "idle" }
  | { kind: "validating" }
  | {
      kind: "invalid";
      errors: ValidationError[];
      warnings: ValidationError[];
      platform: Platform;
    }
  | {
      kind: "valid";
      token: string;
      summary: Summary;
      warnings: ValidationError[];
      platform: Platform;
    }
  | { kind: "committing"; token: string; platform: Platform }
  | {
      kind: "committed";
      batchId: string;
      rowsImported: number;
      rowsUpdated: number;
      upsert: boolean;
      platform: Platform;
    }
  | { kind: "error"; message: string };

export function UploadForm() {
  const router = useRouter();
  const canUpsert = useCan("upload.upsert");
  const [file, setFile] = useState<File | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [upsert, setUpsert] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });

  const reset = () => {
    setFile(null);
    setPlatform(null);
    setUpsert(false);
    setStage({ kind: "idle" });
  };

  const onValidate = async () => {
    if (!file || !platform) return;
    setStage({ kind: "validating" });

    const form = new FormData();
    form.set("platform", platform);
    form.set("file", file);
    form.set("upsert", upsert ? "true" : "false");

    let res: Response;
    try {
      res = await brandFetch("/api/uploads/validate", {
        method: "POST",
        body: form,
      });
    } catch (err) {
      setStage({ kind: "error", message: `Network error: ${(err as Error).message}` });
      return;
    }

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      setStage({ kind: "error", message: "Server returned a non-JSON response." });
      return;
    }

    if (res.status === 422) {
      const d = data as { errors: ValidationError[]; warnings: ValidationError[] };
      setStage({
        kind: "invalid",
        errors: d.errors,
        warnings: d.warnings,
        platform,
      });
      return;
    }
    if (res.status === 413) {
      const d = data as { error: string };
      setStage({
        kind: "invalid",
        errors: [{ code: "E001", severity: "FATAL", message: d.error }],
        warnings: [],
        platform,
      });
      return;
    }
    if (!res.ok) {
      const d = data as { error?: string };
      setStage({
        kind: "error",
        message: d.error ?? `Validate failed (HTTP ${res.status})`,
      });
      return;
    }

    const ok = data as {
      token: string;
      summary: Summary;
      warnings: ValidationError[];
    };
    setStage({
      kind: "valid",
      token: ok.token,
      summary: ok.summary,
      warnings: ok.warnings,
      platform,
    });
  };

  const onCommit = async () => {
    if (stage.kind !== "valid") return;
    const token = stage.token;
    const committedPlatform = stage.platform;
    setStage({ kind: "committing", token, platform: committedPlatform });

    let res: Response;
    try {
      res = await brandFetch("/api/uploads/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
    } catch (err) {
      setStage({ kind: "error", message: `Network error: ${(err as Error).message}` });
      return;
    }

    let data: unknown;
    try {
      data = await res.json();
    } catch {
      setStage({ kind: "error", message: "Server returned a non-JSON response." });
      return;
    }

    if (!res.ok) {
      const d = data as { error?: string };
      setStage({
        kind: "error",
        message: d.error ?? `Commit failed (HTTP ${res.status})`,
      });
      return;
    }

    const ok = data as {
      batchId: string;
      rowsImported: number;
      rowsUpdated?: number;
      upsert?: boolean;
    };
    setStage({
      kind: "committed",
      batchId: ok.batchId,
      rowsImported: ok.rowsImported,
      rowsUpdated: ok.rowsUpdated ?? 0,
      upsert: ok.upsert ?? false,
      platform: committedPlatform,
    });
    router.refresh();
  };

  // ---- Render ----
  if (stage.kind === "committed") {
    return (
      <div className={cn(panelClass({ padding: "none" }), "px-6 py-10 text-center")}>
        <div className="w-12 h-12 rounded-full bg-pos/15 mx-auto flex items-center justify-center">
          <Check className="w-5 h-5 text-pos" />
        </div>
        <h2 className="mt-4 text-2xl font-bold tracking-tight text-ink">Upload complete</h2>
        <p className="mt-2 text-ink-2 text-sm tabular-nums">
          {stage.upsert ? (
            <>
              {stage.rowsImported} imported · {stage.rowsUpdated} updated for{" "}
              <span className="text-ink">{PLATFORM_LABEL[stage.platform]}</span>.
            </>
          ) : (
            <>
              {plural(stage.rowsImported, "performance record")} imported for{" "}
              <span className="text-ink">{PLATFORM_LABEL[stage.platform]}</span>.
            </>
          )}
        </p>
        <p className="mt-1 text-ink-2 text-xs">
          {stage.upsert && stage.rowsUpdated > 0
            ? "Updated rows were overwritten in place — only the newly-inserted rows can be rolled back."
            : `It can be rolled back from Upload history within ${ROLLBACK_WINDOW_HOURS} hours.`}
        </p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <Button asChild>
            <Link href="/overview">View on Overview</Link>
          </Button>
          <Button variant="ghost" onClick={reset}>
            <RefreshCw className="w-3.5 h-3.5" />
            Upload another
          </Button>
        </div>
      </div>
    );
  }

  const busy = stage.kind === "validating" || stage.kind === "committing";
  const canValidate = !!file && !!platform && !busy;

  return (
    <div className="space-y-6">
      {/* The file on the left, what the check needs to know on the right
          (Studio, 2026-12-25). Both show from the start; Validate waits for
          the two of them. */}
      <div className={`${panelClass()} space-y-5`}>
        <div className="grid grid-cols-1 gap-5 @3xl/main:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <Dropzone file={file} onFile={setFile} disabled={busy} />

          <div className="space-y-4">
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-ink">Platform of this file</h2>
              <PlatformPicker
                value={platform}
                onChange={setPlatform}
                disabled={busy || stage.kind === "valid"}
              />
            </div>

            {/* Default off: a plain import rejects rows that already exist.
                On: existing rows are updated in place and only new rows are
                inserted (e.g. attribution backfill). */}
            {canUpsert && (
              // The shared Switch (R-114); the whole block is its label, so a
              // click anywhere on it flips the mode.
              <label
                className={cn(
                  "flex w-full items-start gap-3 rounded-md bg-surface-2 px-3.5 py-3 text-left transition-colors",
                  busy || stage.kind === "valid"
                    ? "cursor-not-allowed opacity-60"
                    : "cursor-pointer hover:bg-surface-2/70",
                )}
              >
                <Switch
                  className="mt-0.5"
                  checked={upsert}
                  onCheckedChange={setUpsert}
                  disabled={busy || stage.kind === "valid"}
                  aria-describedby="upsert-mode-note"
                />
                <span className="space-y-0.5">
                  <span className="block text-sm font-semibold text-ink">
                    Update rows that already exist
                  </span>
                  <span id="upsert-mode-note" className="block text-xs leading-relaxed text-ink-2">
                    {upsert
                      ? "A row with the same creative, platform, ad set, date and landing page replaces the saved one; new rows are added."
                      : "Off: a row that is already saved is a problem, and the file is refused."}
                  </span>
                </span>
              </label>
            )}
          </div>
        </div>

        {stage.kind === "idle" && (
          <div className="flex items-center justify-end border-t border-line pt-4">
            <DisabledReason
              disabled={!canValidate}
              reason={
                !file && !platform
                  ? "Choose a file and its platform first."
                  : !file
                    ? "Choose a file first."
                    : "Choose the file's platform first."
              }
            >
              <Button onClick={onValidate} disabled={!canValidate}>
                Validate
              </Button>
            </DisabledReason>
          </div>
        )}
      </div>

      {stage.kind === "validating" && (
        <div className={`${panelClass({ padding: "none" })} px-4 py-3 flex items-center gap-3`}>
          <Loader2 className="w-4 h-4 animate-spin text-brand" />
          <span className="text-sm text-ink-2">Validating your file…</span>
        </div>
      )}

      {stage.kind === "invalid" && (
        <>
          <ErrorReport errors={stage.errors} warnings={stage.warnings} />
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={reset}>
              Start over
            </Button>
            <Button onClick={onValidate} disabled={!canValidate}>
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </Button>
          </div>
        </>
      )}

      {stage.kind === "valid" && (
        <>
          <SummaryCard summary={stage.summary} warnings={stage.warnings} />
          <div className="flex items-center justify-end gap-2">
            <Button variant="ghost" onClick={reset}>
              Cancel
            </Button>
            <Button onClick={onCommit}>Confirm import</Button>
          </div>
        </>
      )}

      {stage.kind === "committing" && (
        <div className={`${panelClass({ padding: "none" })} px-4 py-3 flex items-center gap-3`}>
          <Loader2 className="w-4 h-4 animate-spin text-brand" />
          <span className="text-sm text-ink-2">Committing rows…</span>
        </div>
      )}

      {stage.kind === "error" && (
        <Callout tone="neg" size="md" className="space-y-2">
          <div>{stage.message}</div>
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={reset}>
              Reset
            </Button>
          </div>
        </Callout>
      )}
    </div>
  );
}
