// Fill a DEV database with clearly-marked SAMPLE results so every page has something to show
// without running Gemini or the store scrapers. Never point this at production.
//
// Usage: npm run db:sample            (adds/refreshes sample data)
//        npm run db:sample -- --clear (removes it again)
//
// Everything written here is tagged: sources are https://example.com/sample/..., text starts with
// "[Sample]", store apps have store_id "sample.<slug>", contacts are fictional placeholders ("<First> Sample"),
// and the extra demo companies have origin 'sample'. The seed list uses real company names, so every
// number below is ILLUSTRATIVE and tagged — never a real figure.
//
// Shape of the data (so a modeled MAU/DAU proxy has something to calibrate on and something to fill in):
//  - anchors: company-wide MAU (company/press-reported, recent, medium/high confidence), some with DAU too;
//  - gaps: passing companies with no reported MAU/DAU, only store data (and sometimes registered users);
//  - stale or low-confidence MAU (2022–2024, analytics estimate), one sub-product figure (product_MAU);
//  - one below-bar company and two with no data at all.
// Qualifications are computed with the real decide() over the inserted rows, exactly like stepQualify.
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

import { migrate, hasDb, q, one } from "../src/lib/db";
import { seedCompanies } from "../src/lib/seed";
import { decide, fmt, type Confidence, type Verdict } from "../src/lib/qualify";

const SRC = "https://example.com/sample";
const TAG = "[Sample]";
const BAR = 1_000_000;
const THIS_YEAR = new Date().getFullYear();
const TODAY = new Date().toISOString().slice(0, 10);

/** Fictional demo companies, added the same way "Add a company" does. They stay "not run". */
const DEMO_COMPANIES = [
  { name: "Demo Lending Co", segment: "nbfc_lending" },
  { name: "Sample Neobank", segment: "neobank" },
  { name: "Example Microfinance", segment: "microfinance" },
  { name: "Test Insurtech", segment: "insurance" },
];

type SourceType = "company_reported" | "press_reported" | "analytics_estimate";
type Reported = { value: number; as_of: string; type: SourceType };
type Profile = {
  /** company-wide MAU */
  mau?: Reported;
  /** DAU as a share of MAU (same source/date as the MAU) */
  dauRatio?: number;
  users?: Reported & { metric: "users" | "customers" };
  /** a figure that covers one product only: stored as product_MAU so the verdict ignores it */
  productMau?: Reported & { product: string };
  /** cumulative Play installs today; omitted = no Play app */
  installs?: number;
  /** App Store ratings count; omitted = no iOS app */
  ios?: number;
  /** chart rank on the latest snapshot */
  rank?: { store: "play" | "ios"; rank: number; chart: string };
};

const PLAY_FREE = "Play Store India · Finance · Top free";
const PLAY_GROSS = "Play Store India · Finance · Top grossing";
const IOS_FREE = "App Store India · Finance · Top free";
const M = 1_000_000;

/**
 * ILLUSTRATIVE sample profiles, keyed by seed company name. Not real figures.
 * Anything not listed (e.g. a newly added seed company) gets no data → fail_no_data.
 */
