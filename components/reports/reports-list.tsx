"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { BarChart3, CalendarRange, FilePlus2, FileText, Images, Link2, Loader2, Plus } from "lucide-react";
import Link from "@/components/nav/link";
import { useRouter } from "@/lib/brand-nav";
import { useCan } from "@/components/auth/permissions-context";
import { UserAvatar } from "@/components/user/user-avatar";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { panelClass } from "@/components/ui/panel";
import { createReport } from "@/app/actions/report";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { monthDay, plural } from "@/lib/format";
import { useNavTransition } from "@/lib/nav-progress";
import { actionSettled } from "@/lib/router-queue";
import { shallowParams } from "@/lib/shallow-url";
import {
  REPORT_NAME_MAX,
  REPORT_TEMPLATES,
  REPORT_TEMPLATE_META,
  periodLabel,
  type ReportTemplate,
} from "@/lib/reports";
import { cn } from "@/lib/utils";
import type { ReportSummary } from "@/db/queries/reports";

const TEMPLATE_ICON: Record<ReportTemplate, typeof FileText> = {
  weekly: BarChart3,
  monthly: CalendarRange,
  creative: Images,
  blank: FilePlus2,
};

/** Pick a starting point, name it, and land in the new report. */
function StartDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const nameId = useId();
  const [template, setTemplate] = useState<ReportTemplate>("weekly");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [, startNav] = useNavTransition();

  const create = () => {
    setError(null);
    startTransition(async () => {
      const res = await safeAction(() => createReport({ name: name.trim(), template }));
      if (!res.ok || !("id" in res) || !res.id) {
        toastActionFailure(res, "Couldn't create the report", { inline: setError });
        return;
      }
      const id = res.id;
      onOpenChange(false);
      await actionSettled();
      startNav(() => router.push(`/reports/${id}`));
    });
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>New report</DialogTitle>
          <DialogDescription>Every block and date can be changed afterwards.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <div role="radiogroup" aria-label="Start from" className="grid gap-2 sm:grid-cols-2">
            {REPORT_TEMPLATES.map((key) => {
              const meta = REPORT_TEMPLATE_META[key];
              const Icon = TEMPLATE_ICON[key];
              const on = key === template;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setTemplate(key)}
                  className={cn(
                    "flex items-start gap-3 rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    on ? "border-module bg-module-soft-2" : "border-line-2 hover:bg-surface-2",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-module-soft-2 text-module-ink"
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">
                      {key === "blank" ? "Blank" : meta.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-ink-2">{meta.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Field label="Name" htmlFor={nameId}>
            <Input
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={REPORT_NAME_MAX}
              placeholder={REPORT_TEMPLATE_META[template].name}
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
              Create report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The brand's reports, newest change first, and the way to start one. */
export function ReportsList({ reports, startOpen }: { reports: ReportSummary[]; startOpen: boolean }) {
  const canEdit = useCan("reports.edit");
  const [open, setOpen] = useState(startOpen && canEdit);

  // `?new=1` (⌘K's "New report") opens the dialog once; the param then goes,
  // so a reload or Back doesn't open it again. History only — nothing renders.
  useEffect(() => {
    if (startOpen) shallowParams((params) => params.delete("new"), "replace");
  }, [startOpen]);

  const newButton = canEdit ? (
    <Button onClick={() => setOpen(true)}>
      <Plus />
      New report
    </Button>
  ) : null;

  return (
    <>
      {reports.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-6 w-6" />}
          title="No reports yet"
          hint={
            canEdit
              ? "Build one from the numbers already in Wizard, save a version, and share it by link or PDF."
              : "Nobody has built a report for this brand yet."
          }
          action={newButton}
        />
      ) : (
        <div className="space-y-3">
          {newButton && <div className="flex justify-end">{newButton}</div>}
          <ul className="space-y-2">
            {reports.map((r) => (
              <li key={r.id}>
                <Link
                  href={`/reports/${r.id}`}
                  prefetch="intent"
                  className={cn(
                    panelClass({ padding: "none" }),
                    "flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-shadow hover:shadow-2 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:px-5",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-sm bg-module-soft-2 text-module-ink"
                  >
                    <FileText className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate text-sm font-bold text-ink" dir="auto">
                      {r.name}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-ink-2">
                      {periodLabel(r.period)} · {plural(r.blocks, "block")}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    {r.latestVersion ? (
                      <Chip title={`Latest: ${r.latestVersion.label}`}>{plural(r.versions, "version")}</Chip>
                    ) : (
                      <Chip tone="outline">Draft</Chip>
                    )}
                    {r.liveLinks > 0 && (
                      <Chip tone="brand">
                        <Link2 />
                        {plural(r.liveLinks, "public link")}
                      </Chip>
                    )}
                  </span>
                  <span className="flex items-center gap-2 text-xs tabular-nums text-ink-2">
                    <UserAvatar name={r.updatedByName} src={r.updatedByAvatar} size="xs" />
                    <span>
                      <span className="sr-only">Changed </span>
                      {monthDay(r.updatedAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      <StartDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
