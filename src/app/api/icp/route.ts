import { connection } from "next/server";
import { hasDb } from "@/lib/db";
import { getIcp, saveIcp } from "@/lib/settings";
import { SEGMENTS, Icp } from "@/lib/constants";

export const maxDuration = 300;

function err(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function GET() {
  await connection();
  if (!hasDb()) return err("Database not configured", 503);
  try {
    return Response.json(await getIcp());
  } catch (e) {
    return err((e as Error)?.message ?? "Failed to load ICP", 500);
  }
}

export async function POST(req: Request) {
  if (!hasDb()) return err("Database not configured", 503);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("Invalid JSON body", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("Body must be an object", 400);

  const patch: Partial<Icp> = {};
  if (body.mau_bar !== undefined) {
    const v = Number(body.mau_bar);
    if (!Number.isInteger(v) || v <= 0) return err("mau_bar must be a positive integer", 400);
    patch.mau_bar = v;
  }
  if (body.segments !== undefined) {
    const keys = SEGMENTS.map((s) => s.key) as string[];
    if (!Array.isArray(body.segments) || body.segments.some((s) => typeof s !== "string" || !keys.includes(s)))
      return err(`segments must be a subset of: ${keys.join(", ")}`, 400);
    const segs = Array.from(new Set(body.segments as string[]));
    if (!segs.length) return err("Select at least one segment", 400);
    patch.segments = segs;
  }
  if (body.rank_boost_top_n !== undefined) {
    const v = Number(body.rank_boost_top_n);
    if (!Number.isInteger(v) || v <= 0 || v > 200) return err("rank_boost_top_n must be an integer between 1 and 200", 400);
    patch.rank_boost_top_n = v;
  }
  if (body.geography !== undefined) {
    if (typeof body.geography !== "string" || !body.geography.trim()) return err("geography must be a non-empty string", 400);
    patch.geography = body.geography.trim();
  }
  try {
    return Response.json(await saveIcp(patch));
  } catch (e) {
    return err((e as Error)?.message ?? "Failed to save ICP", 500);
  }
}