const PROFILES: Record<string, Profile> = {
  // ---- anchors: company-wide MAU, recent, medium/high confidence (6 also with DAU)
  "HDFC Bank": { mau: { value: 32 * M, as_of: "2026-09", type: "company_reported" }, dauRatio: 0.16, installs: 150 * M, ios: 1_200_000 },
  "State Bank of India": { mau: { value: 70 * M, as_of: "2025-12", type: "press_reported" }, installs: 220 * M, ios: 900_000, rank: { store: "play", rank: 12, chart: PLAY_FREE } },
  "ICICI Bank": { mau: { value: 24 * M, as_of: "2026-06", type: "company_reported" }, installs: 110 * M, ios: 600_000 },
  "Axis Bank": { mau: { value: 14 * M, as_of: "2025-10", type: "press_reported" }, installs: 70 * M, ios: 350_000 },
  "Kotak Mahindra Bank": { mau: { value: 11 * M, as_of: "FY 2025-26", type: "company_reported" }, installs: 60 * M, ios: 400_000 },
  "Bajaj Finserv": { mau: { value: 28 * M, as_of: "2026-09", type: "company_reported" }, installs: 180 * M, ios: 250_000 },
  PhonePe: { mau: { value: 210 * M, as_of: "2026-06", type: "company_reported" }, dauRatio: 0.38, installs: 900 * M, ios: 2_100_000, rank: { store: "play", rank: 2, chart: PLAY_FREE } },
  Paytm: { mau: { value: 85 * M, as_of: "2026-09", type: "company_reported" }, dauRatio: 0.3, installs: 600 * M, ios: 1_500_000, rank: { store: "play", rank: 9, chart: PLAY_GROSS } },
  CRED: { mau: { value: 13 * M, as_of: "2025-11", type: "press_reported" }, installs: 60 * M, ios: 800_000 },
  Groww: { mau: { value: 16 * M, as_of: "2026-09", type: "company_reported" }, dauRatio: 0.22, installs: 120 * M, ios: 700_000, rank: { store: "ios", rank: 5, chart: IOS_FREE } },
  Zerodha: { mau: { value: 7.5 * M, as_of: "2026-03", type: "company_reported" }, dauRatio: 0.28, installs: 45 * M, ios: 400_000 },
  "Angel One": { mau: { value: 9 * M, as_of: "2026-09", type: "press_reported" }, dauRatio: 0.2, installs: 80 * M, ios: 300_000, rank: { store: "play", rank: 18, chart: PLAY_FREE } },

  // ---- reported MAU but stale (2022–2024 → low) or only an analytics estimate (low): not anchors
  "IDFC FIRST Bank": { mau: { value: 4.5 * M, as_of: "2023-03", type: "press_reported" }, installs: 25 * M, ios: 150_000 },
  "Federal Bank": { mau: { value: 2.2 * M, as_of: "2022-12", type: "company_reported" }, installs: 12 * M, ios: 50_000 },
  Jupiter: { mau: { value: 1.2 * M, as_of: "2024-06", type: "press_reported" }, installs: 10.5 * M, ios: 60_000 },
  Moneyview: { mau: { value: 5 * M, as_of: "2025-12", type: "analytics_estimate" }, installs: 50 * M },

  // ---- below the bar (small reported MAU, small install base)
  "Ujjivan Small Finance Bank": { mau: { value: 250_000, as_of: "2025-12", type: "company_reported" }, installs: 900_000 },

  // ---- no reported MAU/DAU: store data only (some with registered users / customers) → needs a modeled estimate
  "AU Small Finance Bank": { users: { metric: "customers", value: 11 * M, as_of: "2026-03", type: "company_reported" }, installs: 18 * M, ios: 60_000 },
  KreditBee: { users: { metric: "users", value: 70 * M, as_of: "2025-09", type: "press_reported" }, installs: 80 * M },
  Navi: { users: { metric: "users", value: 32 * M, as_of: "2026-06", type: "press_reported" }, installs: 60 * M, ios: 120_000, rank: { store: "play", rank: 41, chart: PLAY_FREE } },
  Upstox: { users: { metric: "users", value: 12 * M, as_of: "2026-03", type: "company_reported" }, installs: 30 * M, ios: 200_000 },
  Policybazaar: { productMau: { value: 3 * M, as_of: "2025-08", type: "press_reported", product: "WhatsApp policy-renewal bot" }, installs: 15 * M, ios: 80_000 },
  ACKO: { installs: 12 * M, ios: 40_000 },
  "Go Digit General Insurance": { installs: 11 * M, ios: 20_000 },
  LIC: { users: { metric: "customers", value: 290 * M, as_of: "2025-03", type: "company_reported" }, installs: 40 * M, ios: 300_000 },
  "Suryoday Small Finance Bank": { installs: 2.5 * M },
  "Karnataka Bank": { users: { metric: "customers", value: 14 * M, as_of: "2025-06", type: "company_reported" }, installs: 4 * M },
  "Star Health Insurance": { users: { metric: "customers", value: 22 * M, as_of: "2026-03", type: "company_reported" }, installs: 7 * M, ios: 30_000 },
  "Nippon India Mutual Fund": { ios: 30_000 },
  "HDFC Life": { ios: 25_000 },

  // ---- no data at all: "CreditAccess Grameen", "Edelweiss Life Insurance" (not listed)
};

const STAGES = ["qualified", "researching", "ready_to_contact", "contacted", "meeting", "won"];
const SIGNALS = ["funding", "app_launch", "cx_hiring", "leadership_hire", "partnership", "expansion"];
const PERSONAS = [
  { persona: "digital", title: "Head of Digital Banking" },
  { persona: "cx", title: "VP, Customer Experience" },
  { persona: "product", title: "Director of Product" },
  { persona: "collections", title: "Head of Collections" },
];
const FIRST = ["Asha", "Rohan", "Meera", "Vikram", "Neha", "Arjun", "Kavya", "Siddharth"];
const CONTACT_DATES = ["2026-11", "2026-08", "2026-02", "2025-12", "2025-03", "2024-06", "2023-09"];
/** Play-snapshot days before today: 15 daily snapshots spread over the last 20 days. */
const SNAP_DAYS = [20, 19, 18, 17, 15, 14, 13, 11, 10, 8, 6, 5, 3, 1, 0];
const BANDS = [1e3, 5e3, 1e4, 5e4, 1e5, 5e5, 1e6, 5e6, 1e7, 5e7, 1e8, 5e8, 1e9, 5e9];

