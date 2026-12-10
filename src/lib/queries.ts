import { q, one } from "./db";
import { cagrFromPoints } from "./growth";

const REVRAG_THEMES_SQL = `ARRAY['onboarding_kyc','support_unresponsive','loan_status_followup','collections_calls']`;

/**
 * Android downloads per month, measured: the change in Google Play's precise cumulative install count
 * between the oldest and newest daily snapshot in the last 35 days, scaled to 30 days.
 * Only reported once at least 7 days of history exist (Google updates the count in steps).
 */
const DOWNLOADS_SQL = (companyRef: string) => `
  SELECT d.from_count, d.to_count, d.from_date, d.to_date,
         round(extract(epoch FROM d.to_date - d.from_date) / 86400.0, 1)::float AS days,
         CASE WHEN extract(epoch FROM d.to_date - d.from_date) / 86400.0 >= 7
              THEN round(GREATEST(d.to_count - d.from_count, 0) / (extract(epoch FROM d.to_date - d.from_date) / 86400.0) * 30)::float
         END AS per_month
  FROM (
    SELECT (array_agg(sn.max_installs::float ORDER BY sn.captured_at ASC))[1] AS from_count,
           (array_agg(sn.max_installs::float ORDER BY sn.captured_at DESC))[1] AS to_count,
           min(sn.captured_at) AS from_date, max(sn.captured_at) AS to_date
    FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
    WHERE ap.company_id=${companyRef} AND ap.store='play' AND ap.verified_match AND sn.origin='live'
      AND sn.max_installs IS NOT NULL AND sn.captured_at > now() - interval '35 days'
  ) d WHERE d.from_count IS NOT NULL`;

export async function listCompanies(filter: { segments?: string[]; verdicts?: string[] } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.segments?.length) {
    params.push(filter.segments);
    where.push(`c.segment = ANY($${params.length})`);
  }
  if (filter.verdicts?.length) {
    params.push(filter.verdicts);
    where.push(`ql.verdict = ANY($${params.length})`);
  }
  const rows = await q(
    `SELECT c.id, c.name, c.segment, c.origin, c.website,
       ql.verdict, ql.reason, ql.confidence, ql.stickiness_dau_mau::float AS stickiness,
       be.value_numeric::float AS mau_value, be.value_band AS mau_band, be.metric AS mau_metric, be.proxy_type AS mau_proxy,
       be.source_url AS mau_source_url, be.as_of AS mau_as_of,
       pa.installs_band AS play_installs, pa.max_installs::float AS play_installs_exact, ia.ratings_count::float AS ios_ratings,
       dl.per_month AS downloads_per_month, dl.days AS downloads_days,
       (SELECT value_numeric::float FROM scale_estimates e WHERE e.company_id=c.id AND e.metric='review_velocity' ORDER BY e.id DESC LIMIT 1) AS review_per_day,
       rk.rank AS best_rank, rk.chart AS best_rank_chart,
       (SELECT count(*)::int FROM articles a WHERE a.company_id=c.id) AS articles_count,
       ts.top_signal, ct.contact,
       (SELECT count(*)::int FROM contacts x WHERE x.company_id=c.id) AS contacts_count,
       ri.low_star_share::float AS low_star_share, ri.avg_stars::float AS avg_stars,
       (SELECT json_build_object('theme', t->>'theme', 'label', t->>'label', 'share', (t->>'share')::float, 'count', (t->>'count')::int)
          FROM jsonb_array_elements(ri.themes) t
          WHERE t->>'theme' = ANY(${REVRAG_THEMES_SQL}) AND (t->>'count')::int > 0
          ORDER BY (t->>'count')::int DESC LIMIT 1) AS top_pain,
       s.total::float AS score_total, s.breakdown->'parts' AS score_breakdown,
       d.status AS draft_status, d.subject AS draft_subject, d.body AS draft_body,
       p.stage
     FROM companies c
     LEFT JOIN qualifications ql ON ql.company_id=c.id
     LEFT JOIN scale_estimates be ON be.id=ql.best_estimate_id
     LEFT JOIN LATERAL (${DOWNLOADS_SQL("c.id")}) dl ON true
     LEFT JOIN LATERAL (SELECT sn.installs_band, sn.max_installs FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
        WHERE ap.company_id=c.id AND ap.store='play' AND sn.origin='live' ORDER BY sn.captured_at DESC LIMIT 1) pa ON true
     LEFT JOIN LATERAL (SELECT sn.ratings_count FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
        WHERE ap.company_id=c.id AND ap.store='ios' AND sn.origin='live' ORDER BY sn.captured_at DESC LIMIT 1) ia ON true
     LEFT JOIN LATERAL (SELECT sn.chart_rank AS rank, sn.chart_name AS chart FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
        WHERE ap.company_id=c.id AND sn.chart_rank IS NOT NULL AND sn.captured_at > now() - interval '2 days'
        ORDER BY sn.chart_rank ASC LIMIT 1) rk ON true
     LEFT JOIN LATERAL (SELECT json_build_object('type', type, 'summary', summary, 'url', url) AS top_signal FROM signals
        WHERE company_id=c.id ORDER BY COALESCE(event_date, detected_at::date::text) DESC LIMIT 1) ts ON true
     LEFT JOIN LATERAL (SELECT json_build_object('full_name', full_name, 'title', title, 'source_url', source_url) AS contact FROM contacts
        WHERE company_id=c.id ORDER BY array_position(ARRAY['digital','cx','product','marketing','collections','cxo'], persona), id LIMIT 1) ct ON true
     LEFT JOIN scores s ON s.company_id=c.id
     LEFT JOIN review_insights ri ON ri.company_id=c.id
     LEFT JOIN LATERAL (SELECT status, subject, body FROM drafts WHERE company_id=c.id ORDER BY updated_at DESC LIMIT 1) d ON true
     LEFT JOIN pipeline p ON p.company_id=c.id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY s.total DESC NULLS LAST, c.name`,
    params,
  );
  const ids = rows.map((r) => r.id);
  const pts = ids.length
    ? await q(`SELECT company_id, year, metric, value_numeric, is_projection FROM growth_points WHERE company_id = ANY($1)`, [ids])
    : [];
  return rows.map((r) => ({
    ...r,
    cagr: cagrFromPoints(pts.filter((p) => p.company_id === r.id)).cagr,
  }));
}

