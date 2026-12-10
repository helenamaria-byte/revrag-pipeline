import { NextResponse, connection } from "next/server";
import { companyDetail } from "@/lib/queries";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  try {
    const { id } = await params;
    const d = await companyDetail(Number(id));
    if (!d) return NextResponse.json({ error: "Company not found" }, { status: 404 });
    return NextResponse.json(d);
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
