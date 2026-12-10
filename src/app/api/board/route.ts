import { NextResponse, connection } from "next/server";
import { q } from "@/lib/db";
import { PIPELINE_STAGES } from "@/lib/constants";
import { recomputeReadiness, blocking } from "@/lib/readiness";

export async function GET() {
  await connection();
  try {
    const companies = await q(
      `SELECT c.id, c.name, c.segment, COALESCE(p.stage,'new') AS stage, p.owner, p.notes, COALESCE(p.blockers,'[]'::jsonb) AS blockers, s.total::float AS score_total, ql.verdict
       FROM companies c LEFT JOIN pipeline p ON p.company_id=c.id LEFT JOIN scores s ON s.company_id=c.id
       LEFT JOIN qualifications ql ON ql.company_id=c.id
       ORDER BY s.total DESC NULLS LAST, c.name`,
    );
    return NextResponse.json({ companies });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const id = Number(b.company_id);
    if (!id) return NextResponse.json({ error: "company_id required" }, { status: 400 });
    if (b.stage !== undefined && !(PIPELINE_STAGES as readonly string[]).includes(b.stage))
      return NextResponse.json({ error: "invalid stage" }, { status: 400 });
    if (b.stage === "ready_to_contact") {
      const r = await recomputeReadiness(id);
      const blockers = blocking(r?.blockers);
      if (blockers.length) return NextResponse.json({ error: "Not ready to contact", blockers }, { status: 400 });
    }
    await q(
      `INSERT INTO pipeline(company_id, stage, owner, notes) VALUES ($1, COALESCE($2,'new'), $3, $4)
       ON CONFLICT (company_id) DO UPDATE SET stage=COALESCE($2, pipeline.stage), owner=COALESCE($3, pipeline.owner),
         notes=COALESCE($4, pipeline.notes), updated_at=now()`,
      [id, b.stage ?? null, b.owner ?? null, b.notes ?? null],
    );
    // manual stages (contacted/meeting/won/lost) are kept; others are re-derived from readiness
    const readiness = await recomputeReadiness(id);
    return NextResponse.json({ ok: true, readiness });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
