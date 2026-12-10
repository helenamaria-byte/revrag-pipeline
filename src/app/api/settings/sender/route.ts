import { connection } from "next/server";
import { hasDb } from "@/lib/db";
import { getSender, saveSender, Sender } from "@/lib/settings";
import { recomputeAll } from "@/lib/readiness";

export const maxDuration = 300;

const FIELDS = ["sender_name", "sender_title", "sender_company", "sender_email"] as const;

function err(error: string, status: number) {
  return Response.json({ error }, { status });
}

/** Sender identity used to sign drafts. Empty sender_name blocks "ready to contact". */
export async function GET() {
  await connection();
  if (!hasDb()) return err("Database not configured", 503);
  try {
    return Response.json(await getSender());
  } catch (e) {
    return err((e as Error)?.message ?? "Failed to load sender", 500);
  }
}

export async function PUT(req: Request) {
  if (!hasDb()) return err("Database not configured", 503);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) return err("Body must be an object", 400);
  const patch: Partial<Sender> = {};
  for (const k of FIELDS) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "string") return err(`${k} must be a string`, 400);
    patch[k] = body[k].trim().slice(0, 200);
  }
  if (patch.sender_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patch.sender_email)) return err("sender_email is not a valid email", 400);
  try {
    const saved = await saveSender(patch);
    // sender identity is a readiness gate for every account
    const stages = await recomputeAll();
    return Response.json({ ...saved, stages });
  } catch (e) {
    return err((e as Error)?.message ?? "Failed to save sender", 500);
  }
}
