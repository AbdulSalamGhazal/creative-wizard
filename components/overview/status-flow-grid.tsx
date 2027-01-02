import { PlatformLogo } from "@/components/platform/platform-logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Explain } from "@/components/explain/explain";
import { StatusFlowDiagram } from "@/components/overview/status-flow-diagram";
import { STATUS_DOT } from "@/lib/creative-status";
import { int } from "@/lib/format";
import Link from "@/components/nav/link";
import { PLATFORM_LABEL } from "@/lib/palette";
import type { StatusFlowScope } from "@/db/queries/creative-status";

/**
 * Four status-flow diagrams, two by two — one per platform (Instagram / Facebook
 * / TikTok / Snapchat) by default, or one per top-spend campaign when a single
 * platform is filtered. No all-platforms roll-up, so the "Pause → New" illusion
 * (an artifact of squashing 5 platforms into one word) can't appear.
 */
export function StatusFlowGrid({
  scopes,
  dimension,
  breakoutNoun = "ad set",
  hrefs,
}: {
  scopes: StatusFlowScope[];
  dimension: "platform" | "campaign";
  /** What the pinned-platform breakout is by: "campaign" or "ad set". */
  breakoutNoun?: string;
  /** Each breakout row's own page, by key — a platform has none. */
  hrefs?: Record<string, string>;
}) {
  const labelFor = (key: string) =>
    dimension === "platform"
      ? PLATFORM_LABEL[key as keyof typeof PLATFORM_LABEL] ?? key
      : key;
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle>
          <Explain k="ads.statusFlow">Status flow</Explain>
        </CardTitle>
        <span className="text-[11px] text-ink-2 font-normal">
          {dimension === "campaign" ? `top ${breakoutNoun}s · ` : "by platform · "}
          start of period → now
        </span>
      </CardHeader>
      <CardContent>
        {scopes.length === 0 ? (
          <div className="min-h-[140px] flex items-center justify-center text-ink-3 text-sm">
            No status data in this window.
          </div>
        ) : (
          <div className="@container">
          <div className="grid grid-cols-1 @lg:grid-cols-2 gap-x-4 gap-y-4">
            {scopes.map((sc) => (
              <div key={sc.key} className="min-w-0">
                {hrefs?.[sc.key] ? (
                  <Link
                    prefetch="intent"
                    href={hrefs[sc.key]!}
                    className="block truncate text-xs font-semibold text-ink-2 no-underline transition-colors hover:text-ink"
                    title={labelFor(sc.key)}
                    dir="auto"
                  >
                    {labelFor(sc.key)}
                  </Link>
                ) : (
                  <span
                    className="block truncate text-xs font-semibold text-ink"
                    title={labelFor(sc.key)}
                  >
                    {dimension === "platform" && <PlatformLogo platform={sc.key} className="mr-1.5" />}
                    {labelFor(sc.key)}
                  </span>
                )}
                {sc.data.untouchedNew > 0 ? (
                  <span className="flex items-center gap-1.5 text-[10px] text-ink-2 mt-0.5 mb-1">
                    <span
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ background: STATUS_DOT.new }}
                    />
                    +{int(sc.data.untouchedNew)}{" "}
                    {dimension === "campaign" ? `not in ${breakoutNoun}` : "never ran"} ·
                    New
                  </span>
                ) : (
                  <span className="block h-[18px]" />
                )}
                <StatusFlowDiagram data={sc.data} />
              </div>
            ))}
          </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
