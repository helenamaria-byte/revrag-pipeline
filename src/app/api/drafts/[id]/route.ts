import { NextResponse } from "next/server";
import { one } from "@/lib/db";

const STATUSES = ["draft", "approved", "sent_manually", "discarded"];

// Drafts are only edited and approved here. Nothing in this app sends email.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    if (b.status !== undefined && !STATUSES.includes(b.status)) return NextResponse.json({ error: "invalid status" }, { status: 400 });
    const row = await one(
      `UPDATE drafts SET subject=COALESCE($2, subject), body=COALESCE($3, body), status=COALESCE($4, status), updated_at=now()
       WHERE id=$1 RETURNING id, company_id, contact_id, subject, body, insights_used, status, updated_at`,
      [Number(id), b.subject ?? null, b.body ?? null, b.status ?? null],
    );
    if (!row) return NextResponse.json({ error: "Draft not found" }, { status: 404 });
    if (b.status === "sent_manually") {
      await one(`UPDATE pipeline SET stage='contacted', updated_at=now() WHERE company_id=$1 AND stage IN ('new','qualified','researching','ready_to_contact')`, [row.company_id]);
    }
    return NextResponse.json(row);
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
