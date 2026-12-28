"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { CircleHelp } from "lucide-react";
import { setExplanationMode } from "@/app/actions/user-prefs";
import { safeAction } from "@/lib/action-failure";
import { toastActionFailure } from "@/lib/action-toast";
import { EXPLANATIONS, type ExplainKey, type ExplainStep } from "@/lib/explain/catalog";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

/** What a pressed number hands the panel. */
export interface ExplainRequest {
  k: ExplainKey;
  /** The number as the page shows it. */
  value?: string;
  /** The parts it was worked out from, with this page's own values. */
  steps?: readonly ExplainStep[];
}

interface ExplainModeValue {
  on: boolean;
  setOn: (next: boolean) => void;
  explain: (request: ExplainRequest) => void;
}

// Outside the dashboard (sign-in, the refusal pages) there is no provider:
// the mode reads as off and a wrapped number is just the number.
const ExplainModeContext = createContext<ExplainModeValue>({
  on: false,
  setOn: () => {},
  explain: () => {},
});

export function useExplainMode(): ExplainModeValue {
  return useContext(ExplainModeContext);
}

const WIDE_QUERY = "(min-width: 640px)";
function subscribeWide(cb: () => void): () => void {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}
const readWide = (): boolean => window.matchMedia(WIDE_QUERY).matches;

/**
 * Explanation mode (2026-12-28, the user's "numbers as doors" pick). One
 * switch per person, in the account menu. Off: no number carries an
 * explanation, and the page is exactly the page. On: every wrapped number
 * (`<Explain>`) is highlighted and opens ONE panel that says how it was worked
 * out: beside the page on a desktop, from the bottom on a phone.
 *
 * `saved` is the person's stored choice, read by the dashboard layout. A flip
 * shows at once and is written behind it; a failed write flips back and says
 * so. Nothing re-renders the layout: the provider IS the state.
 */
export function ExplainModeProvider({
  saved,
  children,
}: {
  saved: boolean;
  children: ReactNode;
}) {
  const [on, setOnState] = useState(saved);
  useEffect(() => setOnState(saved), [saved]);
  const [request, setRequest] = useState<ExplainRequest | null>(null);
  const [, startTransition] = useTransition();

  const setOn = useCallback((next: boolean) => {
    setOnState(next);
    if (!next) setRequest(null);
    startTransition(async () => {
      const res = await safeAction(() => setExplanationMode(next));
      if (!res.ok) {
        setOnState(!next);
        toastActionFailure(res, "Couldn't save explanation mode");
      }
    });
  }, []);

  const value = useMemo<ExplainModeValue>(
    () => ({ on, setOn, explain: setRequest }),
    [on, setOn],
  );

  return (
    <ExplainModeContext.Provider value={value}>
      {children}
      {on && <ExplainBar onTurnOff={() => setOn(false)} />}
      <ExplainPanel request={on ? request : null} onClose={() => setRequest(null)} />
    </ExplainModeContext.Provider>
  );
}

/**
 * The strip that says the mode is on, with the way out. Sits where the
 * shortcut hint strip sits, one layer under it. Left out of screenshots.
 */
function ExplainBar({ onTurnOff }: { onTurnOff: () => void }) {
  return (
    <div
      data-screenshot-exclude
      className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--tabbar,0px))] z-40 flex justify-center px-[var(--gutter)]"
    >
      <div
        role="status"
        className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-popover py-1.5 pr-1.5 pl-4 text-xs text-ink-2 shadow-2"
      >
        <span className="flex items-center gap-1.5 font-medium text-ink">
          <CircleHelp aria-hidden className="size-4 text-module-ink" />
          Explanation mode
        </span>
        <span className="hidden sm:inline">Press any highlighted number</span>
        <Button type="button" size="xs" variant="secondary" onClick={onTurnOff}>
          Turn off
        </Button>
      </div>
    </div>
  );
}

/** The one panel every number opens. */
function ExplainPanel({
  request,
  onClose,
}: {
  request: ExplainRequest | null;
  onClose: () => void;
}) {
  const wide = useSyncExternalStore(subscribeWide, readWide, () => true);
  // Keep the last one while the sheet slides shut, so it does not empty first.
  const [last, setLast] = useState<ExplainRequest | null>(request);
  useEffect(() => {
    if (request) setLast(request);
  }, [request]);
  const shown = request ?? last;
  const entry = shown ? EXPLANATIONS[shown.k] : null;

  return (
    <Sheet open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        className={wide ? "sm:max-w-md" : "max-h-[80dvh]"}
        data-screenshot-exclude
      >
        {shown && entry && (
          <div className="flex min-h-0 flex-col overflow-y-auto">
            <SheetHeader className="gap-1 p-5 pr-12">
              <p className="text-eyebrow text-module-ink">How this is worked out</p>
              <SheetTitle>{entry.title}</SheetTitle>
              {shown.value && (
                <p className="text-3xl font-bold tabular-nums tracking-tight text-ink">
                  <bdi>{shown.value}</bdi>
                </p>
              )}
            </SheetHeader>
            <div className="flex flex-col gap-4 px-5 pb-5">
              <SheetDescription className="text-sm leading-relaxed text-ink">
                {entry.text}
              </SheetDescription>
              {shown.steps && shown.steps.length > 0 && (
                <dl className="flex flex-col rounded-md bg-surface-2 px-3 py-1 text-sm">
                  {shown.steps.map((step) => (
                    <div
                      key={step.label}
                      className="flex items-baseline justify-between gap-4 border-b border-line py-2 last:border-b-0"
                    >
                      <dt className="text-ink-2">{step.label}</dt>
                      <dd className="text-right font-medium tabular-nums text-ink">
                        <bdi>{step.value}</bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
