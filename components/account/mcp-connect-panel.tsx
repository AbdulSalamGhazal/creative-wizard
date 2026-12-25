"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";

/**
 * How to connect. TWO PATHS, and the order is the recommendation: sign-in
 * (OAuth 2.1 — paste the URL, approve the window, no secret to store) is the
 * page's first thing; the personal-token snippets sit under "Other apps", for
 * clients that can't do a browser sign-in.
 *
 * The token path is NOT deprecated copy: `mcp-remote` and the desktop clients
 * register `http://localhost` callbacks, which this authorization server refuses
 * on purpose (https only), so a key is the right answer there — see lib/oauth.ts.
 */

// The Streamable-HTTP endpoint. mcp-handler serves the transport at
// `<basePath>/mcp`, so with the route under /api/mcp this is /api/mcp/mcp.
const MCP_URL = "https://creative.urjwan.com/api/mcp/mcp";

const SNIPPETS: { label: string; hint?: string; code: string }[] = [
  {
    label: "Claude Code (CLI)",
    code: `claude mcp add --transport http wizard ${MCP_URL} \\
  --header "Authorization: Bearer YOUR_TOKEN"`,
  },
  {
    label: "Cursor and other desktop apps (config file)",
    hint: "Add it under mcpServers in the app's JSON config.",
    code: `{
  "mcpServers": {
    "wizard": {
      "command": "npx",
      "args": [
        "-y", "mcp-remote", "${MCP_URL}",
        "--header", "Authorization:Bearer YOUR_TOKEN"
      ]
    }
  }
}`,
  },
  {
    label: "ChatGPT (developer-mode connector)",
    hint: "Add a connector, paste the URL, then choose a custom header.",
    code: `URL:    ${MCP_URL}
Header: Authorization: Bearer YOUR_TOKEN`,
  },
  {
    label: "Anything else (curl)",
    code: `curl -s ${MCP_URL} \\
  -H "Authorization: Bearer YOUR_TOKEN" \\
  -H "Content-Type: application/json" \\
  -H "Accept: application/json, text/event-stream" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`,
  },
];

/** The three steps for Claude — web, desktop or phone. */
export function ConnectClaude() {
  return (
    <Panel>
      <h2 className="text-base font-bold tracking-tight text-ink">Connect Claude</h2>
      <ol className="mt-3 space-y-3">
        <Step n={1}>
          <p>In Claude, open Settings → Connectors and add a custom connector with this address:</p>
          <div className="mt-1.5 flex min-w-0 items-center gap-2">
            <code className="min-w-0 truncate rounded-md bg-surface-2 px-3 py-1.5 font-code text-xs text-ink">
              {MCP_URL}
            </code>
            <CopyButton label="the address" text={MCP_URL} />
          </div>
        </Step>
        <Step n={2}>A Wizard window opens. Sign in if it asks you to.</Step>
        <Step n={3}>Approve, then ask Claude about your brand.</Step>
      </ol>
    </Panel>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3 text-sm text-ink-2">
      <span
        aria-hidden
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-module-soft-2 text-xs font-bold tabular-nums text-module-ink"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">{children}</div>
    </li>
  );
}

/** Apps that sign in with a token in a header, not a browser window. */
export function TokenSnippets() {
  return (
    <Panel className="space-y-4">
      <p className="text-xs text-ink-2">
        Replace <code className="font-code text-ink">YOUR_TOKEN</code> with a token from above.
      </p>
      {SNIPPETS.map((s) => (
        <div key={s.label} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">{s.label}</h3>
            <CopyButton label={s.label} text={s.code} />
          </div>
          {s.hint && <p className="text-xs text-ink-2">{s.hint}</p>}
          <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-ink-2">
            <code className="font-code">{s.code}</code>
          </pre>
        </div>
      ))}
    </Panel>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied");
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Select it and copy it yourself.");
    }
  }
  return (
    <Button type="button" variant="outline" size="xs" onClick={copy} aria-label={`Copy ${label}`}>
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}
