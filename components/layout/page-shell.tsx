import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const WIDTHS = {
  /** Full-width dashboards and tables. */
  full: "",
  /** Admin config pages. */
  admin: "max-w-4xl mx-auto",
  /** Single entity create/edit forms. */
  form: "max-w-2xl mx-auto",
  /** Multi-step import / upload flows. */
  import: "max-w-3xl mx-auto",
} as const;

interface PageShellProps {
  children: ReactNode;
  /** Content max-width. Default full; admin=4xl, form=2xl, import=3xl. */
  width?: keyof typeof WIDTHS;
}

/**
 * The one page shell: `space-y-6` vertical rhythm + a width lane. Every filter
 * bar is a `FilterShell` placed under the page header (2026-12, Ads list
 * 18.14 — the old above-the-header strip slot is gone).
 */
export function PageShell({ children, width = "full" }: PageShellProps) {
  return (
    <div className={cn("space-y-6", WIDTHS[width])}>
      {children}
    </div>
  );
}
