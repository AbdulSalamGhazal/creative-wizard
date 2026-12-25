import { cronRefusal } from "@/lib/cron-auth";
import { sendAlerts } from "@/db/queries/alerts";

/**
 * The daily alerts (vercel.json `crons`, 05:00 UTC = 08:00 Riyadh): after the
 * night's order pull, before the day's work. Each thing is told once.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request): Promise<Response> {
  const refused = cronRefusal(req);
  if (refused) return refused;
  const brands = await sendAlerts();
  const ok = brands.every((b) => b.ok);
  return Response.json({ ok, brands }, { status: ok ? 200 : 500 });
}
