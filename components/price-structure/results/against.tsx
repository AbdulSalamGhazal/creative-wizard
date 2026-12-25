"use client";

import type { Figure } from "@/price-structure/actual/results";
import { int0, money0, pct1 } from "@/price-structure/format";
import { Gap, GapPct, GapPts } from "./gap";

export type Kind = "share" | "money" | "count";
const show = (kind: Kind, v: number) => (kind === "share" ? pct1(v) : kind === "money" ? money0(v) : int0(v));

/** The plan beside a figure, and how far from it: "plan 40.2% · −3.4 pp". */
export function Against({ f, kind, lowerIsBetter = false }: { f: Pick<Figure, "value" | "plan">; kind: Kind; lowerIsBetter?: boolean }) {
  if (f.plan === null) return null;
  return (
    <span className="tabular-nums">
      plan {show(kind, f.plan)}
      {f.value !== null && (
        <>
          {" · "}
          {kind === "share" ? (
            <GapPts v={f.value - f.plan} lowerIsBetter={lowerIsBetter} />
          ) : f.plan > 0 ? (
            <GapPct v={f.value / f.plan - 1} />
          ) : (
            <Gap value={f.value - f.plan} text={money0(f.value - f.plan)} />
          )}
        </>
      )}
    </span>
  );
}
