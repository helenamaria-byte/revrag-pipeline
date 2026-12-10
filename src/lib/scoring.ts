/** Fit score weights (total 100). Shown in the UI so every score can be explained. */
export const WEIGHTS = {
  scale: 25,
  growth: 20,
  digital_intent: 20,
  buying_signal: 15,
  engagement: 10,
  store_rank: 5,
  contact: 5,
} as const;

export type ScoreInput = {
  bar: number;
  mau: number | null; // sourced MAU if any
  play_min_installs: number | null;
  verdict_confidence: "high" | "medium" | "low" | null;
  cagr: number | null; // e.g. 0.25 = 25%/yr, from sourced points only
  articles: { topic: string; published_at: string | null }[];
  signals: { type: string; event_date: string | null; detected_at: string }[];
  best_rank: number | null;
  contacts: number;
  review_per_day?: number | null; // Play reviews/day over 30 days (engagement / DAU proxy)
};

function monthsAgo(d: string | null): number | null {
  if (!d) return null;
  const t = Date.parse(d);
  if (Number.isNaN(t)) return null;
  return (Date.now() - t) / (30 * 24 * 3600 * 1000);
}

export function computeScore(i: ScoreInput) {
  const confMult = { high: 1, medium: 0.85, low: 0.7 }[i.verdict_confidence ?? "low"];

  // Scale: how far above the bar, log scale. 1x bar = 40%, 10x = 80%, 100x = 100%.
  const effective = i.mau ?? (i.play_min_installs ? i.play_min_installs / 10 : null);
  let scaleFrac = 0;
  if (effective && effective >= i.bar) scaleFrac = Math.min(1, 0.4 + 0.4 * Math.log10(effective / i.bar));
  const scale = WEIGHTS.scale * scaleFrac * confMult;

  // Growth: 0% CAGR = 0, 50%+ = full.
  const growth = i.cagr == null ? 0 : WEIGHTS.growth * Math.max(0, Math.min(1, i.cagr / 0.5));

  // Digital intent: count, recency and share of digital-topic articles over the last 12 months.
  const recent = i.articles.filter((a) => {
    const m = monthsAgo(a.published_at);
    return m == null || m <= 12;
  });
  const digitalShare = recent.length ? recent.filter((a) => a.topic === "digital" || a.topic === "product").length / recent.length : 0;
  const intent = WEIGHTS.digital_intent * Math.min(1, recent.length / 8) * (0.5 + 0.5 * digitalShare);

  // Buying signals: strongest recent signal, weighted by recency (90 days = full).
  const strength: Record<string, number> = {
    funding: 1, app_launch: 1, cx_hiring: 1, leadership_hire: 0.9, regulatory: 0.7,
    rating_drop: 0.8, cx_pain: 0.9, partnership: 0.7, expansion: 0.8, other: 0.4,
  };
  let sig = 0;
  for (const s of i.signals) {
    const m = monthsAgo(s.event_date) ?? monthsAgo(s.detected_at) ?? 12;
    const rec = m <= 3 ? 1 : m <= 6 ? 0.7 : m <= 12 ? 0.4 : 0.1;
    sig = Math.max(sig, (strength[s.type] ?? 0.4) * rec);
  }
  const buying = WEIGHTS.buying_signal * Math.min(1, sig + Math.min(0.2, (i.signals.length - 1) * 0.05));

  const rank =
    i.best_rank == null ? 0 : i.best_rank <= 10 ? WEIGHTS.store_rank : i.best_rank <= 50 ? WEIGHTS.store_rank * 0.7 : i.best_rank <= 100 ? WEIGHTS.store_rank * 0.4 : 0;

  const contact = i.contacts > 0 ? WEIGHTS.contact : 0;

  // Engagement: Play reviews per day on a log scale. 1/day ≈ 13%, 20/day ≈ 57%, 200+/day = full.
  const v = i.review_per_day ?? 0;
  const engagement = WEIGHTS.engagement * Math.max(0, Math.min(1, Math.log10(1 + v) / Math.log10(201)));

  const parts = {
    scale: +scale.toFixed(1),
    growth: +growth.toFixed(1),
    digital_intent: +intent.toFixed(1),
    buying_signal: +Math.max(0, buying).toFixed(1),
    engagement: +engagement.toFixed(1),
    store_rank: +rank.toFixed(1),
    contact,
  };
  const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { total, parts };
}

export function cagr(first: number, last: number, years: number): number | null {
  if (!(first > 0) || !(last > 0) || years <= 0) return null;
  return Math.pow(last / first, 1 / years) - 1;
}
