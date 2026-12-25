import { can, requireAuth } from "@/lib/auth";
import { listApiTokens } from "@/lib/api-token";
import { listOauthGrants } from "@/lib/oauth";
import { topicsFor } from "@/lib/mcp/topics";
import { PageShell } from "@/components/layout/page-shell";
import { PageHeader } from "@/components/layout/page-header";
import { ApiTokenManager } from "@/components/account/api-token-manager";
import { ConnectClaude, TokenSnippets } from "@/components/account/mcp-connect-panel";
import { OauthGrants } from "@/components/account/oauth-grants";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { Panel } from "@/components/ui/panel";
import { int, isoDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata = { title: "Connect your AI" };

/**
 * Connect your AI (2026-12-25; it was "API access"): the three steps for
 * Claude first, what it can read, what is connected, and everything that needs
 * a token folded under "Other apps". Self-serve — every member connects their
 * OWN, and it reads exactly the brands and pages they can open.
 */
export default async function ConnectAiPage() {
  const me = await requireAuth();
  // Two reads, deliberately serial — `lib/db.ts` is `max: 1`, so Promise.all
  // would buy nothing here.
  const tokens = await listApiTokens(me.id);
  const grants = await listOauthGrants(me.id);
  const topics = topicsFor((p) => can(me, p));

  return (
    <PageShell width="admin">
      <PageHeader
        eyebrow="Account"
        title="Connect your AI"
        info="It acts as you: it reads only the brands and pages you can open, and it can never change anything."
      />

      <ConnectClaude />

      <Panel padding="none">
        <h2 className="px-4 pb-2 pt-4 text-base font-bold tracking-tight text-ink sm:px-5">What it can read</h2>
        <ul className="divide-y divide-line pb-2">
          {topics.map((t) => (
            <li key={t.label} className="grid gap-x-4 gap-y-0.5 px-4 py-2.5 text-sm sm:px-5 sm:grid-cols-[14rem_1fr]">
              <span className="font-medium text-ink">{t.label}</span>
              <span className="text-ink-2">“{t.ask}”</span>
            </li>
          ))}
        </ul>
      </Panel>

      <OauthGrants
        grants={grants.map((g) => ({
          familyId: g.familyId,
          clientName: g.clientName,
          createdAt: isoDate(g.createdAt),
          lastUsedAt: g.lastUsedAt ? isoDate(g.lastUsedAt) : null,
        }))}
      />

      <CollapsibleSection
        title="Other apps"
        subtitle={tokens.length > 0 ? `${int(tokens.length)} token${tokens.length === 1 ? "" : "s"}` : undefined}
      >
        <div className="space-y-4">
          <ApiTokenManager
            tokens={tokens.map((t) => ({
              id: t.id,
              name: t.name,
              prefix: t.prefix,
              createdAt: isoDate(t.createdAt),
              lastUsedAt: t.lastUsedAt ? isoDate(t.lastUsedAt) : null,
            }))}
          />
          <TokenSnippets />
        </div>
      </CollapsibleSection>
    </PageShell>
  );
}
