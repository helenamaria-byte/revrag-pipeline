/**
 * "Ask the dashboard": a chat assistant grounded ONLY in this app's database.
 * We build a compact text context from the existing query helpers and send it, with a short methodology primer
 * and the recent conversation, to plain (non-search-grounded) Gemini generation. The model is told to answer
 * only from that context and to say so when the data doesn't contain the answer.
 */
import { one } from "./db";
import { listCompanies, companyDetail } from "./queries";
import { getIcp } from "./settings";
import { CONFIDENCE_LEGEND } from "./explain";
import { WEIGHTS } from "./scoring";
import { sourceLabel } from "./qualify";
import { generate } from "./gemini";

export type ChatRole = "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };
export type ChatRequest = { messages: ChatMessage[]; companyId?: number | null; path?: string | null };

export const MAX_HISTORY = 8; // messages sent to the model
export const MAX_MESSAGE_CHARS = 2000; // per message
export const MAX_COMPANIES = 60; // full rows in the portfolio table; the rest are listed by name only
const MAX_CONTEXT_CHARS = 90_000;

// ---------------------------------------------------------------- input hygiene

/** Keep only well-formed messages, trim each, keep the last MAX_HISTORY, and require the last one to be from the user. */
export function sanitizeMessages(raw: unknown): ChatMessage[] | null {
  if (!Array.isArray(raw)) return null;
  const msgs: ChatMessage[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const role = (m as { role?: unknown }).role;
    const content = (m as { content?: unknown }).content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") continue;
    const text = content.trim();
    if (!text) continue;
    msgs.push({ role, content: text.length > MAX_MESSAGE_CHARS ? text.slice(0, MAX_MESSAGE_CHARS) + "…" : text });
  }
  const recent = msgs.slice(-MAX_HISTORY);
  if (!recent.length || recent[recent.length - 1].role !== "user") return null;
  return recent;
}

// ---------------------------------------------------------------- small talk (answered without the model or the DB)

type SmallTalkKind = "greeting" | "thanks" | "bye" | "how" | "ack";

/** Whole-message phrases only; anything with a real question in it goes to the model. */
const SMALL_TALK: [SmallTalkKind, string][] = [
  ["how", "how are (?:you|u)(?: doing)?(?: today)?|how r u|how(?: i|')?s it going|how do you do|wh?at'?s up|wassup|sup|kaise ho|kaise hain(?: aap)?|kya haal hai|aap kaise hain|कैसे हो|कैसे हैं|आप कैसे हैं"],
  ["bye", "bye|bye bye|goodbye|good bye|see (?:you|ya)(?: later)?|later|cya|good night|gn|alvida|फिर मिलेंगे|अलविदा"],
  ["thanks", "thanks|thank (?:you|u)|thank you (?:so|very) much|thanks (?:a lot|a ton|so much)|thx|thnx|tnx|ty|tysm|cheers|much appreciated|appreciate it|dhanyavaad|dhanyawad|dhanyavad|shukriya|merci|gracias|danke|धन्यवाद|शुक्रिया"],
  ["greeting", "hi+|hey+|hey there|heya|hiya|hello+|hello there|hi there|helo|hallo|yo|howdy|greetings|good (?:morning|afternoon|evening|day)|gm|namaste|namaskar|namaskaram|vanakkam|salaam|salam|hola|bonjour|ciao|नमस्ते|नमस्कार"],
  ["ack", "ok|okay|okk+|k|kk|cool|great|nice|awesome|perfect|got it|gotcha|alright|all right|sure|fine|noted|understood|makes sense|sounds good|i see|oh|ah|hmm+|ha+|haha+|lol|thik hai|theek hai|accha|achha|acha|ठीक है|अच्छा"],
];
const ADDRESS = "(?:there|all|everyone|bot|assistant|dashboard|team|again|buddy|friend|ji|sir|so much|a lot)";
const UNIT = SMALL_TALK.map(([, p]) => `(?:${p})(?: ${ADDRESS})*`).join("|");
/** 1-3 small-talk units, e.g. "hi", "ok thanks", "hi how are you", "thanks bye". */
const SMALL_TALK_RE = new RegExp(`^(?:${UNIT})(?: (?:and )?(?:${UNIT})){0,2}$`, "u");
const EMOJI_ONLY_RE = /^(?:\p{Extended_Pictographic}|[\u200d\ufe0f\u{1F3FB}-\u{1F3FF}]|\s)+$/u;