const THEME_LABEL: Record<string, string> = {
  onboarding_kyc: "Onboarding / KYC problems",
  login_otp: "Login / OTP issues",
  support_unresponsive: "Unresponsive customer support",
  loan_status_followup: "Loan / application status follow-up",
  collections_calls: "Collections / recovery calls",
  app_bugs_performance: "App bugs & performance",
  payments_failed: "Failed payments / transactions",
  charges_fees: "Charges & fees",
};
const THEME_EXAMPLE: Record<string, string> = {
  onboarding_kyc: "Video KYC keeps failing at the last step.",
  login_otp: "OTP never arrives so I cannot log in.",
  support_unresponsive: "Raised a ticket a week ago, no reply from support.",
  loan_status_followup: "Application shows 'in process' for days with no update.",
  collections_calls: "Getting repeated recovery calls even after paying.",
  app_bugs_performance: "App crashes after the latest update.",
  payments_failed: "Money debited but the payment shows failed.",
  charges_fees: "Unexpected charges deducted without explanation.",
};
const LENDING = ["nbfc_lending", "cards_bnpl", "microfinance"];

/** Deterministic 0..1 from a string, so re-running gives the same numbers. */
function rnd(seed: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** Google Play's page label for a precise install count, e.g. 63,412,000 → "50,000,000+". */
function band(n: number): { label: string; floor: number } {
  const floor = [...BANDS].reverse().find((b) => n >= b) ?? 0;
  return { label: `${floor.toLocaleString("en-US")}+`, floor };
}

/** Same age rule as the pipeline's stepScale: start by source type, 2+ years old → low. */
function reportedConfidence(r: Reported): Confidence {
  const base: Confidence = r.type === "company_reported" ? "high" : r.type === "press_reported" ? "medium" : "low";
  const y = Number(r.as_of.match(/(20\d\d)/g)?.slice(-1)[0]);
  return y && y <= THIS_YEAR - 2 ? "low" : base;
}

async function clear() {
  await q(`DELETE FROM drafts WHERE subject LIKE $1`, [`${TAG}%`]);
  await q(`DELETE FROM contacts WHERE source_url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM signals WHERE url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM articles WHERE url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM growth_points WHERE source_url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM qualifications WHERE reason LIKE $1`, [`${TAG}%`]);
  await q(`DELETE FROM scale_estimates WHERE source_url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM review_insights WHERE source_url LIKE $1 OR app_id LIKE 'sample.%'`, [`${SRC}%`]);
  await q(`DELETE FROM app_snapshots WHERE source_url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM apps WHERE store_id LIKE 'sample.%' OR url LIKE $1`, [`${SRC}%`]); // cascades to snapshots
  await q(`DELETE FROM scores WHERE breakdown->>'sample' = 'true'`);
  await q(`DELETE FROM alerts WHERE url LIKE $1`, [`${SRC}%`]);
  await q(`DELETE FROM runs WHERE icp->>'sample' = 'true'`); // cascades to its jobs
  await q(`UPDATE pipeline SET stage='new', notes=NULL WHERE notes LIKE $1`, [`${TAG}%`]);
  await q(`DELETE FROM companies WHERE origin='sample'`);
}

type Co = { id: number; name: string; segment: string };

/** Verified Play/iOS apps, snapshots and the store-derived estimates stepApps would write. */
async function seedStores(c: Co, p: Profile, slug: string, r: (salt: number) => number) {
  if (p.installs != null) {
    const app = await one<{ id: number }>(
      `INSERT INTO apps(company_id, store, store_id, title, developer, url, verified_match, match_note)
       VALUES ($1,'play',$2,$3,$4,$5,true,$6)
       ON CONFLICT (company_id, store, store_id) DO UPDATE SET verified_match=true RETURNING id`,
      [c.id, `sample.${slug}`, `${TAG} ${c.name}`, `${TAG} ${c.name}`, `${SRC}/${slug}/play`, `${TAG} sample app, not a real store listing`],
    );
    // 0.8%–3% of the install base downloaded per month, so DOWNLOADS_SQL has ≥7 days of history to measure.
    const perDay = (p.installs * (0.008 + r(20) * 0.022)) / 30;
    const ratingsShare = 0.015 + r(21) * 0.025;
    const score = +(3.6 + r(22) * 1.0).toFixed(1);
    for (const days of SNAP_DAYS) {
      const max = Math.round(p.installs - perDay * days);
      const b = band(max);
      const ratings = Math.round(max * ratingsShare);
      const latest = days === 0;
      await q(
        `INSERT INTO app_snapshots(app_id, captured_at, installs_band, min_installs, max_installs, ratings_count, reviews_count, score, chart_rank, chart_name, source_url, origin)
         VALUES ($1, now() - ($2 || ' days')::interval - interval '1 hour', $3,$4,$5,$6,$7,$8,$9,$10,$11,'live')`,
        [app!.id, String(days), b.label, b.floor, max, ratings, Math.round(ratings * 0.3), score,
         latest && p.rank?.store === "play" ? p.rank.rank : null, latest && p.rank?.store === "play" ? p.rank.chart : null, `${SRC}/${slug}/play`],
      );
    }
    const b = band(p.installs);
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, value_band, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,'installs',$2,$3,$4,'install_band',$5,$6,'medium',$7)`,
      [c.id, Math.round(p.installs), b.label, TODAY, `${SRC}/${slug}/play`, `${TAG} Google Play India: ${c.name}`,
       `${TAG} Illustrative precise cumulative Play installs: ${Math.round(p.installs).toLocaleString("en-IN")} (page label ${b.label}). Total downloads, not monthly actives; not real data.`],
    );
    // Review velocity tracks daily use loosely: ~0.3–1.5 English reviews/day per million installs.
    const perDayReviews = Math.max(1, Math.round((p.installs / M) * (0.3 + r(23) * 1.2)));
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,'review_velocity',$2,$3,'review_velocity',$4,$5,'medium',$6)`,
      [c.id, perDayReviews, TODAY, `${SRC}/${slug}/reviews`, `${TAG} Google Play India reviews: ${c.name}`,
       `${TAG} Engagement / DAU proxy: illustrative ${perDayReviews} English reviews per day over the last 30 days. Not a user count; not real data.`],
    );
  }
  if (p.ios != null) {
    const app = await one<{ id: number }>(
      `INSERT INTO apps(company_id, store, store_id, title, developer, url, verified_match, match_note)
       VALUES ($1,'ios',$2,$3,$4,$5,true,$6)
       ON CONFLICT (company_id, store, store_id) DO UPDATE SET verified_match=true RETURNING id`,
      [c.id, `sample.${slug}`, `${TAG} ${c.name}`, `${TAG} ${c.name}`, `${SRC}/${slug}/ios`, `${TAG} sample app, not a real store listing`],
    );
    await q(
      `INSERT INTO app_snapshots(app_id, captured_at, ratings_count, score, chart_rank, chart_name, source_url, origin)
       VALUES ($1, now() - interval '1 hour', $2,$3,$4,$5,$6,'live')`,
      [app!.id, p.ios, +(3.8 + r(24) * 0.9).toFixed(1), p.rank?.store === "ios" ? p.rank.rank : null, p.rank?.store === "ios" ? p.rank.chart : null, `${SRC}/${slug}/ios`],
    );
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,'ratings',$2,$3,'ratings_volume',$4,$5,'medium',$6)`,
      [c.id, p.ios, TODAY, `${SRC}/${slug}/ios`, `${TAG} App Store India: ${c.name}`,
       `${TAG} Illustrative App Store ratings count: a signal of an engaged iOS user base, not a user count; not real data.`],
    );
  }
  if (p.rank) {
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,'rank',$2,$3,'chart_rank',$4,$5,'medium',$6)`,
      [c.id, p.rank.rank, TODAY, `${SRC}/charts/${p.rank.store}`, `${TAG} ${p.rank.chart}`,
       `${TAG} Illustrative chart rank. Complementary evidence: raises confidence but never qualifies a company by itself.`],
    );
  }
}

