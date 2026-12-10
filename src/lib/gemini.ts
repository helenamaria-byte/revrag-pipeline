import { GoogleGenAI } from "@google/genai";

export function hasGemini() {
  return !!process.env.GEMINI_API_KEY;
}

const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";
let ai: GoogleGenAI | null = null;
function client() {
  if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");
  if (!ai) ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return ai;
}

export type Source = { url: string; title: string; domain: string };

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String((e as Error)?.message ?? e);
      const retryable = /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|fetch failed|timeout/i.test(msg);
      if (!retryable || i === tries - 1) break;
      await sleep(1500 * 2 ** i);
    }
  }
  throw last;
}

/** Grounding chunk URIs are Google redirect links; resolve them to the real page URL. */
async function resolveRedirect(uri: string): Promise<string> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    const res = await fetch(uri, { redirect: "manual", signal: ctl.signal });
    clearTimeout(t);
    const loc = res.headers.get("location");
    return loc && /^https?:/.test(loc) ? loc : uri;
  } catch {
    return uri;
  }
}

export function extractJson<T>(text: string): T | null {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(body.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/**
 * A Google-Search-grounded call. Returns parsed JSON plus the real sources Google used.
 * Callers must only keep claims whose URL matches one of `sources` (see `matchSource`).
 */
export async function grounded<T>(prompt: string): Promise<{ data: T | null; sources: Source[]; text: string }> {
  const res = await withRetry(() =>
    client().models.generateContent({
      model: MODEL(),
      contents: prompt,
      config: { tools: [{ googleSearch: {} }], temperature: 0.1 },
    }),
  );
  const text = res.text ?? "";
  const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: Source[] = [];
  const seen = new Set<string>();
  await Promise.all(
    chunks.map(async (c) => {
      const uri = c.web?.uri;
      if (!uri) return;
      const url = await resolveRedirect(uri);
      if (seen.has(url)) return;
      seen.add(url);
      const domain = domainOf(url) || (c.web?.title ?? "").toLowerCase();
      sources.push({ url, title: c.web?.title ?? domain, domain });
    }),
  );
  return { data: extractJson<T>(text), sources, text };
}

/** Plain (non-grounded) generation, used only to write copy from facts we already hold. */
export async function generate(prompt: string): Promise<string> {
  const res = await withRetry(() =>
    client().models.generateContent({ model: MODEL(), contents: prompt, config: { temperature: 0.4 } }),
  );
  return res.text ?? "";
}

/**
 * Stronger check used for every stored claim:
 *  - exact grounded URL → keep;
 *  - same domain as a grounded source → fetch the cited URL; drop it on 404/410, keep it if it loads
 *    (403/429 from bot-blocking sites counts as "exists"); on a network error keep the cited URL (its domain
 *    was grounded) rather than swapping in a different page that may not contain the claim;
 *  - otherwise → discard (null).
 */
export async function verifySource(
  claimUrl: string | undefined | null,
  sources: Source[],
  opts: { requireDomain?: string } = {},
): Promise<string | null> {
  if (!claimUrl || !/^https?:\/\//.test(claimUrl)) return null;
  const grounded = matchSource(claimUrl, sources);
  if (!grounded) return null;
  if (opts.requireDomain && !domainOf(claimUrl).endsWith(opts.requireDomain)) return null;
  if (grounded.url === claimUrl) return claimUrl;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 6000);
    const res = await fetch(claimUrl, {
      method: "GET",
      redirect: "follow",
      signal: ctl.signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; PipelineInABox/1.0)" },
    });
    clearTimeout(t);
    if (res.status === 404 || res.status === 410) return null;
    return claimUrl;
  } catch {
    return claimUrl;
  }
}

/**
 * Keep a claim only if its cited URL is on a domain Google actually grounded on.
 * Returns the real grounded URL to store (exact match preferred), or null to discard the claim.
 */
export function matchSource(claimUrl: string | undefined | null, sources: Source[]): Source | null {
  if (!claimUrl) return null;
  const exact = sources.find((s) => s.url === claimUrl);
  if (exact) return exact;
  const d = domainOf(claimUrl);
  if (!d) return null;
  const sameDomain = sources.find((s) => s.domain === d || s.domain.endsWith("." + d) || d.endsWith("." + s.domain));
  return sameDomain ?? null;
}
