import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { recomputeReadiness, blocking } from "@/lib/readiness";

const STATUSES = ["draft", "approved", "sent_manually", "discarded"];
const RETURNING = `RETURNING id, company_id, contact_id, subject, body, insights_used, status, updated_at, revision, reviewed_by, reviewed_at, use_case`;

// Drafts are only edited and approved here. Nothing in this app sends email.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    if (b.status !== undefined && !STATUSES.includes(b.status)) return NextResponse.json({ error: "invalid status" }, { status: 400 });
    const cur = await one<{ id: number; company_id: number; subject: string; body: string; status: string }>(
      `SELECT id, company_id, subject, body, status FROM drafts WHERE id=$1`,
      [Number(id)],
    );
    if (!cur) return NextResponse.json({ error: "Draft not found" }, { status: 404 });

    const subject = typeof b.subject === "string" ? b.subject : null;
    const body = typeof b.body === "string" ? b.body : null;
    const edited = (subject != null && subject !== cur.subject) || (body != null && body !== cur.body);

    if (b.status === "sent_manually") {
      if (cur.status !== "approved" && cur.status !== "sent_manually")
        return NextResponse.json({ error: "Only an approved draft can be marked as sent" }, { status: 400 });
      if (edited) return NextResponse.json({ error: "Approve the edited draft before marking it sent" }, { status: 400 });
      const r = await recomputeReadiness(cur.company_id);
      const blockers = blocking(r?.blockers).filter((x) => x !== "Draft not approved");
      if (blockers.length) return NextResponse.json({ error: "Account is not ready to contact", blockers }, { status: 400 });
    }

    let row;
    if (b.status === "approved") {
      // approve (optionally with final edits in the same request)
      row = await one(
        `UPDATE drafts SET subject=COALESCE($2, subject), body=COALESCE($3, body), status='approved',
           revision = revision + CASE WHEN $5::boolean THEN 1 ELSE 0 END,
           reviewed_at=now(), reviewed_by=$4, updated_at=now()
         WHERE id=$1 ${RETURNING}`,
        [cur.id, subject, body, String(b.reviewed_by || "reviewer").slice(0, 120), edited],
      );
    } else if (edited) {
      // any content change sends the draft back to review
      row = await one(
        `UPDATE drafts SET subject=COALESCE($2, subject), body=COALESCE($3, body),
           status = CASE WHEN $4::text = 'discarded' THEN 'discarded' ELSE 'draft' END,
           revision = revision + 1, reviewed_at=NULL, reviewed_by=NULL, updated_at=now()
         WHERE id=$1 ${RETURNING}`,
        [cur.id, subject, body, b.status ?? null],
      );
    } else {
      row = await one(
        `UPDATE drafts SET status=COALESCE($2, status),
           reviewed_at = CASE WHEN $2::text = 'draft' THEN NULL ELSE reviewed_at END,
           reviewed_by = CASE WHEN $2::text = 'draft' THEN NULL ELSE reviewed_by END,
           updated_at=now()
         WHERE id=$1 ${RETURNING}`,
        [cur.id, b.status ?? null],
      );
    }
    if (b.status === "sent_manually") {
      await one(
        `UPDATE pipeline SET stage='contacted', updated_at=now() WHERE company_id=$1 AND stage IN ('new','qualified','researching','ready_to_contact')`,
        [cur.company_id],
      );
    }
    const readiness = await recomputeReadiness(cur.company_id);
    return NextResponse.json({ ...row, readiness });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
