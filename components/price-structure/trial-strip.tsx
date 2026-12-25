"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { DisabledReason } from "@/components/ui/disabled-reason";
import { describeChanges } from "@/price-structure/changes";
import { ConfirmDialog } from "./confirm-dialog";
import { ChangesDialog, NewScenarioDialog } from "./setup-dialogs";
import { useVersion } from "./version-provider";

/**
 * The changes this member is trying on the live setup (2026-12-25): nobody
 * else sees them, on any page, until they are applied or saved as a scenario.
 * Shown under the header of every page of the module.
 */
export function TrialStrip() {
  const { open, stored, isTrial, access, applyTrial, undoTrial, keepTrial } = useVersion();
  const [window, setWindow] = useState<"see" | "apply" | "save" | "undo" | null>(null);
  const changes = useMemo(() => (isTrial && stored && open ? describeChanges(stored.data, open.data) : []), [isTrial, stored, open]);
  const show = (w: NonNullable<typeof window>) => ({ open: window === w, onOpenChange: (on: boolean) => setWindow(on ? w : null) });
  if (!isTrial || !stored) return null;
  const n = Math.max(1, changes.length);
  const count = `${n} change${n === 1 ? "" : "s"}`;
  const live = stored.liveSince !== null;
  return (
    <Callout tone="warn" className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="min-w-0 flex-1 basis-40 text-ink">
        <span className="font-medium tabular-nums">{count}</span> only you see
        {!live && <span className="text-ink-2"> · this setup is a scenario now</span>}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={() => setWindow("see")}>
          See changes
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={() => setWindow("undo")}>
          Undo all
        </Button>
        <Button type="button" size="xs" variant="outline" onClick={() => setWindow("save")}>
          Save as scenario
        </Button>
        {live ? (
          <DisabledReason disabled={!access.live} reason="Changing the live setup needs the Make live permission.">
            <Button type="button" size="xs" disabled={!access.live} onClick={() => setWindow("apply")}>
              Apply to live
            </Button>
          </DisabledReason>
        ) : (
          <Button type="button" size="xs" onClick={() => void keepTrial()}>
            Save into this scenario
          </Button>
        )}
      </span>
      <ChangesDialog {...show("see")} title={count} changes={changes} fromLabel="Now" toLabel="Your change" />
      <ChangesDialog
        {...show("apply")}
        title={`Apply ${count} to live?`}
        changes={changes}
        fromLabel="Live now"
        toLabel="Becomes"
        confirmLabel="Apply to live"
        onConfirm={async () => {
          const refused = await applyTrial();
          if (!refused) toast.success("The live setup is updated");
          return refused;
        }}
      />
      <NewScenarioDialog {...show("save")} fromTrial />
      <ConfirmDialog
        {...show("undo")}
        title={`Undo ${n === 1 ? "this change" : `all ${n} changes`}?`}
        description="You go back to the setup as everyone else sees it."
        confirmLabel="Undo all"
        onConfirm={() => void undoTrial()}
      />
    </Callout>
  );
}
