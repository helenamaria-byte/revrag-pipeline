import { NextResponse } from "next/server";
import { migrate } from "@/lib/db";
import { seedCompanies } from "@/lib/seed";

export const maxDuration = 300;

export async function POST() {
  try {
    const applied = await migrate();
    const seeded = await seedCompanies();
    return NextResponse.json({ applied, seeded });
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
