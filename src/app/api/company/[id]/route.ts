import { NextResponse, after, connection } from "next/server";
import { backfillArchiveInstalls } from "@/lib/archive-backfill";
import { companyDetail } from "@/lib/queries";

export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    const { id } = await params;
    const d = await companyDetail(Number(id));
    if (!d) return NextResponse.json({ error: "Company not found" }, { status: 404 });
    // No downloads figure yet: look for an archived Play page after responding (bounded; misses are remembered for 7 days).
    if (d.downloads?.per_month == null) after(() => backfillArchiveInstalls({ companyId: Number(id), limit: 1, budgetMs: 25_000 }).catch(() => {}));
    return NextResponse.json(d);
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
