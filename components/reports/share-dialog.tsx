"use client";

import { useId, useState, useTransition } from "react";
import { Check, Copy, Link2, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { createReportLink, deleteReportLink, updateReportLink } from "@/app/actions/report";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { monthDay } from "@/lib/format";
import { REPORT_LINK_DEFAULT_DAYS, REPORT_LINK_EXPIRIES, type ReportShown } from "@/lib/reports";
import type { ReportLinkRow, ReportVersionSummary } from "@/db/queries/reports";

const EXPIRY_LABEL = (days: number | null) => (days === null ? "No end" : `${days} days`);
const expiryKey = (days: number | null) => (days === null ? "none" : String(days));

/** What a link to a version puts in front of someone outside the team. */
const SHOWN_WORDS: Record<ReportShown, string> = {
  ads: "ad spend and revenue",
  budget: "the budget plan",
  store: "store orders and sales",
  pricing: "net revenue and costs",
  cml: "CML",
};

export function versionShows(shows: readonly ReportShown[], hideCml: boolean): string {
  const parts = shows.filter((s) => !(hideCml && s === "cml")).map((s) => SHOWN_WORDS[s]);
  if (parts.length === 0) return "its text only";
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export const publicReportUrl = (token: string): string =>
  `${typeof window === "undefined" ? "" : window.location.origin}/r/${token}`;

function LinkRow({ reportId, link, hasCml }: { reportId: string; link: ReportLinkRow; hasCml: boolean }) {
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const url = publicReportUrl(link.token);

  const run = (call: Promise<{ ok: boolean; error?: string }>, fallback: string, done?: string) =>
    startTransition(async () => {
      const res = await call;
      if (!res.ok) toastActionFailure(res, fallback);
      else if (done) toast.success(done);
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Link copied");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it by hand.");
    }
  };

  return (
    <li className="space-y-2 rounded-md bg-surface-2 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-semibold text-ink">
          Version {link.versionNumber} · {link.versionLabel}
        </span>
        <span className="flex items-center gap-2">
          {link.state === "ended" ? (
            <Chip tone="warn">Ended {link.expiresAt ? monthDay(link.expiresAt) : ""}</Chip>
          ) : (
            <span className="text-xs tabular-nums text-ink-2">
              {link.expiresAt ? `Ends ${monthDay(link.expiresAt)}` : "No end"}
            </span>
          )}
          <Switch
            checked={link.enabled}
            disabled={pending}
            aria-label={link.enabled ? "Link is on" : "Link is off"}
            onCheckedChange={(enabled) =>
              run(
                safeAction(() => updateReportLink({ reportId, linkId: link.id, enabled })),
                "Couldn't change the link",
                enabled ? "Link is on" : "Link is off",
              )
            }
          />
        </span>
      </div>
      <div className="flex items-center gap-2">
        <input
          readOnly
          value={url}
          aria-label="Public link"
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 min-w-0 flex-1 rounded-md border border-line-2 bg-surface px-2 font-mono text-xs text-ink-2"
        />
        <Button type="button" variant="outline" size="sm" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          Copy
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-3">
          {hasCml && (
            <label className="flex items-center gap-2 text-xs text-ink-2">
              <Switch
                checked={link.hideCml}
                disabled={pending}
                onCheckedChange={(hideCml) =>
                  run(safeAction(() => updateReportLink({ reportId, linkId: link.id, hideCml })), "Couldn't change the link")
                }
              />
              Hide CML
            </label>
          )}
          {link.state === "ended" && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={pending}
              onClick={() =>
                run(
                  safeAction(() => updateReportLink({ reportId, linkId: link.id, days: REPORT_LINK_DEFAULT_DAYS })),
                  "Couldn't extend the link",
                  `Link runs ${REPORT_LINK_DEFAULT_DAYS} more days`,
                )
              }
            >
              Run {REPORT_LINK_DEFAULT_DAYS} more days
            </Button>
          )}
        </span>
        {confirming ? (
          <span className="flex items-center gap-1.5 text-xs text-ink-2">
            The address stops for good.
            <Button
              type="button"
              variant="destructive"
              size="xs"
              disabled={pending}
              onClick={() =>
                run(
                  safeAction(() => deleteReportLink({ reportId, linkId: link.id })),
                  "Couldn't delete the link",
                  "Link deleted",
                )
              }
            >
              {pending && <Loader2 className="animate-spin" />}
              Delete
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={() => setConfirming(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="hover:bg-neg/10 hover:text-neg"
            onClick={() => setConfirming(true)}
          >
            <Trash2 />
            Delete link
          </Button>
        )}
      </div>
    </li>
  );
}

/** Public links to a report's saved versions: make one, switch it off, end it. */
export function ShareDialog({
  open,
  onOpenChange,
  reportId,
  versions,
  links,
  defaultVersionId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reportId: string;
  versions: readonly ReportVersionSummary[];
  links: readonly ReportLinkRow[];
  /** The version being read, else the latest. */
  defaultVersionId: string | null;
}) {
  const versionFieldId = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(REPORT_LINK_DEFAULT_DAYS);
  const [hideCml, setHideCml] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const versionId = picked ?? defaultVersionId ?? versions[0]?.id ?? null;
  const version = versions.find((v) => v.id === versionId) ?? null;
  const hasCml = version?.shows.includes("cml") ?? false;
  const showsOf = (id: string) => versions.find((v) => v.id === id)?.shows ?? [];

  const create = () => {
    if (!version) return;
    setError(null);
    startTransition(async () => {
      const res = await safeAction(() =>
        createReportLink({ reportId, versionId: version.id, days, hideCml: hasCml && hideCml }),
      );
      if (!res.ok) {
        toastActionFailure(res, "Couldn't create the link", { inline: setError });
        return;
      }
      if ("token" in res && res.token) {
        try {
          await navigator.clipboard.writeText(publicReportUrl(res.token));
          toast.success("Link created and copied");
        } catch {
          toast.success("Link created");
        }
      }
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Public links</DialogTitle>
          <DialogDescription>
            A link opens one saved version for anyone who has it, with no sign-in. It never follows the live report.
          </DialogDescription>
        </DialogHeader>

        {versions.length === 0 ? (
          <Callout tone="info">Save a version first: a link always shows a saved version.</Callout>
        ) : (
          <div className="space-y-4">
            <div className="space-y-3">
              <Field label="Version" htmlFor={versionFieldId}>
                <Select value={versionId ?? undefined} onValueChange={setPicked}>
                  <SelectTrigger id={versionFieldId} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {versions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        Version {v.number} · {v.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Ends after">
                <SegmentedControl
                  ariaLabel="Ends after"
                  options={REPORT_LINK_EXPIRIES.map((d) => ({ value: expiryKey(d), label: EXPIRY_LABEL(d) }))}
                  value={expiryKey(days)}
                  onChange={(v) => setDays(v === "none" ? null : Number(v))}
                />
              </Field>
            </div>
            {version && (
              <p className="text-sm text-ink-2">
                Shows <span className="font-medium text-ink">{versionShows(version.shows, hasCml && hideCml)}</span>.
              </p>
            )}
            {hasCml && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <Switch checked={hideCml} onCheckedChange={setHideCml} />
                Hide CML on this link
              </label>
            )}
            <FormError>{error}</FormError>
            <Button type="button" onClick={create} disabled={pending || !version}>
              {pending ? <Loader2 className="animate-spin" /> : <Link2 />}
              Create link
            </Button>
          </div>
        )}

        {links.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-ink-2">Links to this report</h3>
            <ul className="max-h-72 space-y-2 overflow-y-auto">
              {links.map((link) => (
                <LinkRow
                  key={link.id}
                  reportId={reportId}
                  link={link}
                  hasCml={showsOf(link.versionId).includes("cml")}
                />
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
