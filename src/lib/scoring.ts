/**
 * Fit score (total 100). Scale is the entry gate (verdict); priority comes from evidence tied to RevRag use cases.
 * Store rank only raises verdict confidence and contacts are readiness, so neither earns points here.
 */
export const WEIGHTS = {
  scale: 25,
  why_now: 40, // brief listed 25/35/15/10/10 (= 95); the missing 5 goes to why_now, the stated priority
  growth: 15,
  digital_intent: 10,
  engagement: 10,
} as const;

export type Relevance = "high" | "medium" | "low";

export type SignalIn = {
  id?: number;
  type: string;
  summary?: string | null;
  event_date: string | null;
  detected_at: string;
  relevance?: Relevance | null; // from classifySignal; computed here when missing
  event_key?: string | null; // same event from several outlets counts once
};

export type ScoreInput = {
  bar: number;
  mau: number | null; // deciding reported activity figure (MAU / DAU / MTU / product lower bound), if any
  play_min_installs: number | null; // used only for proxy leads (installs / 10)
  verdict_confidence: "high" | "medium" | "low" | null;
  cagr: number | null; // e.g. 0.25 = 25%/yr, from sourced points of one metric and scope only
  articles: { id?: number; topic: string; published_at: string | null }[];
  signals: SignalIn[];
  review_per_day?: number | null; // Play reviews/day over 30 days (engagement / DAU proxy)
  // evidence ids carried through to the breakdown
  scale_evidence_id?: number | null;
  growth_evidence?: (number | string)[];
  engagement_evidence_id?: number | null;
};

function monthsAgo(d: string | null | undefined): number | null {
  if (!d) return null;
  const t = Date.parse(d);
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / (30 * 24 * 3600 * 1000);
}

// ---------------------------------------------------------------- signal classification

const WORKFLOW_RULES: [string, RegExp][] = [
  ["onboarding_kyc", /\b(on-?board\w*|e-?kyc|v-?kyc|video kyc|kyc|account opening|sign-?ups?|activation|re-?kyc)\b/i],
  ["collections", /\b(collections?|recover(y|ies)|delinquen\w*|npa|overdue|emi bounce|repayment|arrears)\b/i],
  ["claims", /\b(claims?|settlement ratio)\b/i],
  ["support", /\b(customer (service|support|care|experience)|cx\b|contact cent(er|re)|call cent(er|re)|grievance|complaints?|ombudsman|helpline|support (volume|tickets?|calls?)|call volumes?|service transformation|outage|downtime|app (crash|glitch|issues?))\b/i],
  ["sales_conversion", /\b(lead conversion|cross-?sell|upsell|telesales|tele-?calling|renewals?|persistency)\b/i],
];

// AI assistants / bots: the company is automating conversations (medium: intent, not pain)
const AI_RE = /\b(chatbot|voice ?bot|conversational ai|ai agents?|genai|virtual assistant)\b/i;
const HIRING_RE = /\b(hir(e|es|ed|ing)|recruit\w*|appoint\w*|jobs?|vacanc\w*|headcount)\b/i;
const CX_ROLE_RE = /\b(customer (service|experience|support|care)|cx|contact cent|call cent|collections?|service)\b/i;
const LOW_RE = /\b(branch(es)?|expan(d|ds|ded|sion)|new offices?|footprint|csr|award|sponsor\w*|dividend|stock|shares?|q[1-4] results|profit|net income)\b/i;

