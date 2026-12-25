import type { ReactNode } from "react";

/**
 * A list's title row: its name, the ONE count of the list, whatever belongs
 * right beside the name (a view switch), and its tools at the far end. Goes in
 * a `DataTable`'s `heading`; a list with no table (the Library's cards) draws
 * it above.
 */
export function ListHeading({
  title,
  count,
  beside,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  beside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-9 w-full flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-baseline gap-2 text-base font-bold tracking-tight text-ink">
          {title}
          {count !== undefined && (
            <span className="text-xs font-medium tabular-nums tracking-normal text-ink-2">
              {count}
            </span>
          )}
        </h2>
        {beside}
      </div>
      {children && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{children}</div>}
    </div>
  );
}
