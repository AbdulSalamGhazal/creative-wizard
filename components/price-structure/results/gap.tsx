import { int0, money0, pp1, signedPct1 } from "@/price-structure/format";

/**
 * A signed gap against the plan in the direction colour, as Budget says it:
 * blue when better than plan, amber when worse. `lowerIsBetter` for a cost's
 * share. The words stay for screen readers.
 */
export function Gap({ value, text, lowerIsBetter = false }: { value: number | null; text: string; lowerIsBetter?: boolean }) {
  if (value === null || !Number.isFinite(value)) return null;
  const good = /[1-9]/.test(text) ? value > 0 !== lowerIsBetter : null;
  return (
    <span className={good === null ? "tabular-nums" : good ? "tabular-nums text-ahead" : "tabular-nums text-behind"}>
      {text}
      {good !== null && <span className="sr-only">{good ? " better than plan" : " worse than plan"}</span>}
    </span>
  );
}

const signed = (v: number, text: string) => (Math.round(v) > 0 ? `+${text}` : text);

export const GapPts = ({ v, lowerIsBetter }: { v: number | null; lowerIsBetter?: boolean }) => <Gap value={v} text={pp1(v)} lowerIsBetter={lowerIsBetter} />;
export const GapPct = ({ v }: { v: number | null }) => <Gap value={v} text={signedPct1(v)} />;
export const GapMoney = ({ v }: { v: number }) => <Gap value={v} text={signed(v, money0(Math.round(v) || 0))} />;
export const GapCount = ({ v }: { v: number }) => <Gap value={v} text={signed(v, int0(Math.round(v) || 0))} />;