/** Reported MAU / DAU / users / customers / product_MAU, as stepScale would store them. */
async function seedReported(c: Co, p: Profile, slug: string) {
  const ins = (metric: string, f: Reported, note: string) =>
    q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [c.id, metric, Math.round(f.value), f.as_of, f.type, `${SRC}/${slug}/${metric.toLowerCase()}`,
       `${TAG} ${c.name} ${metric} (${f.as_of})`, reportedConfidence(f), `${TAG} Illustrative figure, not real data. ${note}`.trim()],
    );
  if (p.mau) await ins("MAU", p.mau, "Company-wide monthly active users.");
  if (p.mau && p.dauRatio) await ins("DAU", { ...p.mau, value: p.mau.value * p.dauRatio }, "Company-wide daily active users.");
  if (p.users) await ins(p.users.metric, p.users, `Registered ${p.users.metric}, not monthly actives.`);
  if (p.productMau) await ins("product_MAU", p.productMau, `Covers only: ${p.productMau.product}.`);
}

/** Read back exactly what stepQualify reads and run the real decide(). */
async function qualify(c: Co) {
  const est = await q<{ id: number; metric: string; value_numeric: string | null; proxy_type: string; confidence: Confidence; as_of: string | null }>(
    `SELECT id, metric, value_numeric, proxy_type, confidence, as_of FROM scale_estimates WHERE company_id=$1`,
    [c.id],
  );
  const snaps = await q<{ store: string; installs_band: string | null; min_installs: string | null; max_installs: string | null; ratings_count: string | null; chart_rank: number | null }>(
    `SELECT DISTINCT ON (a.store) a.store, s.installs_band, s.min_installs, s.max_installs, s.ratings_count, s.chart_rank
     FROM apps a JOIN app_snapshots s ON s.app_id=a.id
     WHERE a.company_id=$1 AND a.verified_match AND s.origin='live'
     ORDER BY a.store, s.captured_at DESC`,
    [c.id],
  );
  const play = snaps.find((s) => s.store === "play");
  const ios = snaps.find((s) => s.store === "ios");
  const ranks = snaps.map((s) => s.chart_rank).filter((x): x is number => x != null);
  const d = decide(
    BAR,
    est.map((e) => ({ ...e, value_numeric: e.value_numeric == null ? null : Number(e.value_numeric) })),
    {
      play_min_installs: play?.max_installs != null ? Number(play.max_installs) : play?.min_installs != null ? Number(play.min_installs) : null,
      play_band: play?.max_installs != null ? `${fmt(Number(play.max_installs))} (page label ${play.installs_band})` : play?.installs_band ?? null,
      ios_ratings: ios?.ratings_count != null ? Number(ios.ratings_count) : null,
      best_rank: ranks.length ? Math.min(...ranks) : null,
    },
    100,
  );
  await q(
    `INSERT INTO qualifications(company_id, verdict, reason, confidence, best_estimate_id, stickiness_dau_mau, mau_bar, decided_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (company_id) DO UPDATE SET verdict=EXCLUDED.verdict, reason=EXCLUDED.reason, confidence=EXCLUDED.confidence,
       best_estimate_id=EXCLUDED.best_estimate_id, stickiness_dau_mau=EXCLUDED.stickiness_dau_mau, mau_bar=EXCLUDED.mau_bar, decided_at=now()`,
    [c.id, d.verdict, `${TAG} ${d.reason}`, d.confidence, d.best_estimate_id, d.stickiness == null ? null : +d.stickiness.toFixed(3), BAR],
  );
  return d.verdict;
}

