import gplay from "google-play-scraper";
import { q, one } from "./db";
import { generate, extractJson, hasGemini } from "./gemini";

export const THEMES = {
  onboarding_kyc: "Onboarding / KYC problems",
  login_otp: "Login / OTP issues",
  support_unresponsive: "Unresponsive customer support",
  loan_status_followup: "Loan / application status follow-up",
  collections_calls: "Collections / recovery calls",
  app_bugs_performance: "App bugs & performance",
  payments_failed: "Failed payments / transactions",
  charges_fees: "Charges & fees",
  other: "Other",
} as const;
export type Theme = keyof typeof THEMES;

/** Themes RevRag's voice/chat agents directly address. */
export const REVRAG_THEMES: Theme[] = ["onboarding_kyc", "support_unresponsive", "loan_status_followup", "collections_calls"];

export const THEME_PHRASE: Record<Theme, string> = {
  onboarding_kyc: "KYC/onboarding problems",
  login_otp: "login/OTP issues",
  support_unresponsive: "unresponsive customer support",
  loan_status_followup: "loan/application status follow-ups",
  collections_calls: "collections/recovery calls",
  app_bugs_performance: "app bugs or performance",
  payments_failed: "failed payments",
  charges_fees: "charges and fees",
  other: "other issues",
};

export type ThemeRow = {
  theme: Theme;
  label: string;
  count: number;
  share: number;
  examples: { text: string; date: string | null; stars: number }[];
};

type Review = { text: string; score: number; date: string | null };

const playUrl = (appId: string) => `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}&hl=en_IN&gl=IN`;

/** Pull the newest Play reviews, compute star stats in code, and classify 1–2★ texts into pain themes. */
export async function computeFeedback(companyId: number): Promise<{ sample: number; top: ThemeRow | null } | null> {
  const app = await one<{ store_id: string }>(
    `SELECT store_id FROM apps WHERE company_id=$1 AND store='play' AND verified_match LIMIT 1`,
    [companyId],
  );
  if (!app) return null;
  const res = await gplay.reviews({ appId: app.store_id, sort: 2 as never, num: 500, country: "in", lang: "en" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const raw: any[] = Array.isArray(res) ? res : (res as any).data ?? [];
  const reviews: Review[] = raw
    .filter((r) => Number(r.score) >= 1 && Number(r.score) <= 5)
    .map((r) => ({
      text: String(r.text ?? "").trim(),
      score: Number(r.score),
      date: r.date ? new Date(r.date).toISOString().slice(0, 10) : null,
    }));
  if (!reviews.length) return null;

  const dist: Record<string, number> = { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 };
  for (const r of reviews) dist[String(r.score)]++;
  const avg = reviews.reduce((s, r) => s + r.score, 0) / reviews.length;
  const low = reviews
    .filter((r) => r.score <= 2 && r.text.length >= 8)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, 150);
  const lowShare = (dist["1"] + dist["2"]) / reviews.length;

  const assigned: (Theme | null)[] = low.map(() => null);
  if (low.length && hasGemini()) {
    const keys = Object.keys(THEMES) as Theme[];
    const text = await generate(
      `Classify each Google Play review of an Indian financial-services app into exactly ONE main complaint theme.
Themes:
- onboarding_kyc: account opening, sign-up, KYC, video KYC, document verification
- login_otp: cannot log in, OTP not received, MPIN/password/biometric issues
- support_unresponsive: customer care not responding, no resolution, tickets ignored, cannot reach support
- loan_status_followup: loan/credit application status, disbursal delays, approval pending, limit not given
- collections_calls: harassment or excessive calls/messages about repayment, recovery agents
- app_bugs_performance: crashes, slow, errors, features not working
- payments_failed: failed/stuck transactions, money debited but not credited, refunds
- charges_fees: hidden charges, high interest, fees, penalties
- other: anything else
Return ONLY JSON: {"labels":[{"i":<review index>,"t":"<theme>"}]} with one entry per review.

REVIEWS:
${low.map((r, i) => `${i}: ${r.text.replace(/\s+/g, " ").slice(0, 400)}`).join("\n")}`,
    );
    const out = extractJson<{ labels: { i: number; t: string }[] }>(text);
    for (const l of out?.labels ?? []) {
      if (Number.isInteger(l.i) && l.i >= 0 && l.i < low.length && keys.includes(l.t as Theme)) assigned[l.i] = l.t as Theme;
    }
  }

  const classified = low.map((r, i) => ({ r, t: assigned[i] })).filter((x): x is { r: Review; t: Theme } => !!x.t);
  const total = classified.length;
  const themes: ThemeRow[] = (Object.keys(THEMES) as Theme[])
    .map((t) => {
      const mine = classified.filter((x) => x.t === t);
      return {
        theme: t,
        label: THEMES[t],
        count: mine.length,
        share: total ? +(mine.length / total).toFixed(3) : 0,
        // quotes copied from the review objects, never from the model
        examples: mine.slice(0, 2).map((x) => ({
          text: x.r.text.length > 160 ? x.r.text.slice(0, 159) + "…" : x.r.text,
          date: x.r.date,
          stars: x.r.score,
        })),
      };
    })
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count);

  const url = playUrl(app.store_id);
  await q(
    `INSERT INTO review_insights(company_id, app_id, sample, avg_stars, star_dist, low_star_share, themes, source_url, captured_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now())
     ON CONFLICT (company_id) DO UPDATE SET app_id=EXCLUDED.app_id, sample=EXCLUDED.sample, avg_stars=EXCLUDED.avg_stars,
       star_dist=EXCLUDED.star_dist, low_star_share=EXCLUDED.low_star_share, themes=EXCLUDED.themes,
       source_url=EXCLUDED.source_url, captured_at=now()`,
    [companyId, app.store_id, reviews.length, +avg.toFixed(2), JSON.stringify(dist), +lowShare.toFixed(3), JSON.stringify(themes), url],
  );

  // buying signal: a RevRag-relevant theme carrying ≥25% of recent low-star complaints
  const top = themes.find((t) => REVRAG_THEMES.includes(t.theme)) ?? null;
  await q(`DELETE FROM signals WHERE company_id=$1 AND type='cx_pain' AND origin='reviews'`, [companyId]);
  if (top && top.share >= 0.25 && total >= 10) {
    await q(
      `INSERT INTO signals(company_id, type, summary, url, event_date, origin) VALUES ($1,'cx_pain',$2,$3,$4,'reviews')
       ON CONFLICT (company_id, url, type) DO UPDATE SET summary=EXCLUDED.summary, event_date=EXCLUDED.event_date, detected_at=now()`,
      [companyId,
       `${Math.round(top.share * 100)}% of recent 1–2★ Play reviews (${top.count} of ${total} classified) mention ${THEME_PHRASE[top.theme]}`,
       url, new Date().toISOString().slice(0, 10)],
    );
  }
  return { sample: reviews.length, top };
}

/** Top RevRag-relevant theme from stored insights, for drafts. */
export async function topRevragPain(companyId: number) {
  const r = await one<{ themes: ThemeRow[]; source_url: string; sample: number }>(
    `SELECT themes, source_url, sample FROM review_insights WHERE company_id=$1`,
    [companyId],
  );
  const t = r?.themes?.find((x) => REVRAG_THEMES.includes(x.theme) && x.count >= 3);
  return t && r ? { ...t, source_url: r.source_url, phrase: THEME_PHRASE[t.theme] } : null;
}
