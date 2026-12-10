import { q } from "./db";
import { generate, extractJson, hasGemini } from "./gemini";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_CHARS = 20_000;

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&rsquo;|&lsquo;/g, "'")
    .replace(/&rdquo;|&ldquo;/g, '"')
    .replace(/&ndash;|&mdash;/g, "-")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<\/(p|div|h\d|li|br|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, MAX_CHARS);
}

async function plainFetch(url: string): Promise<string | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15_000);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-IN,en;q=0.9" },
      redirect: "follow",
      signal: ctl.signal,
    });
    if (!res.ok) return null;
    const text = htmlToText(await res.text());
    return text.length >= 500 ? text : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function apifyFetch(url: string): Promise<string | null> {
  const token = process.env.APIFY_TOKEN;
  if (!token) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 90_000);
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~website-content-crawler/run-sync-get-dataset-items?token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startUrls: [{ url }], maxCrawlPages: 1, crawlerType: "cheerio" }),
        signal: ctl.signal,
      },
    );
    if (!res.ok) return null;
    const items = (await res.json()) as { text?: string }[];
    const text = (items?.[0]?.text ?? "").trim().slice(0, MAX_CHARS);
    return text.length >= 200 ? text : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Plain fetch first; Apify website-content-crawler as a fallback for blocked/JS pages. */
export async function fetchArticleText(url: string): Promise<{ text: string; via: "fetch" | "apify" } | null> {
  const plain = await plainFetch(url);
  if (plain) return { text: plain, via: "fetch" };
  const ap = await apifyFetch(url);
  if (ap) return { text: ap, via: "apify" };
  return null;
}

export function personaFor(title: string): string {
  const t = title.toLowerCase();
  if (/collection|recover/.test(t)) return "collections";
  if (/customer|cx\b|experience|service|support/.test(t)) return "cx";
  if (/digital/.test(t)) return "digital";
  if (/marketing|brand|growth|cmo\b/.test(t)) return "marketing";
  if (/product|cpo\b|technology|cto\b|tech/.test(t)) return "product";
  if (/chief|ceo|founder|managing director|\bmd\b|president|cfo|coo|chairman|head|director/.test(t)) return "cxo";
  return "other";
}

/** Run fn over items with a fixed number of concurrent workers. */
export async function mapPool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]);
      }
    }),
  );
  return out;
}

type Company = { id: number; name: string; aliases?: string[] };
type Person = { full_name?: string; title?: string; evidence?: string; works_at_company?: boolean };

/** Evidence that the person is outgoing (the model may still mark them as working there). */
const ev0 = (p: Person) => /\b(succeed(s|ed)?|cease|resign|step(s|ping)? down|retir|former|outgoing|replac)/i.test(p.evidence ?? "");
const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/**
 * Find people named or quoted in the company's own articles who currently work there.
 * A person is kept only if the fetched article text contains BOTH their full name and their title.
 */
export async function contactsFromArticles(company: Company): Promise<{ added: number; checked: number; fetched: number }> {
  if (!hasGemini()) return { added: 0, checked: 0, fetched: 0 };
  const arts = await q<{ url: string; published_at: string | null }>(
    `(SELECT url, published_at FROM articles WHERE company_id=$1 ORDER BY published_at DESC NULLS LAST LIMIT 8)
     UNION
     (SELECT url, to_char(received_at, 'YYYY-MM-DD') AS published_at FROM alerts WHERE company_id=$1 ORDER BY received_at DESC NULLS LAST LIMIT 8)`,
    [company.id],
  );
  const seen = new Set<string>();
  const list = arts.filter((a) => a.url && !seen.has(a.url) && seen.add(a.url));
  const aliases = Array.from(new Set([company.name, ...(company.aliases ?? [])]));
  let added = 0;
  let fetched = 0;

  await mapPool(list, 4, async (a) => {
    const page = await fetchArticleText(a.url);
    if (!page) return;
    fetched++;
    const text = page.text;
    const raw = await generate(
      `Below is the text of a news article. List the people named or quoted in it who CURRENTLY WORK AT "${company.name}" (also known as: ${aliases.join(", ")}).
Rules:
- Use only what the text says. Never guess or complete a name or title.
- "full_name": the person's full name exactly as written (first and last name).
- "title": their job title exactly as written in the text (e.g. "Chief Digital Officer"), without the company name if possible.
- "evidence": one short sentence (max 200 characters) copied verbatim from the text that shows the person and their role.
- "works_at_company": true only if the text says they hold this role at ${company.name}; false if they are from another firm, a regulator, an analyst, etc.
- Also set "works_at_company": false for anyone who has left, is stepping down, retiring, being succeeded/replaced, or will cease to hold the role.
Return ONLY JSON: {"people":[{"full_name":"...","title":"...","evidence":"...","works_at_company":true}]}. If none, {"people":[]}.

ARTICLE TEXT:
${text.slice(0, 15000)}`,
    ).catch(() => "");
    const people = extractJson<{ people: Person[] }>(raw)?.people ?? [];
    const hay = norm(text);
    const y = Number((a.published_at ?? "").match(/(20\d\d)/)?.[1]);
    const m = Number((a.published_at ?? "").match(/20\d\d-(\d\d)/)?.[1] ?? 6);
    const ageMonths = y ? (Date.now() - new Date(y, m - 1, 1).getTime()) / (30.44 * 864e5) : null;
    const confidence = ageMonths != null && ageMonths <= 24 ? "medium" : "low";
    for (const p of people.slice(0, 8)) {
      const name = (p.full_name ?? "").trim();
      const title = (p.title ?? "").trim();
      if (ev0(p) || !p.works_at_company || !name || !title || name.split(/\s+/).length < 2 || title.length < 3) continue;
      // hard check in code: both the name and the title must literally appear in the fetched text
      if (!hay.includes(norm(name)) || !hay.includes(norm(title))) continue;
      // the title must not name a different firm: if it mentions an organisation, it must be this company
      const tl = norm(title);
      const mentionsOrg = /\bat\s+[a-z]/.test(tl) && !/\bat\s+(the\s+)?(company|bank|board)\b/.test(tl);
      if (mentionsOrg && !aliases.some((al) => tl.includes(norm(al)))) continue;
      const ev = (p.evidence ?? "").trim().slice(0, 200);
      const evidence = ev && hay.includes(norm(ev).slice(0, 60)) ? ev : null;
      // same person written with an initial ("Madhusudan E" vs "Madhusudan Ekambaram"): keep the first one seen
      const parts = norm(name).replace(/\./g, "").split(" ");
      const dup = await q(
        `SELECT 1 FROM contacts WHERE company_id=$1 AND split_part(lower(full_name),' ',1)=$2
           AND (left(regexp_replace(lower(full_name), '^.* ', ''), 1) = left($3, 1))
           AND (length($3) <= 2 OR length(regexp_replace(regexp_replace(lower(full_name), '\\.', '', 'g'), '^.* ', '')) <= 2) LIMIT 1`,
        [company.id, parts[0], parts[parts.length - 1]],
      );
      if (dup.length) continue;
      const r = await q(
        `INSERT INTO contacts(company_id, full_name, title, persona, source_url, source_date, confidence, source_type, evidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'article',$8) ON CONFLICT DO NOTHING RETURNING id`,
        [company.id, name, title.slice(0, 200), personaFor(title), a.url, a.published_at ?? null, confidence, evidence],
      );
      if (r.length) added++;
    }
  });
  return { added, checked: list.length, fetched };
}
