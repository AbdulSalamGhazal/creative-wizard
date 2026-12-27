"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exportAuditLog } from "@/app/actions/audit-export";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { downloadCsv, todayStamp } from "@/lib/csv-export";

/** The page header's CSV: the log as filtered, not just the lines on screen. */
export function AuditExport({ disabled }: { disabled: boolean }) {
  const searchParams = useSearchParams();
  const [pending, setPending] = useState(false);
  async function run() {
    setPending(true);
    try {
      const res = await safeAction(() => exportAuditLog(Object.fromEntries(searchParams.entries())));
      if (!res.ok || !("csv" in res) || !res.csv) {
        toastActionFailure(res, "Export failed");
        return;
      }
      downloadCsv(`audit-log-${todayStamp()}.csv`, res.csv);
      toast.success(res.truncated ? "Exported (capped at 10,000 lines)" : "Exported");
    } finally {
      setPending(false);
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      onClick={run}
      disabled={pending || disabled}
      title={disabled ? "No lines to export" : undefined}
    >
      <Download />
      {pending ? "Exporting…" : "CSV"}
    </Button>
  );
}
