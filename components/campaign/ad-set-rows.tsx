"use client";

import { PlatformLogo, PlatformName } from "@/components/platform/platform-logo";
import { useId, useState } from "react";
import { Copy, ListPlus, Plus, Target, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { FormError } from "@/components/ui/form-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildCampaignName,
  CAMPAIGN_OBJECTIVES,
  networkPlatforms,
  type AdNetwork,
} from "@/lib/campaign";
import type { PlatformKey } from "@/lib/palette";
import { int, plural } from "@/lib/format";
import { MAX_AD_SET_ROWS, namesFromPaste } from "@/lib/ad-set-paste";

/** One ad set being typed into a form — a row of `AdSetRows`. */
export interface AdSetRowDraft {
  /** Stable React key; never sent. */
  key: string;
  name: string;
  /** "" until picked — an objective is always a deliberate choice. */
  objective: string;
  platforms: PlatformKey[];
}

let rowSeq = 0;

/**
 * A fresh row for a campaign on `network`. A Meta ad set starts ticked for
 * BOTH Instagram and Facebook (the usual case — one tick fewer than two
 * registrations); every other network has one platform, already chosen.
 */
export function newAdSetRow(network: AdNetwork, name = "", objective = ""): AdSetRowDraft {
  rowSeq += 1;
  return { key: `adset-${rowSeq}`, name, objective, platforms: networkPlatforms(network) };
}

/** The rows as the action's `adSets` — blank trailing rows are not sent. */
export function adSetDrafts(rows: readonly AdSetRowDraft[]) {
  return rows.map((r) => ({ name: r.name, objective: r.objective, platforms: r.platforms }));
}

/** Every row named, with an objective and at least one platform. */
export function adSetRowsReady(rows: readonly AdSetRowDraft[]): boolean {
  return (
    rows.length > 0 &&
    rows.every((r) => r.name.trim() !== "" && r.objective !== "" && r.platforms.length > 0)
  );
}

/** The Select's value for "both of this network's platforms". */
const BOTH = "both";

/**
 * The ad sets of a campaign, as editable rows — shared by "Add campaign" and
 * "Add ad set". Each row is a name, an objective and where it runs: on Meta a
 * choice of Instagram, Facebook or both, elsewhere the network's one platform,
 * stated. Under the rows, the exact names an upload must match
 * (`buildCampaignName`, the same builder the server uses), each with Copy.
 */
