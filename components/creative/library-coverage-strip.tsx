import Link from "@/components/nav/link";
import { ArrowRight } from "lucide-react";
import { NA_STAGE, STAGE_SHORT, type CreativeStage } from "@/lib/funnel-stages";
import type { CoverageCount, LibraryCoverage } from "@/lib/library-coverage";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { video: "Video", slides: "Slides", image: "Image" };

/** How many angles show before the rest fold into "+N". */
const ANGLES_SHOWN = 6;

/**
 * The Library's coverage strip (2026-12, Ads list 2.6/2.7): one line per
 * vocabulary — types, stages, angles — with how many creatives in the list
 * carry each value. A zero is amber: that is the gap. Angles run fewest
 * first and fold past the first few. Types and Angles open Breakdown in that
 * view for the detail (with the product filter carried); stages have no
 * Breakdown view, so their label stays plain.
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
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      <GroupLabel href={breakdown("types")}>Types</GroupLabel>
      <Counts items={coverage.types} label={(k) => TYPE_LABEL[k] ?? k} />

      <GroupLabel>Stages</GroupLabel>
      <Counts
        items={coverage.stages}
        label={(k) => (k === "none" ? "None" : STAGE_SHORT[k as CreativeStage])}
        title={(k) => (k === "none" ? "No stage set" : k)}
        // N/A and None are not stages a team aims to fill: no amber.
        gap={(k) => k !== "none" && k !== NA_STAGE}
      />

      <GroupLabel href={breakdown("angles")}>Angles</GroupLabel>
      {coverage.angles.length === 0 ? (
        <dd className="text-ink-3">No angles yet</dd>
      ) : (
        <Counts
          items={coverage.angles.slice(0, ANGLES_SHOWN)}
          label={(k) => k}
          more={
            hidden > 0 ? (
              <Link
                href={breakdown("angles")}
                className="inline-flex items-center gap-0.5 text-ink-2 hover:text-ink"
                title={`${hidden} more angles, on Breakdown`}
              >
                +{hidden}
                <ArrowRight className="w-3 h-3" />
              </Link>
            ) : null
          }
        />
      )}
    </dl>
  );
}

function GroupLabel({ href, children }: { href?: string; children: React.ReactNode }) {
  return (
    <dt className="text-ink-3 leading-5">
      {href ? (
        <Link href={href} className="hover:text-ink underline-offset-2 hover:underline">
          {children}
        </Link>
      ) : (
        children
      )}
    </dt>
  );
}

function Counts<K extends string>({
  items,
  label,
  title,
  gap = () => true,
  more,
}: {
  items: CoverageCount<K>[];
  label: (k: K) => string;
  title?: (k: K) => string;
  /** Whether a zero here is a gap (amber). */
  gap?: (k: K) => boolean;
  more?: React.ReactNode;
}) {
  return (
    <dd className="flex flex-wrap items-center gap-x-3 gap-y-0.5 leading-5 min-w-0">
      {items.map((i) => {
        const empty = i.count === 0 && gap(i.key);
        return (
        <span
          key={i.key}
          className="inline-flex items-baseline gap-1 whitespace-nowrap"
          title={title?.(i.key)}
        >
          <span className={cn("text-ink-2", empty && "text-warn")} dir="auto">
            {label(i.key)}
          </span>
          <span className={cn("tabular-nums font-semibold", empty ? "text-warn" : "text-ink")}>
            {i.count}
          </span>
        </span>
        );
      })}
      {more}
    </dd>
  );
}
