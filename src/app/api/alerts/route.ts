import { connection } from "next/server";
import { hasDb, q } from "@/lib/db";

export const maxDuration = 300;

export async function GET() {
  await connection();
  if (!hasDb()) return Response.json({ error: "Database not configured" }, { status: 503 });
  try {
    const alerts = await q(
      `SELECT a.id, a.title, a.url, a.snippet, a.alert_query, a.received_at, a.company_id, c.name AS company_name
       FROM alerts a LEFT JOIN companies c ON c.id = a.company_id
       ORDER BY a.received_at DESC NULLS LAST, a.id DESC
       LIMIT 200`,
    );
    return Response.json({ alerts });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Failed to load alerts" }, { status: 500 });
  }
}
