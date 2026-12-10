import { GoogleGenAI } from "@google/genai";

export function hasGemini() {
  return !!(process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY_2 || process.env.GEMINI_API_KEY_3);
}

const MODEL = () => process.env.GEMINI_MODEL || "gemini-3.8-flash";

/** Up to three keys (GEMINI_API_KEY, GEMINI_API_KEY_2, GEMINI_API_KEY_3); we move to the next one on a quota error. */
function keys(): string[] {
  return [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEY_2, process.env.GEMINI_API_KEY_3].filter(
    (k): k is string => !!k,
  );
}
const clients = new Map<string, GoogleGenAI>();
let keyIndex = 0;
function client() {
  const ks = keys();
  if (!ks.length) throw new Error("GEMINI_API_KEY is not configured");
  const k = ks[keyIndex % ks.length];
  if (!clients.has(k)) clients.set(k, new GoogleGenAI({ apiKey: k }));
  return clients.get(k)!;
}
function rotateKey() {
  keyIndex++;
}

export type Source = { url: string; title: string; domain: string; redirect?: string };

const REDIRECT_RE = /https:\/\/vertexaisearch\.cloud\.google\.com\/grounding-api-redirect\/[A-Za-z0-9_=-]+/g;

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

async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const msg = String((e as Error)?.message ?? e);
      const quota = /429|RESOURCE_EXHAUSTED|quota/i.test(msg);
      const retryable = quota || /500|502|503|504|UNAVAILABLE|fetch failed|timeout/i.test(msg);
      if (!retryable || i === tries - 1) break;
      if (quota && keys().length > 1) {
        rotateKey(); // try the next key straight away
        continue;
      }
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
const SEARCH_FIRST =
  "Use Google Search to research this now; do not answer from memory. Every fact and URL you return must come from a page you retrieved in this search.\n\n";

export async function grounded<T>(prompt: string): Promise<{ data: T | null; sources: Source[]; text: string }> {
  // The model sometimes answers from memory without searching; those answers have no citations and
  // would all be discarded, so ask again once, more firmly.
  let last = { data: null as T | null, sources: [] as Source[], text: "" };
  for (const preface of [SEARCH_FIRST, SEARCH_FIRST + "Your previous answer did not use Google Search. Search first.\n\n"]) {
    const res = await withRetry(() =>
      client().models.generateContent({
        model: MODEL(),
        contents: preface + prompt,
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
        const resolvedDomain = domainOf(url);
        // if the redirect could not be resolved, fall back to the domain Google reports as the chunk title
        const domain =
          resolvedDomain && !resolvedDomain.endsWith("vertexaisearch.cloud.google.com")
            ? resolvedDomain
            : (c.web?.title ?? "").toLowerCase().replace(/^www\./, "");
        sources.push({ url, title: c.web?.title ?? domain, domain, redirect: uri });
      }),
    );
    // Some responses omit groundingMetadata but cite Google's grounding redirect links inline.
    // Only Google Search grounding issues those links, so each one that resolves is a real retrieved page.
    const inline = Array.from(new Set(text.match(REDIRECT_RE) ?? [])).filter((u) => !sources.some((s) => s.redirect === u));
    await Promise.all(
      inline.slice(0, 30).map(async (uri) => {
        const url = await resolveRedirect(uri);
        const d = domainOf(url);
        if (url === uri || !d || d.endsWith("vertexaisearch.cloud.google.com")) return; // unresolved: not usable
        sources.push({ url, title: d, domain: d, redirect: uri });
      }),
    );
    last = { data: extractJson<T>(text), sources, text };
    if (sources.length) break;
  }
  return last;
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
  if (grounded.redirect === claimUrl) return grounded.url; // cited a grounding redirect: store the real page
  if (grounded.url === claimUrl) return claimUrl;
  if (/vertexaisearch.cloud.google.com/.test(claimUrl)) return null;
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
  const exact = sources.find((s) => s.url === claimUrl || s.redirect === claimUrl);
  if (exact) return exact;
  const d = domainOf(claimUrl);
  if (!d) return null;
  const sameDomain = sources.find((s) => s.domain === d || s.domain.endsWith("." + d) || d.endsWith("." + s.domain));
  return sameDomain ?? null;
}
