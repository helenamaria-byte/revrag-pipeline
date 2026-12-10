import { NextResponse, connection } from "next/server";
import { hasDb, one } from "@/lib/db";
import { hasGemini } from "@/lib/gemini";

export async function GET() {
  await connection();
  const keys = {
    db: hasDb(),
    gemini: hasGemini(),
    gmail: !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD),
    auth: !!(process.env.APP_PASSWORD && process.env.SESSION_SECRET),
    cron: !!process.env.CRON_SECRET,
  };
  if (!keys.db) return NextResponse.json({ ...keys, counts: null, jobs: null, error: "DATABASE_URL not configured" });
  try {
    const counts = await one(
      `SELECT (SELECT count(*)::int FROM companies) AS companies,
         (SELECT count(*)::int FROM qualifications WHERE verdict='pass') AS pass,
         (SELECT count(*)::int FROM qualifications WHERE verdict='needs_review') AS needs_review,
         (SELECT count(*)::int FROM qualifications WHERE verdict='fail_below_bar') AS fail_below_bar,
         (SELECT count(*)::int FROM qualifications WHERE verdict='fail_no_data') AS fail_no_data,
         (SELECT count(*)::int FROM drafts WHERE status='draft') AS drafts_pending`,
    );
    const jobs = await one(
      `SELECT count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='running')::int AS running,
         count(*) FILTER (WHERE status='done')::int AS done, count(*) FILTER (WHERE status='error')::int AS error FROM jobs`,
    );
    return NextResponse.json({ ...keys, counts, jobs });
  } catch (e) {
    return NextResponse.json({ ...keys, counts: null, jobs: null, needs_setup: true, error: String((e as Error).message) });
  }
}
