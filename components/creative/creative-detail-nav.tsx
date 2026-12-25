import Link from "@/components/nav/link";
import { int } from "@/lib/format";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Top-of-page navigation for a creative detail view: a context-aware "back to
 * library" link plus a prev/next pager with an "X of Y total" counter. The
 * sequence mirrors whatever list the user was browsing — the same filters and
 * sort, carried through the query string — so paging here matches the Library.
 *
 * Server component: pure links, no client JS. `prevHref` / `nextHref` are null
 * at the ends of the list (rendered as disabled controls).
 */
export function CreativeDetailNav({
  position,
  total,
  prevHref,
  nextHref,
  backHref,
}: {
  /** 1-based index in the list, or null if the creative isn't in it. */
  position: number | null;
  total: number;
  prevHref: string | null;
  nextHref: string | null;
  backHref: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <Link
        href={backHref}
        className="inline-flex items-center gap-1 text-[13px] font-semibold text-ink-2 hover:text-ink transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        Back to Library
      </Link>

      <div className="inline-flex items-center gap-2">
        <span className="whitespace-nowrap text-[13px] tabular-nums text-ink-2">
          {position !== null ? (
            <>
              <span className="font-semibold text-ink">{position}</span> of {int(total)}
            </>
          ) : (
            <>{int(total)} total</>
          )}
        </span>
        <Pager href={prevHref} dir="prev" />
        <Pager href={nextHref} dir="next" />
      </div>
    </div>
  );
}

function Pager({ href, dir }: { href: string | null; dir: "prev" | "next" }) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  const label = dir === "prev" ? "Previous creative" : "Next creative";
  const base = "inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface shadow-1 transition-colors";
  if (!href) {
    return (
      <span
        aria-disabled
        title={`No ${dir === "prev" ? "previous" : "next"} creative`}
        className={cn(base, "text-ink-3/40 cursor-not-allowed")}
      >
        <Icon className="w-4 h-4" />
      </span>
    );
  }
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={cn(base, "text-ink-2 hover:text-ink hover:bg-surface-2")}
    >
      <Icon className="w-4 h-4" />
    </Link>
  );
}