/** Star distribution + pain themes for the feedback tab (illustrative, tagged). */
async function seedFeedback(c: Co, slug: string, r: (salt: number) => number) {
  const sample = 300 + Math.floor(r(30) * 200);
  const low = 0.15 + r(31) * 0.25;
  const n1 = Math.round(sample * low * 0.7);
  const n2 = Math.round(sample * low) - n1;
  const n5 = Math.round((sample - n1 - n2) * (0.55 + r(32) * 0.2));
  const n3 = Math.round((sample - n1 - n2 - n5) * 0.4);
  const n4 = sample - n1 - n2 - n3 - n5;
  const dist = { "1": n1, "2": n2, "3": n3, "4": n4, "5": n5 };
  const avg = (n1 + 2 * n2 + 3 * n3 + 4 * n4 + 5 * n5) / sample;
  const pool = LENDING.includes(c.segment)
    ? ["loan_status_followup", "collections_calls", "support_unresponsive", "charges_fees", "app_bugs_performance"]
    : c.segment === "insurance"
      ? ["support_unresponsive", "onboarding_kyc", "app_bugs_performance", "payments_failed", "login_otp"]
      : ["onboarding_kyc", "support_unresponsive", "payments_failed", "login_otp", "app_bugs_performance"];
  const start = Math.floor(r(33) * 2);
  const picked = pool.slice(start, start + 4);
  const classified = Math.round((n1 + n2) * 0.85);
  const weights = picked.map((_, i) => (4 - i) + r(34 + i) * 2);
  const wsum = weights.reduce((a, b) => a + b, 0);
  const themes = picked
    .map((t, i) => {
      const count = Math.max(1, Math.round((classified * weights[i]) / wsum));
      return {
        theme: t,
        label: THEME_LABEL[t],
        count,
        share: +(count / classified).toFixed(3),
        examples: [{ text: `${TAG} ${THEME_EXAMPLE[t]}`, date: TODAY, stars: 1 }],
      };
    })
    .sort((a, b) => b.count - a.count);
  // DO NOTHING: never overwrite a real review_insights row for this company
  await q(
    `INSERT INTO review_insights(company_id, app_id, sample, avg_stars, star_dist, low_star_share, themes, source_url, captured_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,now()) ON CONFLICT (company_id) DO NOTHING`,
    [c.id, `sample.${slug}`, sample, +avg.toFixed(2), JSON.stringify(dist), +((n1 + n2) / sample).toFixed(3), JSON.stringify(themes), `${SRC}/${slug}/reviews`],
  );
}

