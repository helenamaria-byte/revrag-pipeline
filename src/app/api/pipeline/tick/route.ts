import { NextResponse } from "next/server";
import { tick } from "@/lib/pipeline";

export const maxDuration = 300;

export async function POST() {
  try {
    return NextResponse.json(await tick());
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message) }, { status: 500 });
  }
}