function normalizeSmallTalk(text: string): string {
  return text
    .toLowerCase()
    .replace(/\p{Extended_Pictographic}|[\u200d\ufe0f\u{1F3FB}-\u{1F3FF}]/gu, " ")
    .replace(/['’]/g, "")
    .replace(/[!.,;:~?¡¿"`*()\-–—।]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Which kind of small talk the message is, or null when it should go to the model. Conservative on purpose. */
export function smallTalkKind(text: string): SmallTalkKind | null {
  const t = text.trim();
  if (!t || t.length > 60) return null;
  if (EMOJI_ONLY_RE.test(t)) return "greeting";
  const n = normalizeSmallTalk(t);
  if (!n || !SMALL_TALK_RE.test(n)) return null;
  // Most "final" intent wins: "thanks bye" -> bye, "hi how are you" -> how.
  for (const [kind, p] of SMALL_TALK) if (new RegExp(`(?:^| )(?:${p})(?= |$)`, "u").test(n)) return kind;
  return "greeting";
}

/** A canned one-liner for pure small talk, or null when the message needs a real answer. */
export function smallTalkReply(text: string, opts: { companyId?: number | null } = {}): string | null {
  const kind = smallTalkKind(text);
  if (!kind) return null;
  const about = opts.companyId ? "this company, the portfolio," : "the companies, the portfolio,";
  switch (kind) {
    case "thanks":
      return "You're welcome! Ask anytime.";
    case "bye":
      return "Bye! Come back if you have more questions.";
    case "how":
      return `Doing well, thanks! Ask me about ${about} or how the numbers are worked out.`;
    case "ack":
      return "Sure. Anything else you'd like to know?";
    default:
      return `Hi! Ask me about ${about} or how the numbers are worked out.`;
  }
}

// ---------------------------------------------------------------- compaction helpers

const cut = (s: unknown, n: number): string | null => {
  if (s == null) return null;
  const t = String(s).replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 1000) / 1000;
};
const day = (v: unknown): string | null => {
  if (v == null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : s;
};

/** Drop null / undefined / empty values (recursively) so the JSON stays small. */
function prune<T>(v: T): T | undefined {
  if (v == null) return undefined;
  if (Array.isArray(v)) {
    const a = v.map(prune).filter((x) => x !== undefined);
    return (a.length ? a : undefined) as T | undefined;
  }
  if (v instanceof Date) return day(v) as unknown as T;
  if (typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const p = prune(x);
      if (p !== undefined) o[k] = p;
    }
    return (Object.keys(o).length ? o : undefined) as T | undefined;
  }
  if (typeof v === "string" && !v.trim()) return undefined;
  return v;
}
const json = (v: unknown) => JSON.stringify(prune(v) ?? {});

type Row = Awaited<ReturnType<typeof listCompanies>>[number];
type Range = { value: number; low: number; high: number } | null | undefined;
const range = (r: Range) => (r ? { v: num(r.value), lo: num(r.low), hi: num(r.high) } : null);

/** One portfolio row, trimmed to what's useful for answering questions. */
function compactRow(r: Row) {
  const anyR = r as Row & Record<string, unknown>;
  return {
    id: r.id,
    name: r.name,
    segment: r.segment,
    verdict: r.verdict,
    confidence: r.confidence,
    evidence: r.evidence_class,
    scope: anyR.evidence_scope ?? null,
    reason: cut(r.reason, 260),
    reported:
      r.mau_value != null || r.mau_band
        ? {
            value: num(r.mau_value),
            band: r.mau_band,
            metric: r.mau_metric,
            source_type: r.mau_proxy ? sourceLabel(r.mau_proxy) : null,
            as_of: r.mau_as_of,
            source: r.mau_source_url,
          }
        : null,
    modeled: r.modeled_mau || r.modeled_dau ? { mau: range(r.modeled_mau), dau: range(r.modeled_dau), conf: r.modeled_conf } : null,
    stickiness: num(r.stickiness),
    play_installs: num(r.play_installs_exact) ?? r.play_installs,
    downloads_per_month: num(r.downloads_per_month),
    reviews_per_day: num(r.review_per_day),
    ios_ratings: num(r.ios_ratings),
    avg_stars: num(r.avg_stars),
    low_star_share: num(r.low_star_share),
    top_pain: r.top_pain ? `${r.top_pain.label ?? r.top_pain.theme} (${r.top_pain.count})` : null,
    rank: r.best_rank != null ? `#${r.best_rank} ${r.best_rank_chart ?? ""}`.trim() : null,
    cagr: r.cagr != null ? num(r.cagr) : null,
    score: num(r.score_total),
    score_parts: r.score_breakdown ?? null,
    stage: r.stage,
    readiness: r.readiness?.stage,
    blockers: r.readiness?.blockers?.length ? r.readiness.blockers.map((b: string) => cut(b, 100)) : null,
    next_action: cut(r.next_action, 140),
    why_now: r.why_now
      ? { type: r.why_now.type, rel: r.why_now.relevance, workflow: r.why_now.workflow, date: r.why_now.event_date, summary: cut(r.why_now.summary, 160), url: r.why_now.url }
      : null,
    top_signal: r.top_signal && (!r.why_now || r.top_signal.summary !== r.why_now.summary)
      ? { type: r.top_signal.type, summary: cut(r.top_signal.summary, 140) }
      : null,
    contact: r.contact ? `${r.contact.full_name}${r.contact.title ? `, ${cut(r.contact.title, 60)}` : ""}` : null,
    contacts: r.contacts_count || null,
    articles: r.articles_count || null,
    draft: r.draft_status ?? null,
    website: r.website,
  };
}

type Detail = NonNullable<Awaited<ReturnType<typeof companyDetail>>>;

/** The current company page, in more depth. */
function compactDetail(d: Detail) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = d.modeled as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fb = d.feedback as any;
  const current = d.drafts.find((x) => x.status !== "discarded") ?? null;
  return {
    company: { id: d.company.id, name: d.company.name, segment: d.company.segment, website: d.company.website, description: cut(d.company.description, 400), aliases: d.company.aliases },
    qualification: d.qualification
      ? {
          verdict: d.qualification.verdict,
          confidence: d.qualification.confidence,
          evidence: d.qualification.evidence_class,
          scope: d.qualification.evidence_scope,
          reason: cut(d.qualification.reason, 500),
          mau_bar: num(d.qualification.mau_bar),
          stickiness_dau_mau: num(d.qualification.stickiness_dau_mau),
        }
      : null,
    confidence_why: d.verdict_why,
    estimates: d.estimates.slice(0, 15).map((e) => ({
      metric: e.metric,
      value: num(e.value_numeric),
      band: e.value_band,
      as_of: e.as_of,
      source_type: sourceLabel(e.proxy_type),
      confidence: e.confidence,
      source: e.source_url,
      note: cut(e.method_note, 200),
    })),
    modeled: m
      ? {
          mau: m.reported?.mau ? "reported (not modeled)" : range(m.mau),
          dau: m.reported?.dau ? "reported (not modeled)" : range(m.dau),
          confidence: m.confidence,
          above_bar: m.above_bar,
          stickiness: m.stickiness ? { value: num(m.stickiness.value), basis: m.stickiness.basis } : null,
          methods: (m.methods ?? []).map((x: { label: string; input: number; ratio: number; mau: Range; anchors: number; basis: string }) => ({
            method: x.label, input: num(x.input), ratio: num(x.ratio), mau: range(x.mau), anchors: x.anchors, basis: x.basis,
          })),
          why: (m.why ?? []).slice(0, 6).map((w: string) => cut(w, 180)),
        }
      : null,
    apps: d.apps.map((a) => ({
      store: a.store,
      title: a.title,
      verified: a.verified_match,
      installs: a.snapshot ? num(a.snapshot.max_installs) ?? a.snapshot.installs_band : null,
      ratings: a.snapshot ? num(a.snapshot.ratings_count) : null,
      stars: a.snapshot ? num(a.snapshot.score) : null,
      rank: a.snapshot?.chart_rank != null ? `#${a.snapshot.chart_rank} ${a.snapshot.chart_name ?? ""}`.trim() : null,
      captured: a.snapshot ? day(a.snapshot.captured_at) : null,
      url: a.url,
    })),
    downloads: d.downloads ? { per_month: num(d.downloads.per_month), over_days: num(d.downloads.days), to_date: day(d.downloads.to_date) } : null,
    review_activity: d.review_activity,
    feedback: fb
      ? {
          sample: fb.sample,
          avg_stars: num(fb.avg_stars),
          low_star_share: num(fb.low_star_share),
          themes: Array.isArray(fb.themes)
            ? fb.themes.slice(0, 6).map((t: { label?: string; theme?: string; share?: number; count?: number }) => `${t.label ?? t.theme}: ${t.count ?? "?"} (${Math.round((t.share ?? 0) * 100)}%)`)
            : null,
          captured: day(fb.captured_at),
          source: fb.source_url,
        }
      : null,
    growth: d.growth.slice(0, 12).map((g) => ({ year: g.year, metric: g.metric, value: num(g.value_numeric), band: g.value_band, projection: g.is_projection || null, confidence: g.confidence, source: g.source_url })),
    cagr: num(d.cagr),
    score: d.score ? { total: num(d.score.total), parts: d.score.breakdown?.parts ?? null } : null,
    why_now: d.why_now,
    signals: d.signals.slice(0, 8).map((s) => ({ type: s.type, date: s.event_date ?? day(s.detected_at), relevance: s.relevance, workflow: s.workflow, summary: cut(s.summary, 200), url: s.url })),
    articles: d.articles.slice(0, 8).map((a) => ({ title: cut(a.title, 140), publisher: a.publisher, date: day(a.published_at), topic: a.topic, url: a.url })),
    contacts: d.contacts.slice(0, 8).map((c) => ({ name: c.full_name, title: cut(c.title, 80), persona: c.persona, confidence: c.confidence, source: c.source_url, source_date: day(c.source_date), linkedin: c.linkedin_url })),
    draft: current
      ? { status: current.status, subject: cut(current.subject, 140), revision: current.revision, reviewed_by: current.reviewed_by, reviewed_at: day(current.reviewed_at), use_case: current.use_case, body_start: cut(current.body, 300) }
      : null,
    pipeline: d.pipeline ? { stage: d.pipeline.stage, owner: d.pipeline.owner, notes: cut(d.pipeline.notes, 200) } : null,
    readiness: d.readiness,
    next_action: d.next_action,
    jobs: d.jobs.map((j) => ({ step: j.step, status: j.status, error: cut(j.error, 120), at: day(j.updated_at) })),
  };
}

// ---------------------------------------------------------------- primer

function primer(bar: number, rankTopN: number): string {
  const legend = (Object.keys(CONFIDENCE_LEGEND) as (keyof typeof CONFIDENCE_LEGEND)[])
    .map((k) => `- ${k}: ${CONFIDENCE_LEGEND[k].join("; ")}`)
    .join("\n");
  const weights = Object.entries(WEIGHTS)
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");
  return `HOW THE DASHBOARD WORKS (methodology summary; full page at /methodology)
Qualification (/methodology#qualification): the bar is ${bar.toLocaleString("en-IN")} monthly active users (MAU) in India.
- pass + evidence "reported_activity": a sourced, fresh (this year or last) MAU / DAU / MTU figure at or above the bar. DAU or MTU >= bar implies MAU >= bar. A product-only figure (evidence_scope set) is a lower bound for the whole company.
- pass + evidence "proxy_lead": no reported activity figure; only the Google Play install count clears the bar using an unvalidated 10:1 installs-to-MAU assumption. This is a lead to verify, NOT a reported-MAU pass.
- needs_review: conflicting or partial figures (e.g. reported MAU below bar but very large installs) that need a human check.
- fail_below_bar: a fresh company-wide MAU below the bar. fail_no_data: no usable evidence.
- Registered users / customers are never treated as monthly app users. Figures older than last year are stale and capped at low confidence.
- Chart rank (top ${rankTopN} in an India Finance chart) raises confidence one level but never qualifies a company by itself.
Evidence types for any number: "reported" = published by the company (company-reported) or by the press (press-reported); "measured" = read directly from Google Play / App Store (installs, downloads per month from daily install snapshots, reviews per day, ratings, chart rank); "modeled" = estimated by the app's model (modeled MAU/DAU), never a reported figure.
Confidence (/methodology#confidence):
${legend}
Modeled MAU / DAU (/methodology#modeled-mau): only for companies that don't report the figure. Each method turns one measured signal (Play installs, Android downloads per month, Play reviews per day, App Store ratings, registered users/customers) into MAU with a ratio MAU/signal calibrated on "anchor" companies that do report a recent company-wide MAU (median of >=3 anchors in the same segment, else across all segments, else a conservative default). A company never calibrates its own estimate. Methods are combined in log space (median); the range is the interquartile range of anchor ratios (at least +/-25%). Modeled DAU = modeled MAU x stickiness (DAU/MAU) from a matched pair, segment anchors, or segment defaults (payments 0.35, broking 0.25, bank/neobank 0.15, cards 0.12, insurance 0.05, others ~0.08-0.12).
Fit score out of 100 (/methodology#scoring), weights: ${weights}. Scale is log-scaled above the bar and multiplied by verdict confidence (proxy leads use installs/10); why_now comes from RevRag-relevant signals (onboarding/KYC, collections, claims, support, sales conversion) weighted by relevance and recency, with one event counted once; growth is CAGR of one sourced metric (50%+/yr = full); digital_intent counts digital/product articles in the last 12 months (5 = full); engagement is Play reviews per day on a log scale (200+/day = full). Contacts and chart rank earn no score points.
Readiness: stages new -> qualified -> researching -> ready_to_contact -> contacted -> meeting -> won/lost; blockers list what's missing (e.g. a named contact, an approved draft). Only approved drafts go to the CRM export.
App pages: / (dashboard), /companies, /company/<id> (profile with tabs: evidence, MAU/DAU, feedback, pitch, contacts), /shortlist, /rejected, /pipeline, /alerts, /icp (MAU bar and segments), /pitch, /jtbd, /methodology (#qualification, #confidence, #modeled-mau, #scoring).
Actions the user can run: "Rerun" on a company page (refreshes stores, scale, qualification, news, contacts, score and draft), "Discover" to find new companies, "Run pipeline" for a segment from the dashboard.`;
}

const RULES = `You are "Ask the dashboard", an assistant inside an internal sales-research dashboard for RevRag (voice AI agents for Indian financial-services companies).
RULES
1. Answer ONLY from the DATA and the HOW THE DASHBOARD WORKS section below. Do not use outside knowledge about companies, people or numbers, even if you think you know them.
2. Answer the user's actual question and nothing else. Do not open with a greeting, do not restate which page the user is on, and do not volunteer facts about the current company (verdict, score, MAU, etc.) that the question didn't ask for. If the message starts with a greeting followed by a question, just answer the question.
3. If the message is only small talk (a greeting, thanks, "ok") with no question, reply with one short friendly line offering help, without citing any data.
4. Use the CURRENT PAGE details when the question refers to "this company", "it", "here", "this page", or is ambiguous and plausibly about the page being viewed. Otherwise answer about the portfolio as a whole (or the company the user names).
5. For questions about how the dashboard works (qualification, confidence, modeled MAU/DAU, scoring, evidence types), explain from HOW THE DASHBOARD WORKS and link the matching section, e.g. [how confidence works](/methodology#confidence), [modeled MAU](/methodology#modeled-mau), [qualification](/methodology#qualification), [scoring](/methodology#scoring).
6. If the data does not contain the answer, say so plainly (e.g. "The dashboard has no reported MAU for X") and suggest what to run: Rerun the company (from its page), Discover new companies, or check the ICP settings.
7. For every number you give, say whether it is reported (company- or press-reported), measured (store data), or modeled, and give its as-of date and source when the data has them. Never present a modeled or proxy figure as reported.
8. Never invent companies, people, titles, figures, dates or URLs. Only cite URLs that appear in the data.
9. Keep answers short: a sentence or two, or a few bullets. No headings. Use **bold** sparingly for a key figure.
10. Link to app pages with relative markdown links, e.g. [Bajaj Finserv](/company/12), [Shortlist](/shortlist). Use the company ids from the data. Don't wrap links in bold.
11. If the portfolio list is truncated, say that your answer covers only the listed companies when it matters.
12. Numbers: write Indian-style abbreviations like 12.5M or 3.2 lakh only if the meaning is clear; never change a figure's value.`;

// ---------------------------------------------------------------- context

export async function buildContext(opts: { companyId?: number | null; path?: string | null } = {}): Promise<string> {
  const [icp, rows, jobs, detail] = await Promise.all([
    getIcp(),
    listCompanies(),
    one<{ pending: number; running: number; done: number; error: number }>(
      `SELECT count(*) FILTER (WHERE status='pending')::int AS pending, count(*) FILTER (WHERE status='running')::int AS running,
         count(*) FILTER (WHERE status='done')::int AS done, count(*) FILTER (WHERE status='error')::int AS error FROM jobs`,
    ).catch(() => null),
    opts.companyId ? companyDetail(opts.companyId).catch(() => null) : Promise.resolve(null),
  ]);

  const count = (f: (r: Row) => boolean) => rows.filter(f).length;
  const summary = {
    companies: rows.length,
    pass: count((r) => r.verdict === "pass"),
    pass_reported: count((r) => r.verdict === "pass" && r.evidence_class === "reported_activity"),
    pass_proxy_lead: count((r) => r.verdict === "pass" && r.evidence_class === "proxy_lead"),
    needs_review: count((r) => r.verdict === "needs_review"),
    fail_below_bar: count((r) => r.verdict === "fail_below_bar"),
    fail_no_data: count((r) => r.verdict === "fail_no_data"),
    not_qualified_yet: count((r) => !r.verdict),
    drafts_pending_review: count((r) => r.draft_status === "draft"),
    drafts_approved: count((r) => r.draft_status === "approved"),
    pipeline_jobs: jobs,
  };

  const full = rows.slice(0, MAX_COMPANIES);
  const rest = rows.slice(MAX_COMPANIES);
  const parts: string[] = [];
  parts.push(`ICP: geography ${icp.geography}; MAU bar ${icp.mau_bar}; segments ${icp.segments.join(", ")}; rank boost top ${icp.rank_boost_top_n}.`);
  parts.push(`PORTFOLIO SUMMARY: ${json(summary)}`);
  parts.push(
    `COMPANIES (${full.length} of ${rows.length}, sorted by fit score; one JSON object per line. Fields: evidence = evidence class; reported = the deciding reported figure with source_type/as_of/source; modeled = modeled MAU/DAU ranges {v, lo, hi} with conf (only when not reported); play_installs/downloads_per_month/reviews_per_day/ios_ratings/rank/avg_stars are measured store data; score_parts = fit score breakdown; draft = outreach draft status):`,
  );
  for (const r of full) parts.push(json(compactRow(r)));
  if (rest.length) {
    parts.push(`OTHER COMPANIES (truncated, name/verdict/score only): ${rest.map((r) => `${r.id}:${r.name} [${r.verdict ?? "unqualified"}, ${r.score_total ?? "-"}]`).join("; ")}`);
  }
  if (opts.companyId) {
    parts.push(
      detail
        ? `CURRENT PAGE: the user is viewing /company/${opts.companyId}. "This company" / "it" / "here" means ${detail.company.name}. Use these details only when the question is about this company or is ambiguous; don't volunteer them otherwise. Details:\n${json(compactDetail(detail))}`
        : `CURRENT PAGE: /company/${opts.companyId}, but no company with that id exists in the database.`,
    );
  } else if (opts.path) {
    parts.push(`CURRENT PAGE: ${cut(opts.path, 100)}`);
  }

  let data = parts.join("\n");
  if (data.length > MAX_CONTEXT_CHARS) {
    const head = data.slice(0, MAX_CONTEXT_CHARS);
    data = head.slice(0, head.lastIndexOf("\n")) + "\n[context truncated: some companies or details were left out]";
  }
  return `${primer(icp.mau_bar, icp.rank_boost_top_n)}\n\nDATA (from the dashboard database, as of ${new Date().toISOString().slice(0, 10)})\n${data}`;
}

export function buildPrompt(context: string, messages: ChatMessage[]): string {
  const history = messages
    .map((m) => `${m.role === "user" ? "USER" : "ASSISTANT"}: ${m.content}`)
    .join("\n\n");
  return `${RULES}\n\n${context}\n\nCONVERSATION (most recent last). Reply to the final USER message as ASSISTANT, following the RULES. Output markdown only, no preamble.\n\n${history}\n\nASSISTANT:`;
}

/** Thrown when the Gemini call itself fails (as opposed to a database error while building context). */
export class ModelError extends Error {
  name = "ModelError";
}

export async function answerChat(req: ChatRequest): Promise<string> {
  const canned = smallTalkReply(req.messages[req.messages.length - 1]?.content ?? "", { companyId: req.companyId });
  if (canned) return canned;
  const context = await buildContext({ companyId: req.companyId, path: req.path });
  let text: string;
  try {
    text = (await generate(buildPrompt(context, req.messages))).trim();
  } catch (e) {
    throw new ModelError(String((e as Error)?.message ?? e));
  }
  return text.replace(/^ASSISTANT:\s*/i, "") || "Sorry, I couldn't produce an answer from the dashboard's data. Try rephrasing the question.";
}
