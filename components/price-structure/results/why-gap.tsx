import Link from "@/components/nav/link";
import { cn } from "@/lib/utils";
import type { BridgeStep } from "@/price-structure/actual/engine";
import type { ResultsModel } from "@/price-structure/actual/results";
import { money0 } from "@/price-structure/format";
import { SectionCard } from "../section-card";
import { StepBars, type StepBar } from "./step-bars";

const LABEL: Record<BridgeStep["key"], string> = {
  plan: "Planned CML",
  volume: "Orders",
  mix: "Product mix",
  delivery: "Delivery",
  price: "Prices sold",
  cogs: "Unit costs",
  ads: "Ads",
  extraCosts: "Extra costs",
  notInPlan: "Not in the plan",
  actual: "Real CML",
};
const TIP: Partial<Record<BridgeStep["key"], string>> = {
  volume: "More or fewer orders of the planned products, at the plan's mix and prices",
  mix: "Other products, discounts or multi-unit orders than the plan's shares",
  delivery: "More or fewer of the orders delivered than planned",
  price: "What each delivered order brought in, against the plan's price",
  cogs: "The unit cost on each order's day, against the plan's",
  ads: "Ad spend against the plan's",
  extraCosts: "Budget's extra costs against the plan's",
  notInPlan: "Shipping and COD fees, and products or ways of selling the plan doesn't have",
};
/** The step as the reason in a sentence, when it cost money and when it added some. */
const BECAUSE: Partial<Record<BridgeStep["key"], [worse: string, better: string]>> = {
  volume: ["there were fewer orders", "there were more orders"],
  mix: ["less profitable products and offers sold", "more profitable products and offers sold"],
  delivery: ["fewer orders were delivered", "more orders were delivered"],
  price: ["orders sold for less", "orders sold for more"],
  cogs: ["products cost more", "products cost less"],
  ads: ["ads cost more", "ads cost less"],
  extraCosts: ["extra costs were higher", "extra costs were lower"],
  notInPlan: ["products outside the plan lost money", "products outside the plan sold"],
};

const TITLE = "From the plan to what happened";

/** The biggest step that pushed the same way as the whole gap. */
function biggestReason(steps: readonly BridgeStep[]): { gap: number; step: BridgeStep | null } {
  const at = (k: BridgeStep["key"]) => steps.find((s) => s.key === k)?.value ?? 0;
  const gap = at("actual") - at("plan");
  const same = steps.filter((s) => s.key !== "plan" && s.key !== "actual" && Math.sign(s.value) === Math.sign(gap));
  return { gap, step: same.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0] ?? null };
}

/** Whether this card has something to say: no plan and a missing cost are said elsewhere. */
export const explainsGap = (model: ResultsModel) => model.bridgeUnavailable !== "no-plan" && model.bridgeUnavailable !== "incomplete";

/** From the plan's CML to the real one, step by step, the biggest reason said first. */
export function WhyGap({ model }: { model: ResultsModel }) {
  if (!explainsGap(model)) return null;
  if (!model.bridge) {
    return (
      <SectionCard title={TITLE}>
        <p className="text-sm text-ink-2">
          Nothing sold the way the plan sells it.{" "}
          <Link href="/price-structure/lab" className="text-module-ink hover:underline">
            Check the products&rsquo; Store links in the Lab
          </Link>
        </p>
      </SectionCard>
    );
  }
  const { gap, step } = biggestReason(model.bridge);
  const because = step ? BECAUSE[step.key]?.[step.value < 0 ? 0 : 1] : null;
  const bars: StepBar[] = model.bridge.map((s) => ({
    key: s.key,
    label: LABEL[s.key],
    title: TIP[s.key],
    value: s.value,
    kind: s.key === "plan" || s.key === "actual" ? "total" : "step",
    color: s.key === "actual" ? "var(--ink-2)" : s.key === "plan" ? undefined : s.value >= 0 ? "var(--ahead)" : "var(--behind)",
    strong: s.key === "actual",
  }));
  return (
    <SectionCard title={TITLE} subtitle="CML in SAR">
      <p className="mb-4 text-base font-semibold text-ink">
        {Math.round(gap) === 0 ? (
          "CML is on plan."
        ) : (
          <>
            CML is <span className={cn("tabular-nums", gap < 0 ? "text-behind" : "text-ahead")}>
              {money0(Math.abs(gap))} SAR {gap < 0 ? "under" : "over"} the plan
            </span>
            {because && step && (
              <>
                , mostly because {because} (<span className="tabular-nums">{step.value > 0 ? "+" : ""}{money0(step.value)}</span>)
              </>
            )}
            .
          </>
        )}
      </p>
      <StepBars bars={bars} signed />
    </SectionCard>
  );
}
