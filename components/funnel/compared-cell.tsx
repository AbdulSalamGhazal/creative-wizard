import { ChangeText } from "@/components/funnel/change-text";

/** A figure with its change against the compared dates under it. Nothing
 *  compared: the figure alone. */
export function ComparedCell({
  now,
  before,
  compared,
  fmt,
  tone,
  marked = false,
  hint,
  className = "text-ink",
}: {
  now: number | null;
  before: number | null | undefined;
  compared: boolean;
  fmt: (v: number | null) => string;
  /** Which way is better; `flat` for spend, which is neither. */
  tone: "rate" | "up" | "down" | "flat";
  /** In the step that fell the most: a fall past a tenth takes its amber. */
  marked?: boolean;
  hint?: string;
  className?: string;
}) {
  const fell = marked && now !== null && !!before && now / before - 1 < -0.1;
  return (
    <span className={className} title={hint}>
      {fmt(now)}
      {compared && now !== null && (
        <ChangeText now={now} before={before} tone={fell ? "fell" : tone} />
      )}
    </span>
  );
}
