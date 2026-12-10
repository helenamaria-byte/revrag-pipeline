import { NextResponse, connection } from "next/server";
import { q, one } from "@/lib/db";

export async function GET() {
  await connection();
  try {
    const counts = await one(
      `SELECT count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='running')::int AS running,
         count(*) FILTER (WHERE status='done')::int AS done, count(*) FILTER (WHERE status='error')::int AS error FROM jobs`,
    );
    const recent = await q(
      `SELECT j.id, c.name AS company, j.step, j.status, j.error, j.updated_at FROM jobs j JOIN companies c ON c.id=j.company_id
       WHERE j.status <> 'cancelled' ORDER BY j.updated_at DESC LIMIT 30`,
    );
    return NextResponse.json({ counts, recent });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
