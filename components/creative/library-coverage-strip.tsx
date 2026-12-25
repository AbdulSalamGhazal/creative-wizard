import Link from "@/components/nav/link";
import { ArrowRight } from "lucide-react";
import { NA_STAGE, STAGE_SHORT, type CreativeStage } from "@/lib/funnel-stages";
import type { CoverageCount, LibraryCoverage } from "@/lib/library-coverage";
import { panelClass } from "@/components/ui/panel";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { video: "Video", slides: "Slides", image: "Image" };

/** How many angles show before the rest fold into "+N". */
const ANGLES_SHOWN = 6;

/**
 * The Library's coverage card (2026-12, Ads list 2.6/2.7; a card since
 * Studio): one column per vocabulary — angles, stages, types — with how many
 * creatives in the list carry each value. A zero is amber: that is the gap.
 * Angles run fewest first and fold past the first few. Angle and Type open
 * Breakdown in that view for the detail (with the product filter carried);
 * stages have no Breakdown view, so their heading stays plain.
 */
export function LibraryCoverageStrip({
  coverage,
  productIds,
}: {
  coverage: LibraryCoverage;
  productIds: string[];
}) {
  const breakdown = (view: "types" | "angles") => {
    const qs = new URLSearchParams({ view });
    if (productIds.length) qs.set("productIds", productIds.join(","));
    return `/trends/breakdown?${qs.toString()}`;
  };
  const hidden = Math.max(0, coverage.angles.length - ANGLES_SHOWN);

  return (
    <section aria-labelledby="library-coverage" className={panelClass()}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="library-coverage" className="text-base font-bold tracking-tight text-ink">
          Coverage
        </h2>
        <Link
          href={breakdown("angles")}
          className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
        >
          Open Breakdown
          <ArrowRight aria-hidden className="h-3.5 w-3.5" />
        </Link>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-x-5 @xl/main:gap-x-6">
        <Group title="Angle" href={breakdown("angles")}>
          {coverage.angles.length === 0 ? (
            <p className="text-xs text-ink-2">No angles yet</p>
          ) : (
            <Counts items={coverage.angles.slice(0, ANGLES_SHOWN)} label={(k) => k} />
          )}
          {hidden > 0 && (
            <Link
              href={breakdown("angles")}
              className="mt-1.5 inline-flex items-center gap-0.5 text-xs text-ink-2 hover:text-ink"
              title={`${hidden} more angles, on Breakdown`}
            >
              +{hidden}
              <ArrowRight aria-hidden className="h-3 w-3" />
            </Link>
          )}
        </Group>
        <Group title="Stage">
          <Counts
            items={coverage.stages}
            label={(k) => (k === "none" ? "None" : STAGE_SHORT[k as CreativeStage])}
            title={(k) => (k === "none" ? "No stage set" : k)}
            // N/A and None are not stages a team aims to fill: no amber.
            gap={(k) => k !== "none" && k !== NA_STAGE}
          />
        </Group>
        <Group title="Type" href={breakdown("types")}>
          <Counts items={coverage.types} label={(k) => TYPE_LABEL[k] ?? k} />
        </Group>
      </div>
    </section>
  );
}

function Group({
  title,
  href,
  children,
}: {
  title: string;
  href?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-xs font-semibold text-ink-2">
        {href ? (
          <Link href={href} className="underline-offset-2 hover:text-ink hover:underline">
            {title}
          </Link>
        ) : (
          title
        )}
      </h3>
      {children}
    </div>
  );
}

function Counts<K extends string>({
  items,
  label,
  title,
  gap = () => true,
}: {
  items: CoverageCount<K>[];
  label: (k: K) => string;
  title?: (k: K) => string;
  /** Whether a zero here is a gap (amber). */
  gap?: (k: K) => boolean;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="space-y-1.5">
      {items.map((i) => {
        const empty = i.count === 0 && gap(i.key);
        return (
          <li
            key={i.key}
            className="flex items-center justify-between gap-2 text-xs @xl/main:grid @xl/main:grid-cols-[5.5rem_minmax(0,1fr)_1.75rem]"
            title={title?.(i.key) ?? label(i.key)}
          >
            <span className={cn("truncate text-ink-2", empty && "text-warn")} dir="auto">
              {label(i.key)}
            </span>
            {/* A phone keeps the names and counts, three across; the bars need room. */}
            <span
              aria-hidden
              className={cn("hidden h-1.5 overflow-hidden rounded-full bg-surface-2 @xl/main:block", empty && "bg-warn/15")}
            >
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: `${(i.count / max) * 100}%` }}
              />
            </span>
            <span
              className={cn("text-right font-semibold tabular-nums", empty ? "text-warn" : "text-ink")}
            >
              {i.count}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