async function main() {
  if (!hasDb()) {
    console.error("DATABASE_URL is not set. Add a DEV Neon connection string to .env.local first.");
    process.exit(1);
  }
  await migrate();
  await clear();
  if (process.argv.includes("--clear")) {
    console.log("Sample data removed.");
    return;
  }
  await seedCompanies();

  for (const d of DEMO_COMPANIES) {
    const row = await one<{ id: number }>(
      `INSERT INTO companies(name, segment, aliases, origin) VALUES ($1,$2,$3,'sample')
       ON CONFLICT (name) DO UPDATE SET segment=EXCLUDED.segment RETURNING id`,
      [d.name, d.segment, [d.name]],
    );
    await q(`INSERT INTO pipeline(company_id, stage) VALUES ($1,'new') ON CONFLICT DO NOTHING`, [row!.id]);
  }

  // Only the seed list: companies someone added by hand are left alone (no sample verdict on them).
  const companies = await q<Co>(`SELECT id, name, segment FROM companies WHERE origin = 'seed' ORDER BY id`);
  const run = await one<{ id: number }>(
    `INSERT INTO runs(icp, finished_at, stats) VALUES ($1, now(), $2) RETURNING id`,
    [JSON.stringify({ sample: true, mau_bar: BAR }), JSON.stringify({ sample: true })],
  );

  const verdicts = new Map<number, Verdict>();
  let n = 0;
  for (const c of companies) {
    const p = PROFILES[c.name] ?? {};
    const r = (salt: number) => rnd(c.name, salt);
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

    await seedStores(c, p, slug, r);
    await seedReported(c, p, slug);
    const verdict = await qualify(c);
    verdicts.set(c.id, verdict);
    const passed = verdict === "pass" || verdict === "needs_review";

    // Steps the pipeline would have run
    const steps = passed ? ["apps", "scale", "qualify", "growth", "news", "contacts", "feedback", "score", "draft"] : ["apps", "scale", "qualify"];
    for (const [i, step] of steps.entries()) {
      const err = c.name === "Karnataka Bank" && step === "news";
      await q(
        `INSERT INTO jobs(run_id, company_id, step, status, attempts, error, created_at, updated_at)
         VALUES ($1,$2,$3,$4,1,$5, now() - ($6 || ' minutes')::interval, now() - ($6 || ' minutes')::interval)`,
        [run!.id, c.id, step, err ? "error" : "done", err ? `${TAG} Gemini quota exceeded, retry later` : null, String(120 - n * 3 - i)],
      );
    }
    n++;

    if (!passed) {
      await q(
        `INSERT INTO pipeline(company_id, stage, notes) VALUES ($1,'disqualified',$2)
         ON CONFLICT (company_id) DO UPDATE SET stage='disqualified', notes=EXCLUDED.notes, updated_at=now()`,
        [c.id, `${TAG} ${verdict === "fail_no_data" ? "no data" : "below bar"}`],
      );
      continue;
    }

    // Growth points (3 years): reported MAU where there is one, otherwise cumulative installs (never a made-up MAU).
    const g = 1.15 + r(6) * 0.3;
    const growthMetric = p.mau ? "MAU" : p.installs != null ? "installs_band" : p.users ? p.users.metric : null;
    const latest = p.mau?.value ?? p.installs ?? p.users?.value ?? null;
    if (growthMetric && latest) {
      for (const [k, year] of [2024, 2025, 2026].entries()) {
        await q(
          `INSERT INTO growth_points(company_id, year, metric, value_numeric, source_url, confidence, is_projection, method_note)
           VALUES ($1,$2,$3,$4,$5,'medium',false,$6)`,
          [c.id, year, growthMetric, Math.round(latest / g ** (2 - k)), `${SRC}/${slug}/growth`, `${TAG} illustrative figure, not real data`],
        );
      }
    }

    // News + one buying signal
    const sig = SIGNALS[Math.floor(r(7) * SIGNALS.length)];
    const summary = {
      funding: "raised a new funding round to expand digital lending",
      app_launch: "launched a redesigned mobile app",
      cx_hiring: "is hiring for customer-experience and support roles",
      leadership_hire: "appointed a new Chief Digital Officer",
      partnership: "announced a partnership to add UPI-based features",
      expansion: "is expanding into tier-2 and tier-3 cities",
    }[sig];
    const newsDate = `2026-11-${String(10 + Math.floor(r(8) * 19)).padStart(2, "0")}`;
    await q(
      `INSERT INTO articles(company_id, title, url, publisher, published_at, topic, origin) VALUES ($1,$2,$3,'Sample News',$4,'digital','sample')`,
      [c.id, `${TAG} ${c.name} ${summary}`, `${SRC}/${slug}/news`, newsDate],
    );
    await q(
      `INSERT INTO signals(company_id, type, summary, url, event_date, origin) VALUES ($1,$2,$3,$4,$5,'sample')`,
      [c.id, sig, `${TAG} ${c.name} ${summary}.`, `${SRC}/${slug}/news`, newsDate],
    );

    // Fictional contacts: one from search, about half also one named in an article. Confidence follows the
    // pipeline's rules (search: dated within a year → medium; article: within 24 months → medium).
    const fi = Math.floor(r(10) * FIRST.length);
    const pi = Math.floor(r(9) * PERSONAS.length);
    const people = [
      { type: "search", first: FIRST[fi], ...PERSONAS[pi], date: CONTACT_DATES[Math.floor(r(25) * CONTACT_DATES.length)] },
      ...(r(26) < 0.55
        ? [{ type: "article", first: FIRST[(fi + 3) % FIRST.length], ...PERSONAS[(pi + 1) % PERSONAS.length], date: CONTACT_DATES[Math.floor(r(27) * CONTACT_DATES.length)] }]
        : []),
    ];
    let contactId: number | null = null;
    let contactFirst = people[0].first;
    for (const ps of people) {
      const y = Number(ps.date.slice(0, 4));
      const ageMonths = (THIS_YEAR - y) * 12 + (new Date().getMonth() + 1 - Number(ps.date.slice(5, 7)));
      const conf = ps.type === "search" ? (y >= THIS_YEAR - 1 ? "medium" : "low") : ageMonths <= 24 ? "medium" : "low";
      const fullName = `${ps.first} Sample`;
      const row = await one<{ id: number }>(
        `INSERT INTO contacts(company_id, full_name, title, persona, source_url, source_date, public_activity_note, confidence, source_type, evidence)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
        [c.id, fullName, ps.title, ps.persona, `${SRC}/${slug}/${ps.type === "search" ? "team" : "news"}`, ps.date,
         ps.type === "search" ? `${TAG} fictional placeholder contact` : null, conf, ps.type,
         ps.type === "article"
           ? `${TAG} "${fullName}, ${ps.title} at ${c.name}, said the team is investing in digital journeys." (fictional)`
           : `${TAG} Listed on the company's leadership page (fictional placeholder).`],
      );
      if (row && contactId == null) {
        contactId = row.id;
        contactFirst = ps.first;
      }
    }

    if (p.installs != null) await seedFeedback(c, slug, r);

    // Score
    const parts = {
      scale: +(12 + r(11) * 13).toFixed(1),
      growth: +(6 + r(12) * 14).toFixed(1),
      digital_intent: +(8 + r(13) * 12).toFixed(1),
      buying_signal: +(5 + r(14) * 10).toFixed(1),
      engagement: +(2 + r(15) * 8).toFixed(1),
      store_rank: p.rank ? +(5 - p.rank.rank / 25).toFixed(1) : 0,
      contact: 5,
    };
    const total = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
    await q(
      `INSERT INTO scores(company_id, total, breakdown) VALUES ($1,$2,$3)
       ON CONFLICT (company_id) DO UPDATE SET total=EXCLUDED.total, breakdown=EXCLUDED.breakdown, computed_at=now()`,
      [c.id, total, JSON.stringify({ parts, sample: true })],
    );

    // Draft (a few already approved / sent)
    const status = r(17) < 0.12 ? "approved" : r(17) < 0.18 ? "sent_manually" : "draft";
    await q(
      `INSERT INTO drafts(company_id, contact_id, subject, body, insights_used, status) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        c.id,
        contactId,
        `${TAG} Voice AI for ${c.name}'s customer journeys`,
        `Hi ${contactFirst},\n\nSaw that ${c.name} ${summary}. Teams at this scale often see support volumes spike with growth; RevRag's voice agents handle onboarding, KYC nudges and collections calls in Indian languages.\n\nWorth a 20-minute chat next week?\n\n— This is a sample draft for testing the review flow.`,
        JSON.stringify([{ label: "Signal", text: `${c.name} ${summary}`, source_url: `${SRC}/${slug}/news` }]),
        status,
      ],
    );

    const stage = verdict === "pass" ? STAGES[Math.floor(r(18) * STAGES.length)] : "researching";
    await q(
      `INSERT INTO pipeline(company_id, stage, notes) VALUES ($1,$2,$3)
       ON CONFLICT (company_id) DO UPDATE SET stage=EXCLUDED.stage, notes=EXCLUDED.notes, updated_at=now()`,
      [c.id, stage, `${TAG} demo stage`],
    );
  }

  // Google Alerts inbox
  const alertCos = companies.filter((c) => verdicts.get(c.id) === "pass").slice(0, 6);
  for (const [i, c] of alertCos.entries()) {
    await q(
      `INSERT INTO alerts(message_uid, alert_query, title, url, snippet, received_at, company_id)
       VALUES ($1,$2,$3,$4,$5, now() - ($6 || ' hours')::interval, $7) ON CONFLICT DO NOTHING`,
      [
        900000 + i,
        `"${c.name}"`,
        `${TAG} ${c.name} expands digital customer support`,
        `${SRC}/alerts/${i}`,
        `${TAG} Illustrative alert snippet for testing the Alerts page.`,
        String(i * 7 + 2),
        c.id,
      ],
    );
  }

  const counts = await one<Record<string, number>>(
    `SELECT count(*)::int AS companies, count(ql.verdict)::int AS qualified,
       count(*) FILTER (WHERE c.origin='sample')::int AS demo FROM companies c LEFT JOIN qualifications ql ON ql.company_id=c.id`,
  );
  // Anchors: company-wide MAU, medium/high confidence, dated this year or last.
  const mix = await one<Record<string, number>>(
    `WITH m AS (
       SELECT c.id, ql.verdict,
         bool_or(e.metric='MAU' AND e.confidence IN ('medium','high') AND substring(e.as_of from '20\\d\\d')::int >= $1 - 1) AS anchor,
         bool_or(e.metric='DAU') AS has_dau,
         bool_or(e.metric IN ('MAU','DAU')) AS has_reported
       FROM companies c JOIN qualifications ql ON ql.company_id=c.id
       LEFT JOIN scale_estimates e ON e.company_id=c.id
       WHERE c.origin = 'seed' GROUP BY c.id, ql.verdict)
     SELECT count(*) FILTER (WHERE anchor)::int AS anchors,
            count(*) FILTER (WHERE anchor AND has_dau)::int AS anchors_dau,
            count(*) FILTER (WHERE NOT has_reported AND verdict IN ('pass','needs_review'))::int AS to_model,
            (SELECT count(*)::int FROM apps WHERE store_id LIKE 'sample.%') AS apps,
            (SELECT count(*)::int FROM app_snapshots WHERE source_url LIKE $2) AS snapshots
     FROM m`,
    [THIS_YEAR, `${SRC}%`],
  );
  const byVerdict = await q<{ verdict: string; confidence: string | null; n: number }>(
    `SELECT verdict, confidence, count(*)::int n FROM qualifications WHERE reason LIKE $1 GROUP BY 1,2 ORDER BY 1,2`,
    [`${TAG}%`],
  );
  console.log(`Sample data ready: ${counts!.companies} companies (${counts!.qualified} with results, ${counts!.demo} demo companies not yet run).`);
  console.log(
    `  ${mix!.anchors} MAU anchors (${mix!.anchors_dau} with DAU), ${mix!.to_model} passing companies with no reported MAU/DAU, ` +
      `${mix!.apps} sample apps, ${mix!.snapshots} snapshots.`,
  );
  console.log(`  verdicts: ${byVerdict.map((v) => `${v.verdict}/${v.confidence ?? "-"}=${v.n}`).join(", ")}`);
}

main().catch((e) => {
  console.error("Sample seed failed:", (e as Error).message);
  process.exit(1);
});
