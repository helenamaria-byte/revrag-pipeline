import type { ActivityField, EvidenceQuality, ScoreDetail, SupportingItem } from "@/lib/card-fields";
export type { ActivityField, EvidenceQuality, ScoreDetail, ScoreItem, SupportingItem } from "@/lib/card-fields";

export type Verdict = "pass" | "needs_review" | "fail_below_bar" | "fail_no_data";

/** Fixed MAU/DAU slots, supporting evidence and score explanation shared by list rows and the profile. */
export type CardFields = {
  mau_field?: ActivityField | null;
  dau_field?: ActivityField | null;
  supporting?: SupportingItem[] | null;
  evidence_quality?: EvidenceQuality | null;
  /** Modeled MAU reaches the ICP bar but the verdict is not a pass. */
  needs_verification?: boolean | null;
  mau_bar?: number | null;
  score_detail?: ScoreDetail | null;
};
export type Conf = "high" | "medium" | "low";

export type CompanyRow = CardFields & {
  id: number;
  name: string;
  segment: string;
  origin: string;
  verdict: Verdict | null;
  reason: string | null;
  confidence: Conf | null;
  mau_value: number | null;
  mau_band: string | null;
  mau_metric: string | null;
  mau_proxy: string | null;
  mau_source_url: string | null;
  mau_as_of: string | null;
  play_installs: string | null;
  /** Precise cumulative Google Play install count (the page shows a band like "10,000,000+"). */
  play_installs_exact: number | null;
  /** Android downloads per 30 days, measured from daily snapshots of the precise Play count. */
  downloads_per_month: number | null;
  /** Days of snapshot history the rate is measured over; null/0 = only one snapshot so far. */
  downloads_days: number | null;
  review_per_day?: number | null;
  ios_ratings: number | null;
  best_rank: number | null;
  best_rank_chart: string | null;
  stickiness: number | null;
  /** Modeled MAU/DAU when the company does not report one (lib/proxy). */
  modeled_mau?: { value: number; low: number; high: number } | null;
  modeled_dau?: { value: number; low: number; high: number } | null;
  modeled_conf?: Conf | null;
  cagr: number | null;
  articles_count: number;
  top_signal: { type: string; summary: string; url: string } | null;
  contact: { full_name: string; title: string; source_url: string } | null;
  score_total: number | null;
  score_breakdown: Record<string, number> | null;
  draft_status: string | null;
  stage: string | null;
  contacts_count?: number | null;
  /** total = low-star reviews classified (denominator for count). */
  top_pain?: { theme: string; label: string; share: number; count?: number; total?: number | null } | null;
  evidence_class?: string | null;
  next_action?: string | null;
  readiness?: { stage: string; blockers: string[] } | null;
  low_star_share?: number | null;
  avg_stars?: number | null;
};

export type FeedbackTheme = {
  theme: string;
  label: string;
  count: number;
  share: number;
  examples?: { text: string; date: string | null; stars: number | null }[] | null;
};

export type Feedback = {
  sample: number;
  avg_stars: number | null;
  star_dist: Record<string, number> | null;
  low_star_share: number | null;
  themes: FeedbackTheme[] | null;
  source_url: string | null;
  captured_at: string | null;
};

export type Snapshot = {
  installs_band: string | null;
  min_installs: number | null;
  /** Precise cumulative Play install count (Play only). */
  max_installs: number | null;
  ratings_count: number | null;
  score: number | null;
  chart_rank: number | null;
  chart_name: string | null;
  captured_at: string | null;
  source_url: string | null;
};

export type Draft = {
  id: number;
  contact_id: number | null;
  subject: string;
  body: string;
  insights_used: { label: string; text: string; source_url: string }[] | null;
  status: string;
  updated_at: string | null;
};

export type CompanyDetail = CardFields & {
  next_action?: string | null;
  company: {
    id: number;
    name: string;
    segment: string;
    aliases: string[] | null;
    website: string | null;
    description: string | null;
    origin: string | null;
  };
  apps: {
    id: number;
    store: string;
    store_id: string;
    title: string;
    developer: string | null;
    url: string | null;
    verified_match: boolean;
    match_note: string | null;
    snapshot: Snapshot | null;
  }[];
  estimates: {
    id: number;
    metric: string;
    value_numeric: number | string | null;
    value_band: string | null;
    as_of: string | null;
    proxy_type: string;
    source_url: string | null;
    source_title: string | null;
    confidence: Conf | null;
    method_note: string | null;
    why?: string[];
  }[];
  /** Bullet highlights explaining the verdict's confidence level. */
  verdict_why?: string[] | null;
  /** Modeled MAU/DAU (see lib/proxy). */
  modeled?: import("@/lib/proxy").ModeledScale | null;
  qualification: {
    verdict: Verdict | null;
    reason: string | null;
    confidence: Conf | null;
    stickiness_dau_mau: number | string | null;
    mau_bar: number | string | null;
  } | null;
  growth: {
    year: number;
    metric: string;
    value_numeric: number | string | null;
    value_band: string | null;
    source_url: string | null;
    confidence: Conf | null;
    is_projection: boolean;
    method_note: string | null;
    why?: string[];
  }[];
  cagr: number | string | null;
  /** Android-only downloads per month measured from Play's precise install count (daily snapshots, or an archived capture as the start point). */
  downloads: {
    per_month: number | null;
    days: number | null;
    from_count: number | null;
    to_count: number | null;
    from_date: string | null;
    to_date: string | null;
    /** 'archive' when the start point is an Internet Archive capture of the Play page, else 'live'. */
    from_origin?: "live" | "archive" | null;
    from_source?: string | null;
  } | null;
  articles: { id: number; title: string; url: string; publisher: string | null; published_at: string | null; topic: string | null; origin: string | null }[];
  signals: { id: number; type: string; summary: string; url: string; event_date: string | null; detected_at: string | null; origin: string | null }[];
  contacts: {
    id: number;
    full_name: string;
    title: string;
    persona: string | null;
    source_url: string | null;
    source_date: string | null;
    linkedin_url: string | null;
    public_activity_note: string | null;
    confidence: Conf | null;
    source_type?: "search" | "article" | string | null;
    evidence?: string | null;
    why?: string[];
  }[];
  feedback?: Feedback | null;
  score: { total: number; breakdown: { parts: Record<string, number>; weights: Record<string, number> } | null } | null;
  drafts: Draft[];
  pipeline: { stage: string; owner: string | null; notes: string | null } | null;
  jobs: { step: string; status: string; error: string | null; updated_at: string | null }[];
};

export type BoardCard = {
  id: number;
  name: string;
  segment: string;
  stage: string | null;
  owner: string | null;
  notes: string | null;
  score_total: number | null;
  verdict: Verdict | null;
};

/** Postgres numerics may arrive as strings. */
export function num(v: number | string | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
