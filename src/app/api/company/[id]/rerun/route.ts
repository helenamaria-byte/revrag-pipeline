import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { getIcp } from "@/lib/settings";
import { enqueueCompanies } from "@/lib/pipeline";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const icp = await getIcp();
    const run = await one<{ id: number }>(`INSERT INTO runs(icp) VALUES ($1) RETURNING id`, [JSON.stringify(icp)]);
    const enqueued = await enqueueCompanies(run!.id, [Number(id)]);
    return NextResponse.json({ enqueued, run_id: run!.id });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