/** Keyword rules on type + summary: how relevant the signal is to RevRag use cases and which workflow it touches. */
export function classifySignal(type: string, summary: string | null | undefined): { relevance: Relevance; workflow: string | null } {
  const text = `${type.replace(/_/g, " ")} ${summary ?? ""}`;
  const workflow = WORKFLOW_RULES.find(([, re]) => re.test(text))?.[0] ?? (AI_RE.test(text) ? "support" : null);
  const aiOnly = !WORKFLOW_RULES.some(([, re]) => re.test(text)) && workflow === "support";
  if (type === "cx_pain" || type === "rating_drop") return { relevance: "high", workflow: workflow ?? "support" };
  if (type === "cx_hiring") return { relevance: "high", workflow: workflow ?? "support" };
  if (HIRING_RE.test(text) && CX_ROLE_RE.test(text)) return { relevance: "high", workflow: workflow ?? "support" };
  if (workflow && workflow !== "sales_conversion" && !aiOnly) return { relevance: "high", workflow };
  if (["funding", "app_launch", "leadership_hire", "partnership", "regulatory"].includes(type) || workflow)
    return { relevance: "medium", workflow };
  if (type === "expansion" || LOW_RE.test(text)) return { relevance: "low", workflow };
  return { relevance: "low", workflow };
}

// ---------------------------------------------------------------- event dedupe