export async function companyDetail(id: number) {
  const company = await one(`SELECT id, name, segment, aliases, website, description, origin FROM companies WHERE id=$1`, [id]);
  if (!company) return null;
  const [apps, estimates, qualification, growth, articles, signals, contacts, score, drafts, pipeline, jobs, downloads, feedback] = await Promise.all([
    q(
      `SELECT a.id, a.store, a.store_id, a.title, a.developer, a.url, a.verified_match, a.match_note,
         (SELECT row_to_json(x) FROM (SELECT installs_band, min_installs::float, max_installs::float, ratings_count::float, score::float, chart_rank, chart_name, captured_at, source_url
            FROM app_snapshots WHERE app_id=a.id AND origin='live' ORDER BY captured_at DESC LIMIT 1) x) AS snapshot
       FROM apps a WHERE a.company_id=$1 ORDER BY a.store`,
      [id],
    ),
    q(
      `SELECT id, metric, value_numeric::float, value_band, as_of, proxy_type, source_url, source_title, confidence, method_note
       FROM scale_estimates WHERE company_id=$1
       ORDER BY CASE proxy_type WHEN 'company_reported' THEN 0 WHEN 'press_reported' THEN 1 WHEN 'analytics_estimate' THEN 2 ELSE 3 END, id`,
      [id],
    ),
    one(`SELECT verdict, reason, confidence, stickiness_dau_mau::float, mau_bar::float FROM qualifications WHERE company_id=$1`, [id]),
    q(`SELECT year, metric, value_numeric::float, value_band, source_url, confidence, is_projection, method_note FROM growth_points WHERE company_id=$1 ORDER BY metric, year`, [id]),
    q(`SELECT id, title, url, publisher, published_at, topic, origin FROM articles WHERE company_id=$1 ORDER BY published_at DESC NULLS LAST`, [id]),
    q(`SELECT id, type, summary, url, event_date, detected_at, origin FROM signals WHERE company_id=$1 ORDER BY COALESCE(event_date, detected_at::date::text) DESC`, [id]),
    q(`SELECT id, full_name, title, persona, source_url, source_date, linkedin_url, public_activity_note, confidence, source_type, evidence FROM contacts WHERE company_id=$1 ORDER BY id`, [id]),
    one(`SELECT total::float, breakdown FROM scores WHERE company_id=$1`, [id]),
    q(`SELECT id, contact_id, subject, body, insights_used, status, updated_at FROM drafts WHERE company_id=$1 ORDER BY updated_at DESC`, [id]),
    one(`SELECT stage, owner, notes FROM pipeline WHERE company_id=$1`, [id]),
    q(`SELECT DISTINCT ON (step) step, status, error, updated_at FROM jobs WHERE company_id=$1 AND status <> 'cancelled' ORDER BY step, id DESC`, [id]),
    one(DOWNLOADS_SQL("$1"), [id]),
    one(
      `SELECT sample, avg_stars::float AS avg_stars, star_dist, low_star_share::float AS low_star_share, themes, source_url, captured_at
       FROM review_insights WHERE company_id=$1`,
      [id],
    ),
  ]);
  return {
    company, apps, estimates, qualification, growth, articles, signals, contacts, score, drafts, pipeline, jobs,
    downloads: downloads ?? null,
    feedback: feedback ?? null,
    cagr: cagrFromPoints(growth).cagr,
  };
}
