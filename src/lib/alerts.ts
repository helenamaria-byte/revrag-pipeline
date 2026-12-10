import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { q } from "./db";

/**
 * Google Alerts ingestion over IMAP. Strictly read-only: the INBOX is opened with EXAMINE
 * (readOnly), message bodies are fetched with BODY.PEEK (imapflow's `source` fetch), and we never
 * set flags, move or delete anything. Processed UIDs are tracked in `alert_ingest_state`.
 */

export const ALERT_SENDER = "googlealerts-noreply@google.com";
const MAX_MESSAGES_PER_CALL = 50;

export type AlertItem = { title: string; url: string; snippet: string };
export type CompanyTerms = { id: number; name: string; aliases: string[] };

// ---------- HTML helpers ----------

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  middot: "·",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

function stripTags(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

/** Unwrap https://www.google.com/url?...&url=REAL (also q=REAL). Returns null for Google-internal links. */
export function unwrapGoogleUrl(href: string): string | null {
  const raw = decodeEntities(href.trim());
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const isGoogle = /(^|\.)google\.[a-z.]+$/.test(host);
  if (isGoogle && u.pathname === "/url") {
    const real = u.searchParams.get("url") || u.searchParams.get("q");
    if (!real || !/^https?:\/\//i.test(real)) return null;
    try {
      const r = new URL(real);
      if (/(^|\.)google\.[a-z.]+$/.test(r.hostname.toLowerCase())) return null;
      return r.toString();
    } catch {
      return null;
    }
  }
  if (isGoogle) return null; // alerts settings, feedback, share links, etc.
  if (!/^https?:$/.test(u.protocol)) return null;
  return u.toString();
}

const BOILERPLATE =
  /\b(Flag as irrelevant|See more results|Edit this alert|Unsubscribe|View all your alerts|Receive this alert as RSS feed|Send Feedback|You have received this email because you have subscribed to Google Alerts\.?)\b/gi;

function cleanSnippet(s: string): string {
  return s.replace(BOILERPLATE, " ").replace(/\s+/g, " ").trim().slice(0, 600);
}

/** Extract alert items from a Google Alerts HTML email body. */
export function parseAlertHtml(html: string): AlertItem[] {
  const anchorRe = /<a\b([^>]*?)href\s*=\s*("([^"]*)"|'([^']*)')([^>]*)>([\s\S]*?)<\/a>/gi;
  const found: { title: string; url: string; start: number; end: number; attrs: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html))) {
    const href = m[3] ?? m[4] ?? "";
    const url = unwrapGoogleUrl(href);
    if (!url) continue;
    const title = stripTags(m[6]);
    if (!title || title.length < 8) continue; // icons, "Facebook", "Twitter" etc.
    if (/^(flag as irrelevant|facebook|twitter|linkedin|see more results)$/i.test(title)) continue;
    found.push({ title, url, start: m.index, end: anchorRe.lastIndex, attrs: m[1] + m[5] });
  }
  const items: AlertItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < found.length; i++) {
    const a = found[i];
    if (seen.has(a.url)) continue;
    seen.add(a.url);
    const segment = html.slice(a.end, i + 1 < found.length ? found[i + 1].start : html.length);
    let snippet = "";
    const desc = segment.match(/<div[^>]*itemprop=["']description["'][^>]*>([\s\S]*?)<\/div>/i);
    if (desc) snippet = stripTags(desc[1]);
    if (!snippet) {
      // Fall back to the text between this item and the next, minus the publisher line when marked up.
      const withoutPublisher = segment.replace(
        /<div[^>]*itemprop=["']publisher["'][^>]*>[\s\S]*?<\/div>/i,
        " ",
      );
      snippet = stripTags(withoutPublisher);
    }
    items.push({ title: a.title, url: a.url, snippet: cleanSnippet(snippet) });
  }
  return items;
}

/** Plain-text fallback: blocks of "Title\nPublisher\nSnippet\n<https://www.google.com/url?...>". */
export function parseAlertText(text: string): AlertItem[] {
  const items: AlertItem[] = [];
  const seen = new Set<string>();
  const re = /<(https?:\/\/[^>\s]+)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const url = unwrapGoogleUrl(m[1]);
    const block = text.slice(last, m.index);
    last = re.lastIndex;
    if (!url || seen.has(url)) continue;
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^=+/.test(l) && !/^(flag as irrelevant|see more results)/i.test(l));
    if (!lines.length) continue;
    seen.add(url);
    items.push({ title: lines[0], url, snippet: cleanSnippet(lines.slice(2).join(" ") || lines.slice(1).join(" ")) });
  }
  return items;
}