const STOP = new Set(
  ("a an the and or of to in on for with by at from as is are was were be been its it this that these those into over under via " +
    "new first india india's indian launch launches launched launching unveil unveils unveiled rolls rolled out introduce introduces introduced " +
    "announces announced announce company news bank ltd limited plans plan will has have up offer offers offering").split(/\s+/),
);
function stem(w: string) {
  if (w.length > 6) w = w.replace(/(ing|ed)$/, "");
  return w.length > 4 ? w.replace(/s$/, "") : w;
}
export function keyTokens(summary: string | null | undefined, companyName = ""): string[] {
  const own = new Set(companyName.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  return [...new Set(
    String(summary ?? "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/[\s-]+/)
      .filter((w) => w.length > 2 && !STOP.has(w) && !own.has(w) && !/^\d+$/.test(w))
      .map(stem),
  )];
}
const FAMILY: Record<string, string> = { app_launch: "launch", partnership: "launch" };

/**
 * Groups signals that describe the same event (same type family, dates within 21 days, ≥ 40% of the shorter summary's
 * key words shared). Returns event_key per signal index: "<family>:<top shared words>:<yyyy-mm>".
 */
export function eventKeys(signals: { type: string; summary?: string | null; event_date: string | null; detected_at?: string | null }[], companyName = ""): string[] {
  const toks = signals.map((s) => keyTokens(s.summary, companyName));
  const date = (s: (typeof signals)[number]) => Date.parse(s.event_date ?? s.detected_at ?? "") || 0;
  const parent = signals.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < signals.length; i++)
    for (let j = i + 1; j < signals.length; j++) {
      const fi = FAMILY[signals[i].type] ?? signals[i].type;
      const fj = FAMILY[signals[j].type] ?? signals[j].type;
      if (fi !== fj) continue;
      const di = date(signals[i]), dj = date(signals[j]);
      if (di && dj && Math.abs(di - dj) > 21 * 864e5) continue;
      const a = new Set(toks[i]);
      const shared = toks[j].filter((w) => a.has(w)).length;
      const min = Math.min(toks[i].length, toks[j].length);
      if (min > 0 && shared >= 3 && shared / min >= 0.4) parent[find(j)] = find(i);
    }
  const keys = new Map<number, string>();
  return signals.map((s, i) => {
    const r = find(i);
    if (!keys.has(r)) {
      const members = signals.map((_, k) => k).filter((k) => find(k) === r);
      const count = new Map<string, number>();
      for (const k of members) for (const w of toks[k]) count.set(w, (count.get(w) ?? 0) + 1);
      const words = [...count.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 4).map(([w]) => w).sort();
      const d = signals[r].event_date ?? signals[r].detected_at ?? "";
      keys.set(r, `${FAMILY[signals[r].type] ?? signals[r].type}:${words.join("-") || "event"}:${String(d).slice(0, 7)}`);
    }
    return keys.get(r)!;
  });
}

// ---------------------------------------------------------------- score

const REL_W: Record<Relevance, number> = { high: 1, medium: 0.4, low: 0.15 };
const recency = (m: number) => (m <= 3 ? 1 : m <= 6 ? 0.7 : m <= 12 ? 0.4 : 0.1);

export function computeScore(i: ScoreInput) {
  const confMult = { high: 1, medium: 0.85, low: 0.7 }[i.verdict_confidence ?? "low"];

  // Scale (entry gate): how far above the bar, log scale. 1x bar = 40%, 10x = 80%, 100x = 100%.
  // A proxy lead uses installs / 10 (the same unvalidated assumption as the verdict) at its lower confidence.
  const effective = i.mau ?? (i.play_min_installs ? i.play_min_installs / 10 : null);
  let scaleFrac = 0;
  if (effective && effective >= i.bar) scaleFrac = Math.min(1, 0.4 + 0.4 * Math.log10(effective / i.bar));
  const scale = WEIGHTS.scale * scaleFrac * confMult;

  // Why now: RevRag-relevant signals, weighted by relevance and recency; one event counts once (event_key).
  const byEvent = new Map<string, { v: number; id?: number }>();
  i.signals.forEach((s, k) => {
    const rel = s.relevance ?? classifySignal(s.type, s.summary).relevance;
    const m = monthsAgo(s.event_date) ?? monthsAgo(s.detected_at) ?? 12;
    const v = REL_W[rel] * recency(m);
    const key = s.event_key ?? `id:${s.id ?? k}`;
    const cur = byEvent.get(key);
    if (!cur || v > cur.v) byEvent.set(key, { v, id: s.id });
  });
  const ranked = [...byEvent.values()].sort((a, b) => b.v - a.v);
  // strongest event counts fully; the 2nd and 3rd add 30% / 15% of their value, so many medium items can't max it out
  const whyFrac = Math.min(1, ranked.slice(0, 3).reduce((acc, e, k) => acc + e.v * [1, 0.3, 0.15][k], 0));
  const why_now = WEIGHTS.why_now * whyFrac;
  const whyIds = ranked.slice(0, 3).filter((e) => e.v > 0 && e.id != null).map((e) => e.id!);

  // Growth: 0% CAGR = 0, 50%+ = full.
  const growth = i.cagr == null ? 0 : WEIGHTS.growth * Math.max(0, Math.min(1, i.cagr / 0.5));

  // Digital intent: only digital/product articles in the last 12 months, capped at 5, so news volume alone can't dominate.
  const digital = i.articles.filter((a) => {
    const m = monthsAgo(a.published_at);
    return (m == null || m <= 12) && (a.topic === "digital" || a.topic === "product");
  });
  const intent = WEIGHTS.digital_intent * Math.min(1, digital.length / 5);

  // Engagement: Play reviews per day on a log scale. 1/day ≈ 13%, 20/day ≈ 57%, 200+/day = full.
  const v = i.review_per_day ?? 0;
  const engagement = WEIGHTS.engagement * Math.max(0, Math.min(1, Math.log10(1 + v) / Math.log10(201)));

  const parts = {
    scale: +scale.toFixed(1),
    why_now: +why_now.toFixed(1),
    growth: +growth.toFixed(1),
    digital_intent: +intent.toFixed(1),
    engagement: +engagement.toFixed(1),
  };
  const evidence = {
    scale: i.scale_evidence_id != null ? [i.scale_evidence_id] : [],
    why_now: whyIds,
    growth: growth > 0 ? i.growth_evidence ?? [] : [],
    digital_intent: digital.filter((a) => a.id != null).slice(0, 5).map((a) => a.id!),
    engagement: engagement > 0 && i.engagement_evidence_id != null ? [i.engagement_evidence_id] : [],
  };
  const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { total, parts, evidence };
}

export function cagr(first: number, last: number, years: number): number | null {
  if (!(first > 0) || !(last > 0) || years <= 0) return null;
  return Math.pow(last / first, 1 / years) - 1;
}
