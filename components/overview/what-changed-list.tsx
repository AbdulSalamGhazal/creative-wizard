"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ChangeRadar, type ChangeRadarRow } from "@/components/trends/change-radar";

/** How many rows the Overview shows before "Show all" (list 1.26). */
export const WHAT_CHANGED_PREVIEW = 10;

/**
 * The What changed rows, first {@link WHAT_CHANGED_PREVIEW} of them, with a
 * Show all button for the rest (2026-12, list 1.26). Opening the full list is
 * local: no navigation, no render — the rows are already on the page.
 */
export function WhatChangedList({ rows }: { rows: ChangeRadarRow[] }) {
  const [all, setAll] = useState(false);
  const hidden = rows.length - WHAT_CHANGED_PREVIEW;
  const visible = all || hidden <= 0 ? rows : rows.slice(0, WHAT_CHANGED_PREVIEW);
  return (
    <div className="space-y-2">
      <ChangeRadar rows={visible} />
      {hidden > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => setAll((v) => !v)}
          aria-expanded={all}
        >
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </div>
  );
}
