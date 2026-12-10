/**
 * Comparable activity fields and score explanations for company cards and rows (pure; used by queries.ts).
 *
 * Every card shows the same two slots, MAU and DAU, each Reported / Modeled / Unavailable with source, as-of date
 * and scope. Installs, monthly transacting users and product-scope figures are "supporting evidence": never in
 * the MAU/DAU slots, so PhonePe's MAU is never compared with Angel One's installs or Paytm's MTU.
 */
import { activityFigures, productScope, yearOf, type EstimateIn } from "./qualify";

export type Conf = "high" | "medium" | "low";

export type ActivityField = {
  metric: "MAU" | "DAU";
  kind: "reported" | "modeled" | "unavailable";
  value: number | null;
  low: number | null;
  high: number | null;
  as_of: string | null;
  source_url: string | null;
  /** Source title or publisher; "RevRag model" for modeled values. */
  source: string | null;
  proxy_type: string | null;
  confidence: Conf | null;
  /** null = company-wide; otherwise the product/app the figure covers (a lower bound). */
  scope: string | null;
  /** One-line basis, e.g. "from Play installs, reviews/day". */
  note: string | null;
  /** scale_estimates.id for reported values. */
  estimate_id: number | null;
};

export type SupportingItem = {
  kind: "transacting" | "product" | "installs" | "users";
  /** scale_estimates.metric, e.g. product_MAU, users, installs. */
  metric: string;
  label: string;
  value: number;
  as_of: string | null;
  source_url: string | null;
  source: string | null;
  scope: string | null;
};

export type EvidenceQuality = "reported" | "product_proxy" | "modeled" | "none";

export const EVIDENCE_QUALITY_LABEL: Record<EvidenceQuality, string> = {
  reported: "Reported company-wide",
  product_proxy: "Product-only or proxy",
  modeled: "Modeled only",
  none: "No usable figure",
};

export type EstimateRow = {
  id: number;
  company_id?: number;
  metric: string;
  value_numeric: number | string | null;
  proxy_type: string;
  confidence: Conf | null;
  as_of: string | null;
  method_note: string | null;
  source_url: string | null;
  source_title: string | null;
};

type Range = { value: number; low: number; high: number };

