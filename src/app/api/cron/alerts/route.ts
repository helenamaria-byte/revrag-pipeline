import { connection } from "next/server";
import { hasDb } from "@/lib/db";
import { isCronAuthorized } from "@/lib/auth";
import { ingestAlerts } from "@/lib/alerts";

export const maxDuration = 300;

export async function GET(req: Request) {
  await connection();
  if (!isCronAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasDb()) return Response.json({ error: "Database not configured" }, { status: 503 });
  try {
    const res = await ingestAlerts();
    if ("error" in res) {
      const status = res.error === "Gmail not configured" ? 503 : 502;
      return Response.json(res, { status });
    }
    return Response.json({ ok: true, ...res });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Alert sync failed" }, { status: 500 });
  }
}
