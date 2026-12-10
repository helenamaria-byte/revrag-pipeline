import { NextResponse } from "next/server";
import { hasDb } from "@/lib/db";
import { hasGemini } from "@/lib/gemini";
import { answerChat, ModelError, sanitizeMessages, smallTalkReply } from "@/lib/chat";

/**
 * POST /api/chat — "Ask the dashboard".
 * Body: { messages: { role: "user" | "assistant", content: string }[], companyId?: number, path?: string }
 * 200 { answer } (pure small talk like "hi" / "thanks" gets a canned one-liner without calling the model or the DB) · 400 bad body · 429 too many requests · 503 Gemini or DB not configured · 500/502 errors as { error }.
 * Auth: covered by src/proxy.ts like every other /api route (401 when APP_PASSWORD is set and there is no session).
 */

// Light per-instance rate limit: 20 requests a minute per client.
const WINDOW_MS = 60_000;
const LIMIT = 20;
const hits = new Map<string, number[]>();
function limited(key: string): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 1000) for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
  return recent.length > LIMIT;
}

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON: { messages: [{ role, content }] }" }, { status: 400 });
  }
  const b = (body ?? {}) as { messages?: unknown; companyId?: unknown; path?: unknown };
  const messages = sanitizeMessages(b.messages);
  if (!messages) {
    return NextResponse.json({ error: "messages must be a non-empty array ending with a user message" }, { status: 400 });
  }
  const id = Number(b.companyId);
  const companyId = Number.isInteger(id) && id > 0 ? id : null;
  const path = typeof b.path === "string" ? b.path.slice(0, 200) : null;

  const client = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
  if (limited(client)) {
    return NextResponse.json({ error: "Too many questions in a minute. Wait a moment and try again." }, { status: 429 });
  }

  // Fast path: greetings, thanks, "ok", emoji... answered instantly, no Gemini key or database needed.
  const canned = smallTalkReply(messages[messages.length - 1].content, { companyId });
  if (canned) return NextResponse.json({ answer: canned });

  if (!hasGemini()) {
    return NextResponse.json(
      { error: "The assistant isn't configured: set GEMINI_API_KEY on the server to enable Ask the dashboard." },
      { status: 503 },
    );
  }
  if (!hasDb()) {
    return NextResponse.json({ error: "DATABASE_URL is not configured, so there is no data to answer from." }, { status: 503 });
  }

  try {
    const answer = await answerChat({ messages, companyId, path });
    return NextResponse.json({ answer });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    const upstream = e instanceof ModelError;
    if (upstream && /429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return NextResponse.json({ error: "The AI model is over its quota right now. Try again in a minute." }, { status: 503 });
    }
    return NextResponse.json(
      { error: upstream ? `The AI model failed to answer: ${(msg.match(/"message":\s*"([^"]+)"/)?.[1] ?? msg).slice(0, 200)}` : `Couldn't load the dashboard data: ${msg.slice(0, 200)}` },
      { status: upstream ? 502 : 500 },
    );
  }
}