/** "Google Alert - PhonePe" → "PhonePe" (quotes removed). */
export function queryFromSubject(subject: string | undefined | null): string | null {
  if (!subject) return null;
  const m = subject.match(/Google Alert\s*[-–—:]\s*(.+)$/i);
  const qy = (m ? m[1] : subject).replace(/["“”]/g, "").trim();
  return qy || null;
}

// ---------- company matching ----------

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Phrases that contain an alias but are not about the company (e.g. "Navi Mumbai" is a city). */
const EXCLUDED_PHRASES = [/\bNavi\s+Mumbai\b/gi, /\bdouble[- ]digit\b/gi, /\bsingle[- ]digit\b/gi, /\btriple[- ]digit\b/gi];

/**
 * Whole-word matching. Aliases must be ≥3 chars. Short aliases (≤5 chars) and all-caps aliases
 * (e.g. "LIC", "CRED", "Navi", "Digit") are matched case-sensitively so ordinary words
 * ("cred", "digit") do not trigger. Hyphens count as part of a word ("double-digit" ≠ "Digit").
 */
function termRegex(term: string): RegExp {
  const t = term.trim();
  const caseSensitive = t.length <= 5 || t === t.toUpperCase();
  const body = escapeRe(t).replace(/\s+/g, "\\s+");
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${body}(?![\\p{L}\\p{N}_-])`, caseSensitive ? "u" : "iu");
}

export function buildMatcher(companies: CompanyTerms[]) {
  const compiled = companies.map((c) => {
    const terms = Array.from(new Set([c.name, ...(c.aliases ?? [])].map((s) => (s ?? "").trim()))).filter(
      (s) => s.length >= 3,
    );
    return { id: c.id, res: terms.map(termRegex) };
  });
  return (text: string): number[] => {
    let t = text;
    for (const p of EXCLUDED_PHRASES) t = t.replace(p, " ");
    return compiled.filter((c) => c.res.some((r) => r.test(t))).map((c) => c.id);
  };
}

// ---------- classification ----------

export function classifySignal(text: string): string {
  const t = text;
  if (/\b(fund(ing|raise|s|ed)?|rais(e|es|ed|ing)|investment|invests?|series [a-f]|pre-ipo|ipo)\b/i.test(t)) return "funding";
  if (/\b(launch(es|ed|ing)?|unveil(s|ed)?|rolls? out|introduc(es|ed|ing)|app|feature(s)?)\b/i.test(t)) return "app_launch";
  if (
    /\b(hir(e|es|ed|ing)|recruit(s|ing|ment)?|job openings?)\b/i.test(t) &&
    /\b(customer experience|customer service|customer support|CX|contact cent(er|re)|call cent(er|re))\b/i.test(t)
  )
    return "cx_hiring";
  if (
    /\b(appoint(s|ed|ment)?|joins|named|names|elevat(es|ed)|hires?|ropes in|onboards)\b/i.test(t) &&
    /\b(CEO|CFO|CTO|COO|CMO|CDO|CIO|CRO|CXO|CPO|chief|head|president|managing director|MD)\b/i.test(t)
  )
    return "leadership_hire";
  if (/\b(appoint(s|ed|ment)?)\b/i.test(t)) return "leadership_hire";
  if (/\b(RBI|IRDAI|SEBI|NPCI|PFRDA|regulat(ion|ory|or|es)|penalty|fined|licen[cs]e)\b/i.test(t)) return "regulatory";
  if (/\b(partner(s|ship|ships|ed|ing)?|ties up|tie-up|tie up|collaborat(es|ion|ed)|alliance)\b/i.test(t)) return "partnership";
  if (/\b(expan(d|ds|ded|sion|ding)|enters|new branch(es)?|footprint)\b/i.test(t)) return "expansion";
  return "other";
}

export function classifyTopic(text: string): string {
  const t = text;
  if (/\b(fund(ing|raise)?|rais(e|es|ed)|investment|ipo|valuation|series [a-f])\b/i.test(t)) return "funding";
  if (/\b(appoint(s|ed|ment)?|CEO|CFO|CTO|COO|CMO|CDO|chief|joins|resigns|steps down)\b/i.test(t)) return "leadership";
  if (/\b(RBI|IRDAI|SEBI|NPCI|regulat(ion|ory|or)|penalty|fined|licen[cs]e|compliance)\b/i.test(t)) return "regulatory";
  if (/\b(launch(es|ed)?|unveil(s|ed)?|rolls? out|app|feature(s)?|product)\b/i.test(t)) return "product";
  if (/\b(digital|AI|artificial intelligence|UPI|online|tech(nology)?|platform|onboarding|chatbot|automation)\b/i.test(t))
    return "digital";
  return "other";
}

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// ---------- ingestion ----------

export type IngestResult =
  | { fetched: number; items: number; matched: number; new_signals: number; last_uid: number }
  | { error: string };

export async function ingestAlerts(): Promise<IngestResult> {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return { error: "Gmail not configured" };

  await q(`INSERT INTO alert_ingest_state(id, last_uid) VALUES (1, 0) ON CONFLICT (id) DO NOTHING`);
  const state = await q<{ last_uid: string | number }>(`SELECT last_uid FROM alert_ingest_state WHERE id=1`);
  let lastUid = Number(state[0]?.last_uid ?? 0);

  const companies = await q<CompanyTerms>(`SELECT id, name, aliases FROM companies`);
  const match = buildMatcher(companies);

  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 45000,
  });

  let fetched = 0;
  let itemsCount = 0;
  let matched = 0;
  let newSignals = 0;

  try {
    try {
      await client.connect();
    } catch (e) {
      return { error: `IMAP connection failed: ${(e as Error)?.message ?? "unknown error"}` };
    }
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const found = await client.search({ from: ALERT_SENDER, uid: `${lastUid + 1}:*` }, { uid: true });
      const uids = (found || [])
        .filter((u) => u > lastUid)
        .sort((a, b) => a - b)
        .slice(0, MAX_MESSAGES_PER_CALL);
      if (!uids.length) return { fetched: 0, items: 0, matched: 0, new_signals: 0, last_uid: lastUid };

      // `source: true` is fetched with BODY.PEEK[], so the \Seen flag is never set.
      const messages = await client.fetchAll(
        uids.join(","),
        { uid: true, source: true, internalDate: true },
        { uid: true },
      );
      messages.sort((a, b) => a.uid - b.uid);

      for (const msg of messages) {
        if (!msg.source) continue;
        fetched++;
        const parsed = await simpleParser(msg.source);
        const fromAddr = (parsed.from?.value ?? []).map((v) => (v.address ?? "").toLowerCase());
        if (fromAddr.length && !fromAddr.includes(ALERT_SENDER)) {
          lastUid = Math.max(lastUid, msg.uid);
          continue;
        }
        const query = queryFromSubject(parsed.subject);
        const receivedAt =
          parsed.date ?? (msg.internalDate ? new Date(msg.internalDate) : null);
        const receivedIso = receivedAt && !isNaN(receivedAt.getTime()) ? receivedAt.toISOString() : null;
        const eventDate = receivedIso ? receivedIso.slice(0, 10) : null;

        let items: AlertItem[] = [];
        if (parsed.html) items = parseAlertHtml(parsed.html);
        if (!items.length && parsed.text) items = parseAlertText(parsed.text);

        for (const it of items) {
          itemsCount++;
          const ids = match(`${it.title}\n${it.snippet}\n${query ?? ""}`);
          await q(
            `INSERT INTO alerts(message_uid, alert_query, title, url, snippet, received_at, company_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (message_uid, url) DO NOTHING`,
            [msg.uid, query, it.title, it.url, it.snippet || null, receivedIso, ids[0] ?? null],
          );
          if (!ids.length) continue;
          matched++;
          const text = `${it.title} ${it.snippet}`;
          const topic = classifyTopic(text);
          const type = classifySignal(text);
          for (const cid of ids) {
            await q(
              `INSERT INTO articles(company_id, title, url, publisher, published_at, topic, origin)
               VALUES ($1,$2,$3,$4,$5,$6,'google_alert') ON CONFLICT (company_id, url) DO NOTHING`,
              [cid, it.title, it.url, domainOf(it.url), eventDate, topic],
            );
            const ins = await q(
              `INSERT INTO signals(company_id, type, summary, url, event_date, origin)
               VALUES ($1,$2,$3,$4,$5,'google_alert') ON CONFLICT (company_id, url, type) DO NOTHING RETURNING id`,
              [cid, type, it.title, it.url, eventDate],
            );
            newSignals += ins.length;
          }
        }
        lastUid = Math.max(lastUid, msg.uid);
        await q(`UPDATE alert_ingest_state SET last_uid=$1, updated_at=now() WHERE id=1`, [lastUid]);
      }
      // Advance past UIDs that returned no source (e.g. deleted between search and fetch).
      const maxUid = uids[uids.length - 1];
      if (maxUid > lastUid) {
        lastUid = maxUid;
        await q(`UPDATE alert_ingest_state SET last_uid=$1, updated_at=now() WHERE id=1`, [lastUid]);
      }
    } finally {
      lock.release();
    }
    return { fetched, items: itemsCount, matched, new_signals: newSignals, last_uid: lastUid };
  } catch (e) {
    return { error: `Alert ingestion failed: ${(e as Error)?.message ?? "unknown error"}` };
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}
