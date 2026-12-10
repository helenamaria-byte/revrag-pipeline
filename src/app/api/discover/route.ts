import { hasDb } from "@/lib/db";
import { discoverFromCharts } from "@/lib/discover";

export const maxDuration = 300;

export async function POST() {
  if (!hasDb()) return Response.json({ error: "Database not configured" }, { status: 503 });
  try {
    const res = await discoverFromCharts();
    if ("error" in res) {
      const status = res.error === "Gemini not configured" ? 503 : 502;
      return Response.json(res, { status });
    }
    return Response.json(res);
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Discovery failed" }, { status: 500 });
  }
}
