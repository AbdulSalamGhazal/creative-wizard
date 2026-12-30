"use client";

import { useId, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/lib/brand-nav";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ToneDialogTitle } from "@/components/ui/dialog-tone";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { TypeToConfirm, confirmMatches } from "@/components/ui/type-to-confirm";
import { deleteReport, deleteReportVersion, saveReportVersion } from "@/app/actions/report";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { monthDay, plural } from "@/lib/format";
import { useNavTransition } from "@/lib/nav-progress";
import { actionSettled } from "@/lib/router-queue";
import { REPORT_VERSION_LABEL_MAX } from "@/lib/reports";
import type { ReportLinkRow, ReportVersionSummary } from "@/db/queries/reports";

/** The links that stop with what is being deleted, each one named. */
function StoppingLinks({ links }: { links: readonly ReportLinkRow[] }) {
  if (links.length === 0) return null;
  return (
    <div className="rounded-md bg-warn/15 px-3.5 py-2.5 text-sm text-ink">
      <p className="font-medium">
        {links.length === 1 ? "1 public link stops working" : `${links.length} public links stop working`}
      </p>
      <ul className="mt-1 space-y-0.5 text-xs text-ink-2">
        {links.map((l) => (
          <li key={l.id} className="tabular-nums">
            Version {l.versionNumber} · {l.versionLabel} · {l.expiresAt ? `ends ${monthDay(l.expiresAt)}` : "no end"}
          </li>
        ))}
      </ul>
    </div>
  );
}

const live = (links: readonly ReportLinkRow[]) => links.filter((l) => l.state === "on");

/** Freeze the report as it stands now. `beforeSave` flushes the editor first. */
export function SaveVersionDialog({
  open,
  onOpenChange,
  reportId,
  defaultLabel,
  beforeSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportId: string;
  /** What the version is called when the field is left empty: its dates. */
  defaultLabel: string;
  /** Resolves false when the report's last change could not be saved. */
  beforeSave: () => Promise<boolean>;
}) {
  const labelId = useId();
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    setError(null);
    startTransition(async () => {
      if (!(await beforeSave())) {
        setError("The report's last change isn't saved yet. Try again in a moment.");
        return;
      }
      const res = await safeAction(() => saveReportVersion({ reportId, label: label.trim() }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't save the version", { inline: setError });
        return;
      }
      toast.success("number" in res && res.number ? `Version ${res.number} saved` : "Version saved");
      setLabel("");
      onOpenChange(false);
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save a version</DialogTitle>
          <DialogDescription>
            Freezes the numbers and the words as they are now. The live report keeps refilling.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Label" htmlFor={labelId}>
            <Input
              id={labelId}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={REPORT_VERSION_LABEL_MAX}
              placeholder={defaultLabel}
              autoComplete="off"
              dir="auto"
            />
          </Field>
          <FormError>{error}</FormError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Save version
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteVersionDialog({
  version,
  onClose,
  reportId,
  links,
  viewing,
}: {
  /** The version to delete; null = closed. */
  version: ReportVersionSummary | null;
  onClose: () => void;
  reportId: string;
  links: readonly ReportLinkRow[];
  /** It is the version on screen: leave for the live report once it is gone. */
  viewing: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [, startNav] = useNavTransition();
  const stopping = version ? live(links).filter((l) => l.versionId === version.id) : [];

  const confirm = () => {
    if (!version) return;
    startTransition(async () => {
      const res = await safeAction(() => deleteReportVersion({ reportId, versionId: version.id }));
      if (!res.ok) {
        toastActionFailure(res, "Couldn't delete the version");
        return;
      }
      toast.success(`Version ${version.number} deleted`);
      onClose();
      if (viewing) {
        await actionSettled();
        startNav(() => router.replace(`/reports/${reportId}`));
      }
    });
  };

  return (
    <Dialog open={version !== null} onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <ToneDialogTitle tone="destructive">Delete this version?</ToneDialogTitle>
          <DialogDescription>
            {version && (
              <>
                <span className="font-medium text-ink">
                  Version {version.number} · {version.label}
                </span>{" "}
                and its frozen numbers go for good. The live report stays.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <StoppingLinks links={stopping} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={confirm} disabled={pending}>
            {pending && <Loader2 className="animate-spin" />}
            Delete version
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteReportDialog({
  open,
  onOpenChange,
  reportId,
  reportName,
  versions,
  links,
  beforeDelete,
  onFailed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportId: string;
  reportName: string;
  versions: number;
  links: readonly ReportLinkRow[];
  /** Stops the editor's autosave so it can't write to a report on its way out. */
  beforeDelete: () => void;
  /** The delete was refused: the editor saves again. */
  onFailed: () => void;
}) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [pending, startTransition] = useTransition();
  const [, startNav] = useNavTransition();

  const confirm = () => {
    startTransition(async () => {
      beforeDelete();
      const res = await safeAction(() => deleteReport({ id: reportId }));
      if (!res.ok) {
        onFailed();
        toastActionFailure(res, "Couldn't delete the report");
        return;
      }
      toast.success(`Deleted “${reportName}”`);
      onOpenChange(false);
      // The action doesn't revalidate; the list renders fresh on arrival.
      await actionSettled();
      startNav(() => router.push("/reports"));
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        onOpenChange(next);
        if (!next) setTyped("");
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <ToneDialogTitle tone="destructive">Delete this report?</ToneDialogTitle>
          <DialogDescription>
            <span className="font-medium text-ink" dir="auto">
              {reportName}
            </span>{" "}
            goes for good{versions > 0 ? `, with its ${plural(versions, "saved version")}` : ""}. Its comments are
            kept as read-only history.
          </DialogDescription>
        </DialogHeader>
        <StoppingLinks links={live(links)} />
        <TypeToConfirm phrase={reportName} value={typed} onChange={setTyped} disabled={pending} />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={confirm}
            disabled={pending || !confirmMatches(typed, reportName)}
          >
            {pending && <Loader2 className="animate-spin" />}
            Delete report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
