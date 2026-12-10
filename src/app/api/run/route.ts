import { NextResponse } from "next/server";
import { q, one } from "@/lib/db";
import { getIcp } from "@/lib/settings";
import { enqueueCompanies } from "@/lib/pipeline";
import { SEGMENTS } from "@/lib/constants";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const base = await getIcp();
    const valid = new Set<string>(SEGMENTS.map((s) => s.key));
    const segments: string[] = Array.isArray(body.segments) && body.segments.length
      ? body.segments.filter((s: string) => valid.has(s)) : base.segments;
    const mau_bar = Number(body.mau_bar) > 0 ? Math.round(Number(body.mau_bar)) : base.mau_bar;
    const icp = { ...base, segments, mau_bar };
    const run = await one<{ id: number }>(`INSERT INTO runs(icp) VALUES ($1) RETURNING id`, [JSON.stringify(icp)]);
    let ids: number[];
    if (Array.isArray(body.company_ids) && body.company_ids.length) {
      ids = body.company_ids.map(Number).filter(Boolean);
    } else {
      ids = (await q<{ id: number }>(`SELECT id FROM companies WHERE segment = ANY($1) ORDER BY id`, [segments])).map((r) => r.id);
    }
    const enqueued = await enqueueCompanies(run!.id, ids);
    return NextResponse.json({ run_id: run!.id, enqueued });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
