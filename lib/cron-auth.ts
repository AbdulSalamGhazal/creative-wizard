import { createHash } from "node:crypto";
import { timingSafeEqualHex } from "@/lib/crypto";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Null for Vercel Cron's own call (`Authorization: Bearer <CRON_SECRET>`),
 * else the refusal to return. The cron routes are public to the cookie gate,
 * so this is their only door.
 */
export function cronRefusal(req: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "not_configured" }, { status: 503 });
  // Hash both sides so the comparison is constant-time at any length.
  if (!timingSafeEqualHex(sha(req.headers.get("authorization") ?? ""), sha(`Bearer ${secret}`))) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}
