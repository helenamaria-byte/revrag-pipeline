/**
 * Loads the inputs for the modeled MAU / DAU proxy (see ./proxy) from the database and runs the model.
 * Read-only; computed at read time, nothing is stored. Uses the same rules as the qualify step:
 * verified apps only, live snapshots only. Sub-product figures never become the company figure; the newest
 * product_MAU is passed separately as a lower bound (see "Product lower bound" in ./proxy).
 * Stale (3+ years old) reported MAU / DAU are still loaded: the model decides to ignore them and says so in why[].
 */
import { q } from "./db";
import { getIcp } from "./settings";
import { yearOf, productScope, type Confidence } from "./qualify";
import { buildCalibration, modelScale, type ModeledScale, type ProxyInput } from "./proxy";

/** Same rule as DOWNLOADS_SQL in queries.ts (copied to avoid an import cycle), restricted to verified live Play apps. */
const DOWNLOADS_SQL = `
  SELECT CASE WHEN extract(epoch FROM d.to_date - d.from_date) / 86400.0 >= 7
              THEN round(GREATEST(d.to_count - d.from_count, 0) / (extract(epoch FROM d.to_date - d.from_date) / 86400.0) * 30)::float
         END AS per_month
  FROM (
    SELECT (array_agg(sn.max_installs::float ORDER BY sn.captured_at ASC))[1] AS from_count,
           (array_agg(sn.max_installs::float ORDER BY sn.captured_at DESC))[1] AS to_count,
           min(sn.captured_at) AS from_date, max(sn.captured_at) AS to_date
    FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
    WHERE ap.company_id=c.id AND ap.store='play' AND ap.verified_match AND sn.origin='live'
      AND sn.max_installs IS NOT NULL AND sn.captured_at > now() - interval '35 days'
  ) d WHERE d.from_count IS NOT NULL`;

const SIGNALS_SQL = `
  SELECT c.id AS company_id, c.segment,
    pa.installs AS play_installs, ia.ratings AS ios_ratings, dl.per_month AS downloads_per_month,
    (SELECT e.value_numeric::float FROM scale_estimates e WHERE e.company_id=c.id AND e.metric='review_velocity' ORDER BY e.id DESC LIMIT 1) AS review_per_day,
    (SELECT min(x.chart_rank) FROM (
       SELECT DISTINCT ON (ap.store) sn.chart_rank FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
       WHERE ap.company_id=c.id AND ap.verified_match AND sn.origin='live' ORDER BY ap.store, sn.captured_at DESC) x) AS best_rank
  FROM companies c
  LEFT JOIN LATERAL (SELECT COALESCE(sn.max_installs, sn.min_installs)::float AS installs FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
     WHERE ap.company_id=c.id AND ap.store='play' AND ap.verified_match AND sn.origin='live' ORDER BY sn.captured_at DESC LIMIT 1) pa ON true
  LEFT JOIN LATERAL (SELECT sn.ratings_count::float AS ratings FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
     WHERE ap.company_id=c.id AND ap.store='ios' AND ap.verified_match AND sn.origin='live' ORDER BY sn.captured_at DESC LIMIT 1) ia ON true
  LEFT JOIN LATERAL (${DOWNLOADS_SQL}) dl ON true
  ORDER BY c.id`;

const REPORTED_SQL = `
  SELECT company_id, metric, value_numeric::float AS value, confidence, as_of, method_note
  FROM scale_estimates
  WHERE proxy_type IN ('company_reported','press_reported','analytics_estimate')
    AND metric IN ('MAU','DAU','users','customers','product_MAU') AND value_numeric > 0`;

type SignalRow = {
  company_id: number; segment: string; play_installs: number | null; ios_ratings: number | null;
  downloads_per_month: number | null; review_per_day: number | null; best_rank: number | null;
};
type ReportedRow = { company_id: number; metric: string; value: number; confidence: Confidence; as_of: string | null; method_note: string | null };

const CONF_ORDER: Record<string, number> = { low: 1, medium: 2, high: 3 };
/** Same ordering as decide(): most recent year, then higher confidence, then the larger (company-wide) number. */
const byRecency = (a: ReportedRow, b: ReportedRow) =>
  yearOf(b.as_of) - yearOf(a.as_of) || (CONF_ORDER[b.confidence] ?? 0) - (CONF_ORDER[a.confidence] ?? 0) || b.value - a.value;

const num = (v: unknown): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

export async function loadProxyInputs(): Promise<ProxyInput[]> {
  const [signals, reported] = await Promise.all([q<SignalRow>(SIGNALS_SQL), q<ReportedRow>(REPORTED_SQL)]);
  const byCompany = new Map<number, ReportedRow[]>();
  for (const r of reported) {
    const list = byCompany.get(r.company_id) ?? [];
    list.push({ ...r, value: Number(r.value) });
    byCompany.set(r.company_id, list);
  }
  return signals.map((s) => {
    const rep = byCompany.get(s.company_id) ?? [];
    const mau = rep.filter((r) => r.metric === "MAU").sort(byRecency)[0];
    const dau = rep.filter((r) => r.metric === "DAU").sort(byRecency)[0];
    const users = rep.filter((r) => r.metric === "users" || r.metric === "customers");
    // newest product MAU; among the same year, higher confidence then the larger (tightest lower bound)
    const pm = rep.filter((r) => r.metric === "product_MAU").sort(byRecency)[0];
    return {
      company_id: s.company_id,
      segment: s.segment,
      reported_mau: mau?.value ?? null,
      reported_mau_conf: mau?.confidence ?? null,
      reported_mau_year: mau ? yearOf(mau.as_of) : 0,
      reported_dau: dau?.value ?? null,
      reported_dau_conf: dau?.confidence ?? null,
      reported_dau_year: dau ? yearOf(dau.as_of) : 0,
      registered_users: users.length ? Math.max(...users.map((u) => u.value)) : null,
      play_installs: num(s.play_installs),
      downloads_per_month: num(s.downloads_per_month),
      review_per_day: num(s.review_per_day),
      ios_ratings: num(s.ios_ratings),
      best_rank: num(s.best_rank),
      product_mau: pm?.value ?? null,
      product_mau_conf: pm?.confidence ?? null,
      product_mau_year: pm ? yearOf(pm.as_of) : 0,
      product_mau_label: pm ? productScope(pm.method_note) : null,
    };
  });
}

async function barOr(bar?: number): Promise<number> {
  if (bar != null) return bar;
  return (await getIcp()).mau_bar;
}

/** Modeled scale for every company, calibrated on all of them. */
export async function modeledScaleAll(bar?: number): Promise<Map<number, ModeledScale>> {
  const [rows, b] = await Promise.all([loadProxyInputs(), barOr(bar)]);
  const cal = buildCalibration(rows);
  return new Map(rows.map((r) => [r.company_id, modelScale(r, cal, b)]));
}

/** Modeled scale for one company (calibration still uses every company). */
export async function modeledScaleFor(companyId: number, bar?: number): Promise<ModeledScale | null> {
  const [rows, b] = await Promise.all([loadProxyInputs(), barOr(bar)]);
  const row = rows.find((r) => r.company_id === companyId);
  if (!row) return null;
  return modelScale(row, buildCalibration(rows), b);
}
