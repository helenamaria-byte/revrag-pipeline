import { NextResponse, connection } from "next/server";
import { one } from "@/lib/db";
import { listCompanies } from "@/lib/queries";
import { SEGMENTS } from "@/lib/constants";

export async function GET(req: Request) {
  await connection();
  try {
    const u = new URL(req.url);
    const split = (k: string) => (u.searchParams.get(k) || "").split(",").map((s) => s.trim()).filter(Boolean);
    const companies = await listCompanies({ segments: split("segment"), verdicts: split("verdict") });
    return NextResponse.json({ companies });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = String(body.name ?? "").trim();
    const segment = String(body.segment ?? "");
    if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });
    if (!SEGMENTS.some((s) => s.key === segment)) return NextResponse.json({ error: "unknown segment" }, { status: 400 });
    const aliases: string[] = Array.isArray(body.aliases) ? body.aliases.map(String).filter(Boolean) : [name];
    const row = await one<{ id: number }>(
      `INSERT INTO companies(name, segment, aliases, origin) VALUES ($1,$2,$3,'manual')
       ON CONFLICT (name) DO UPDATE SET segment=EXCLUDED.segment RETURNING id`,
      [name, segment, aliases],
    );
    await one(`INSERT INTO pipeline(company_id, stage) VALUES ($1,'new') ON CONFLICT DO NOTHING`, [row!.id]);
    return NextResponse.json({ id: row!.id });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