const REPORTED_TYPES = new Set(["company_reported", "press_reported", "analytics_estimate"]);
const CONF_ORDER: Record<string, number> = { low: 1, medium: 2, high: 3 };
const n = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Same ordering as the modeled-scale loader: most recent year, then higher confidence, then the larger number. */
function byRecency(a: EstimateRow, b: EstimateRow) {
  return (
    yearOf(b.as_of) - yearOf(a.as_of) ||
    (CONF_ORDER[b.confidence ?? ""] ?? 0) - (CONF_ORDER[a.confidence ?? ""] ?? 0) ||
    (n(b.value_numeric) ?? 0) - (n(a.value_numeric) ?? 0)
  );
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

const unavailable = (metric: "MAU" | "DAU"): ActivityField => ({
  metric, kind: "unavailable", value: null, low: null, high: null, as_of: null, source_url: null, source: null,
  proxy_type: null, confidence: null, scope: null, note: null, estimate_id: null,
});

function reportedField(metric: "MAU" | "DAU", e: EstimateRow, scope: string | null): ActivityField {
  const v = n(e.value_numeric);
  return {
    metric, kind: "reported", value: v, low: v, high: v, as_of: e.as_of, source_url: e.source_url,
    source: e.source_title || hostOf(e.source_url), proxy_type: e.proxy_type, confidence: e.confidence, scope, note: null,
    estimate_id: e.id,
  };
}

export type ModeledIn = {
  mau: Range | null;
  dau: Range | null;
  reported: { mau: boolean; dau: boolean };
  confidence: Conf | null;
  methods?: { label: string }[];
} | null | undefined;

/**
 * MAU and DAU slots for one company.
 * Order: reported company-wide (when the model also treats it as current) → modeled → older reported company-wide
 * → reported product-scope (labelled with its scope) → unavailable.
 */
export function activityFields(estimates: EstimateRow[], modeled: ModeledIn, modeledAsOf: string | null) {
  const rep = estimates.filter((e) => REPORTED_TYPES.has(e.proxy_type) && (n(e.value_numeric) ?? 0) > 0);
  const basis = modeled?.methods?.length ? `from ${modeled.methods.map((m) => m.label).join(", ")}` : null;
  const pick = (metric: "MAU" | "DAU"): ActivityField => {
    const company = rep.filter((e) => e.metric === metric).sort(byRecency)[0];
    const product = rep.filter((e) => e.metric === `product_${metric}`).sort(byRecency)[0];
    const range = metric === "MAU" ? modeled?.mau : modeled?.dau;
    const modelTreatsAsReported = metric === "MAU" ? modeled?.reported.mau : modeled?.reported.dau;
    if (company && (modelTreatsAsReported || !range)) return reportedField(metric, company, null);
    if (range && !modelTreatsAsReported)
      return {
        metric, kind: "modeled", value: range.value, low: range.low, high: range.high, as_of: modeledAsOf,
        source_url: "/methodology#modeled-mau", source: "RevRag model", proxy_type: "modeled",
        confidence: modeled?.confidence ?? null, scope: null, note: basis, estimate_id: null,
      };
    if (company) return reportedField(metric, company, null);
    if (product) return reportedField(metric, product, productScope(product.method_note) ?? "one product");
    return unavailable(metric);
  };
  return { mau: pick("MAU"), dau: pick("DAU") };
}

const PRODUCT_LABEL: Record<string, string> = {
  product_MAU: "Product MAU",
  product_DAU: "Product DAU",
  product_users: "Product users",
  product_customers: "Product customers",
};

/** Installs, transacting users, product figures and registered users: context, never the MAU/DAU slots. */
export function supportingEvidence(estimates: EstimateRow[], shown: (number | null)[] = []): SupportingItem[] {
  const shownIds = new Set(shown.filter((x) => x != null).map(String));
  const out: SupportingItem[] = [];
  const asIn = estimates.map((e) => ({ ...e, value_numeric: n(e.value_numeric), confidence: (e.confidence ?? "low") as Conf })) as EstimateIn[];
  const acts = activityFigures(asIn);
  const mtu = acts.filter((a) => a.kind === "MTU" && !a.scope).sort((a, b) => byRecency(a.e as unknown as EstimateRow, b.e as unknown as EstimateRow))[0];
  const src = (e: { source_title?: string | null; source_url?: string | null }) => e.source_title || hostOf(e.source_url ?? null);
  if (mtu) {
    const e = mtu.e as unknown as EstimateRow;
    out.push({ kind: "transacting", metric: e.metric, label: "Monthly transacting users", value: mtu.value, as_of: e.as_of, source_url: e.source_url, source: src(e), scope: null });
  }
  const seen = new Set<string>();
  const products = estimates
    .filter((e) => /^product_/.test(e.metric) && (n(e.value_numeric) ?? 0) > 0 && !shownIds.has(`${e.id}`))
    .sort(byRecency)
    .filter((e) => {
      const k = `${e.metric}|${productScope(e.method_note) ?? ""}`; // newest figure per product and metric
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 2);
  for (const e of products)
    out.push({
      kind: "product",
      metric: e.metric,
      label: PRODUCT_LABEL[e.metric] ?? e.metric.replace(/^product_/, "product ").replace(/_/g, " "),
      value: n(e.value_numeric)!, as_of: e.as_of, source_url: e.source_url, source: src(e), scope: productScope(e.method_note) ?? "one product",
    });
  const installs = estimates.filter((e) => e.metric === "installs" && (n(e.value_numeric) ?? 0) > 0).sort((a, b) => b.id - a.id)[0];
  if (installs)
    out.push({ kind: "installs", metric: "installs", label: "Play installs (cumulative)", value: n(installs.value_numeric)!, as_of: installs.as_of, source_url: installs.source_url, source: "Google Play", scope: null });
  return out;
}

export function evidenceQuality(mau: ActivityField, dau: ActivityField, evidenceClass: string | null, supporting: SupportingItem[]): EvidenceQuality {
  if ((mau.kind === "reported" && !mau.scope) || (dau.kind === "reported" && !dau.scope)) return "reported";
  if (mau.kind === "reported" || dau.kind === "reported" || evidenceClass === "proxy_lead" || supporting.some((s) => s.kind === "transacting" || /^product_(MAU|DAU|MTU)$/.test(s.metric)))
    return "product_proxy";
  if (mau.kind === "modeled" || dau.kind === "modeled") return "modeled";
  return "none";
}

// ------------------------------------------------------------------------------------------------ score detail

export type ScoreItem = {
  text: string;
  url: string | null;
  date: string | null;
  /** Review-derived signal: how many of how many classified low-star reviews. */
  review?: { count: number; total: number } | null;
  relevance?: string | null;
  /** Signal type for why-now items. */
  type?: string;
};

export type ScoreDetail = {
  total: number;
  parts: Record<string, number>;
  weights: Record<string, number>;
  items: Record<string, ScoreItem[]>;
  /** Strongest dated, sourced reason to act: the top why-now event that earned points. */
  reason: (ScoreItem & { points: number }) | null;
};

export type SignalRow = {
  id: number;
  type: string;
  summary: string | null;
  url: string | null;
  event_date: string | null;
  detected_at?: string | null;
  relevance?: string | null;
  origin?: string | null;
};
export type ArticleRow = { id: number; title: string; url: string | null; published_at: string | null; publisher?: string | null };
export type GrowthRow = { id: number; year: number; metric: string; value_numeric: number | string | null; source_url: string | null; is_projection?: boolean };

/** "(2 of 18 classified)" in a review-derived cx_pain summary. */
export function reviewCounts(summary: string | null | undefined): { count: number; total: number } | null {
  const m = String(summary ?? "").match(/\((\d+)\s+of\s+(\d+)\s+classified\)/i);
  return m ? { count: Number(m[1]), total: Number(m[2]) } : null;
}

type Breakdown = {
  parts?: Record<string, number>;
  weights?: Record<string, number>;
  evidence?: Record<string, (number | string)[]>;
  cagr?: number | null;
  cagr_metric?: string | null;
  cagr_scope?: string | null;
  cagr_from_year?: number | null;
  cagr_to_year?: number | null;
} | null;

const MTU_RE = /monthly\s+transacting\s+users?|\bMTUs?\b/i;
const fmtN = (v: number) =>
  v >= 1e9 ? `${+(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : String(v);

/** Which items earned each score component, resolved from the ids stored in scores.breakdown.evidence. */
export function scoreDetail(
  total: number | null,
  breakdown: Breakdown,
  lookups: { signals: SignalRow[]; articles: ArticleRow[]; estimates: EstimateRow[]; growth: GrowthRow[] },
): ScoreDetail | null {
  if (total == null || !breakdown?.parts) return null;
  const ev = breakdown.evidence ?? {};
  const sig = new Map(lookups.signals.map((s) => [s.id, s]));
  const art = new Map(lookups.articles.map((a) => [a.id, a]));
  const est = new Map(lookups.estimates.map((e) => [e.id, e]));
  const gp = new Map(lookups.growth.map((g) => [g.id, g]));
  const items: Record<string, ScoreItem[]> = {};

  const estItem = (e: EstimateRow): ScoreItem => {
    const v = n(e.value_numeric);
    const scope = productScope(e.method_note);
    if (e.metric === "review_velocity") return { text: `${v} Play reviews per day (activity signal, not a user count)`, url: e.source_url, date: e.as_of };
    if (e.metric === "installs") return { text: `${v != null ? fmtN(v) : "?"} Play installs ÷ 10 (proxy lead)`, url: e.source_url, date: e.as_of };
    const metric = /^(product_)?users$/.test(e.metric) && MTU_RE.test(e.method_note ?? "") ? "monthly transacting users" : e.metric.replace(/^product_/, "");
    return {
      text: `${v != null ? fmtN(v) : "?"} ${metric}${scope ? ` (${scope} only)` : ""}, ${e.proxy_type.replace(/_/g, " ")}`,
      url: e.source_url,
      date: e.as_of,
    };
  };

  items.scale = (ev.scale ?? []).map((id) => est.get(Number(id))).filter((e): e is EstimateRow => !!e).map(estItem);
  items.why_now = (ev.why_now ?? [])
    .map((id) => sig.get(Number(id)))
    .filter((s): s is SignalRow => !!s)
    .map((s) => ({
      text: s.summary ?? s.type.replace(/_/g, " "),
      url: s.url,
      date: s.event_date ?? (s.detected_at ? String(s.detected_at).slice(0, 10) : null),
      review: s.origin === "reviews" || s.type === "cx_pain" ? reviewCounts(s.summary) : null,
      relevance: s.relevance ?? null,
      type: s.type,
    }));
  items.growth = (ev.growth ?? [])
    .map((id): ScoreItem | null => {
      const s = String(id);
      if (s.startsWith("est:")) {
        const e = est.get(Number(s.slice(4)));
        return e ? estItem(e) : null;
      }
      const g = gp.get(Number(id));
      if (!g) return null;
      const v = n(g.value_numeric);
      return { text: `${g.year}: ${v != null ? fmtN(v) : "?"} ${g.metric}`, url: g.source_url, date: String(g.year) };
    })
    .filter((x): x is ScoreItem => !!x);
  if (items.growth.length && breakdown.cagr != null)
    items.growth.unshift({
      text: `CAGR ${(breakdown.cagr * 100).toFixed(0)}%/yr on ${breakdown.cagr_metric ?? "one metric"}${breakdown.cagr_scope && breakdown.cagr_scope !== "company" ? ` (${breakdown.cagr_scope})` : ""}, ${breakdown.cagr_from_year ?? "?"}–${breakdown.cagr_to_year ?? "?"}`,
      url: null,
      date: null,
    });
  items.digital_intent = (ev.digital_intent ?? [])
    .map((id) => art.get(Number(id)))
    .filter((a): a is ArticleRow => !!a)
    .map((a) => ({ text: a.title, url: a.url, date: a.published_at ? String(a.published_at).slice(0, 10) : null }));
  items.engagement = (ev.engagement ?? []).map((id) => est.get(Number(id))).filter((e): e is EstimateRow => !!e).map(estItem);

  const top = items.why_now.find((i) => i.url && i.date) ?? items.why_now[0] ?? null;
  return {
    total,
    parts: breakdown.parts,
    weights: breakdown.weights ?? {},
    items,
    reason: top && (breakdown.parts.why_now ?? 0) > 0 ? { ...top, points: breakdown.parts.why_now ?? 0 } : null,
  };
}