export function AdSetRows({
  network,
  campaignName,
  rows,
  onChange,
  errors,
  disabled,
  addLabel = "Another ad set",
}: {
  network: AdNetwork;
  campaignName: string;
  rows: AdSetRowDraft[];
  onChange: (rows: AdSetRowDraft[]) => void;
  /** The server's per-row refusals, by row index. */
  errors?: Record<number, string>;
  disabled?: boolean;
  /** "Another…" where the dialog's own save button already says "Add ad set". */
  addLabel?: string;
}) {
  const fid = useId();
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const platformsOf = networkPlatforms(network);
  const multi = platformsOf.length > 1;
  const full = rows.length >= MAX_AD_SET_ROWS;

  const patch = (index: number, next: Partial<AdSetRowDraft>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...next } : r)));

  // The next row starts on the last one's objective — a campaign's ad sets
  // usually share it, and it stays one click to change.
  const lastObjective = rows[rows.length - 1]?.objective ?? "";
  const newNames = namesFromPaste(
    pasted,
    rows.map((r) => r.name),
  );
  const addPasted = () => {
    // Rows never named are replaced, not left blank above the pasted ones.
    const named = rows.filter((r) => r.name.trim() !== "");
    onChange(
      [...named, ...newNames.map((n) => newAdSetRow(network, n, lastObjective))].slice(
        0,
        MAX_AD_SET_ROWS,
      ),
    );
    setPasted("");
    setPasting(false);
  };

  const stored = rows.flatMap((r) =>
    r.name.trim()
      ? r.platforms.map((p) => ({
          key: `${r.key}-${p}`,
          platform: p,
          name: buildCampaignName(campaignName, r.name, p),
        }))
      : [],
  );
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn’t copy — select the name instead");
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
            Ad sets <Chip className="tabular-nums">{int(rows.length)}</Chip>
          </h3>
          {multi && (
            <span className="text-xs text-ink-2">Each says Instagram, Facebook or both</span>
          )}
        </div>
        <div className="mt-2 space-y-3 sm:space-y-2">
          {rows.map((row, index) => {
            const error = errors?.[index];
            const errorId = `${fid}-${row.key}-error`;
            return (
              <div key={row.key} className="space-y-1.5">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_9.5rem_auto]">
                  <Input
                    aria-label={`Ad set ${index + 1} name`}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : undefined}
                    value={row.name}
                    onChange={(e) => patch(index, { name: e.target.value })}
                    placeholder="e.g. Broad 18-45"
                    disabled={disabled}
                    dir="auto"
                    className="col-span-2 sm:col-span-1"
                  />
                  <div className="col-start-1 row-start-2 min-w-0 sm:col-start-2 sm:row-start-1">
                    <Select
                      value={row.objective}
                      onValueChange={(objective) => patch(index, { objective })}
                      disabled={disabled}
                    >
                      <SelectTrigger aria-label={`Ad set ${index + 1} objective`} className="w-full">
                        <SelectValue placeholder="Objective…" />
                      </SelectTrigger>
                      <SelectContent>
                        {CAMPAIGN_OBJECTIVES.map((o) => (
                          <SelectItem key={o} value={o}>
                            {o}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-start-2 row-start-2 min-w-0 sm:col-start-3 sm:row-start-1">
                    {multi ? (
                      <Select
                        value={row.platforms.length > 1 ? BOTH : (row.platforms[0] ?? BOTH)}
                        onValueChange={(v) =>
                          patch(index, {
                            platforms: v === BOTH ? platformsOf : platformsOf.filter((p) => p === v),
                          })
                        }
                        disabled={disabled}
                      >
                        <SelectTrigger aria-label={`Ad set ${index + 1} runs on`} className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={BOTH}>
                            <span className="inline-flex items-center gap-1.5">
                              {platformsOf.map((p) => (
                                <PlatformLogo key={p} platform={p} />
                              ))}
                              Both
                            </span>
                          </SelectItem>
                          {platformsOf.map((p) => (
                            <SelectItem key={p} value={p}>
                              <PlatformName platform={p} />
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      // One platform, nothing to choose: stated, not a control.
                      <p
                        className="flex h-10 items-center px-1 text-sm text-ink-2"
                        title="Only a Meta ad set chooses where it runs"
                      >
                        <PlatformName platform={platformsOf[0]!} />
                      </p>
                    )}
                  </div>
                  {/* The only row can't be removed — so it has no Remove at all
                      (a disabled control would need to explain itself). */}
                  {rows.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="col-start-3 row-start-1 text-ink-2 hover:text-neg sm:col-start-4"
                      aria-label={`Remove ad set ${index + 1}`}
                      onClick={() => onChange(rows.filter((_, i) => i !== index))}
                      disabled={disabled}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : (
                    <span aria-hidden className="col-start-3 row-start-1 size-9 sm:col-start-4" />
                  )}
                </div>
                <FormError id={errorId}>{error}</FormError>
              </div>
            );
          })}
        </div>

        {pasting ? (
          <div className="mt-3 space-y-2 rounded-md bg-surface-2 p-3">
            <Textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              aria-label="Ad set names, one per line"
              placeholder="One ad set name per line"
              rows={4}
              dir="auto"
              autoFocus
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={addPasted}
                disabled={newNames.length === 0}
              >
                {newNames.length > 0 ? `Add ${plural(newNames.length, "name")}` : "Add names"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setPasting(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onChange([...rows, newAdSetRow(network, "", lastObjective)])}
              disabled={disabled || full}
            >
              <Plus className="h-3.5 w-3.5" /> {addLabel}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPasting(true)}
              disabled={disabled || full}
            >
              <ListPlus className="h-3.5 w-3.5" /> Paste many names
            </Button>
            {full && (
              <span className="text-xs text-ink-2">{int(MAX_AD_SET_ROWS)} at a time.</span>
            )}
          </div>
        )}
      </div>

      {stored.length > 0 && (
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-ink">
            <Target aria-hidden className="h-3.5 w-3.5 text-ink-2" />
            The exact name{stored.length === 1 ? "" : "s"} an upload must match
          </h3>
          <ul className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
            {stored.map((n) => (
              <li
                key={n.key}
                className="flex items-center justify-between gap-2 rounded-md bg-surface-2 py-1 pl-3 pr-1 text-xs"
              >
                <span className="min-w-0 break-all font-mono text-ink" dir="auto">
                  {n.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label={`Copy ${n.name}`}
                  onClick={() => void copy(n.name)}
                >
                  <Copy className="h-3 w-3" /> Copy
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
