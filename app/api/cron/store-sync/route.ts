import { cronRefusal } from "@/lib/cron-auth";
import { syncAllStores } from "@/lib/connector/sync";

/**
 * The nightly catch-up pull (vercel.json `crons`, 01:00 UTC = 04:00 Riyadh).
 * Webhook retries stop after about five and a half hours and any `4xx` drops
 * a batch, so the webhook alone would lose orders; this pull asks the
 * connector for everything changed since the last run.
 *
 * Public to the cookie gate; Vercel Cron authenticates with
 * `Authorization: Bearer <CRON_SECRET>`.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Leave room to record the outcome before the function is killed. */
const TIME_BUDGET_MS = 50_000;

export async function GET(req: Request): Promise<Response> {
  const refused = cronRefusal(req);
  if (refused) return refused;
  const stores = await syncAllStores({ deadlineMs: Date.now() + TIME_BUDGET_MS });
  const ok = stores.every((s) => s.ok);
  return Response.json({ ok, stores }, { status: ok ? 200 : 500 });
}
