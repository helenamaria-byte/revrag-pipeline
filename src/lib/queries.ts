import { DOWNLOADS_SQL } from "./downloads";
import { q, one } from "./db";
import { cagrFromPoints, companyCagr } from "./growth";
import { getIcp, getSender } from "./settings";
import { explainContact, explainEstimate, explainGrowth, explainVerdict } from "./explain";
import { fmt } from "./qualify";
import { modeledScaleAll, modeledScaleFor } from "./proxy-data";
import { deriveReadiness, nextAction, MANUAL_STAGES, Readiness } from "./readiness";
import { activityFields, evidenceQuality, scoreDetail, supportingEvidence, type EstimateRow } from "./card-fields";
import { displayNextAction, needsVerification } from "./labels";

/** Columns the card/score helpers need from scale_estimates. */
const EST_COLS = `id, company_id, metric, value_numeric::float AS value_numeric, proxy_type, confidence, as_of, method_note, source_url, source_title`;

/** as_of of the latest live Play install count: the date the modeled figures were computed from. */
const modeledAsOf = (est: EstimateRow[]) =>
  est.filter((e) => e.metric === "installs").sort((a, b) => b.id - a.id)[0]?.as_of ?? null;

const WHY_NOW_SQL = (companyRef: string) => `
  SELECT json_build_object('type', type, 'summary', summary, 'url', url, 'event_date', event_date, 'relevance', relevance, 'workflow', workflow) AS why_now
  FROM signals WHERE company_id=${companyRef} AND relevance IN ('high','medium','low')
  ORDER BY CASE relevance WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, COALESCE(event_date, detected_at::date::text) DESC LIMIT 1`;

/** Parse "N English reviews in the last W days" from the review_velocity method note. */
export function parseReviewActivity(perDay: number | null, note: string | null) {
  if (perDay == null && !note) return null;
  const m = (note ?? "").match(/(\d[\d,]*)\s+English reviews in the last\s+(\d+(?:\.\d+)?)\s+days/i);
  return {
    per_day: perDay,
    window_days: m ? Number(m[2]) : null,
    sample: m ? Number(m[1].replace(/,/g, "")) : null,
  };
}

function readinessFor(
  r: { verdict: string | null; evidence_class: string | null; stage: string | null },
  contactName: string | null,
  draftStatus: string | null,
  sender: Awaited<ReturnType<typeof getSender>>,
) {
  const d = deriveReadiness(
    { verdict: r.verdict, evidence_class: r.evidence_class, contact_name: contactName, draft_status: draftStatus, current_stage: r.stage },
    sender,
  );
  const manual = r.stage != null && MANUAL_STAGES.includes(r.stage);
  const readiness: Readiness = { stage: manual ? r.stage! : d.stage, blockers: d.blockers };
  return { readiness, next_action: nextAction(readiness, contactName, readiness.stage) };
}

const REVRAG_THEMES_SQL = `ARRAY['onboarding_kyc','support_unresponsive','loan_status_followup','collections_calls']`;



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
       ql.verdict, ql.reason, ql.confidence, ql.stickiness_dau_mau::float AS stickiness, ql.mau_bar::float AS mau_bar,
       ql.evidence_class, ql.evidence_scope, ql.stickiness_pair,
       be.value_numeric::float AS mau_value, be.value_band AS mau_band, be.metric AS mau_metric, be.proxy_type AS mau_proxy,
       be.source_url AS mau_source_url, be.as_of AS mau_as_of,
       pa.installs_band AS play_installs, pa.max_installs::float AS play_installs_exact, ia.ratings_count::float AS ios_ratings,
       dl.per_month AS downloads_per_month, dl.days AS downloads_days,
       rv.value_numeric AS review_per_day, rv.method_note AS review_note, wn.why_now,
       rk.rank AS best_rank, rk.chart AS best_rank_chart,
       (SELECT count(*)::int FROM articles a WHERE a.company_id=c.id) AS articles_count,
       ts.top_signal, ct.contact,
       (SELECT count(*)::int FROM contacts x WHERE x.company_id=c.id) AS contacts_count,
       ri.low_star_share::float AS low_star_share, ri.avg_stars::float AS avg_stars,
       (SELECT json_build_object('theme', t->>'theme', 'label', t->>'label', 'share', (t->>'share')::float, 'count', (t->>'count')::int)
          FROM jsonb_array_elements(ri.themes) t
          WHERE t->>'theme' = ANY(${REVRAG_THEMES_SQL}) AND (t->>'count')::int > 0
          ORDER BY (t->>'count')::int DESC LIMIT 1) AS top_pain,
       (SELECT sum((t->>'count')::int)::int FROM jsonb_array_elements(ri.themes) t) AS pain_classified,
       s.total::float AS score_total, s.breakdown->'parts' AS score_breakdown, s.breakdown AS score_raw,
       d.status AS draft_status, d.subject AS draft_subject, d.body AS draft_body,
       d.id AS draft_id, d.revision AS draft_revision, d.reviewed_at AS draft_reviewed_at, d.use_case AS draft_use_case,
       p.stage
     FROM companies c
     LEFT JOIN qualifications ql ON ql.company_id=c.id
     LEFT JOIN scale_estimates be ON be.id=ql.best_estimate_id
     LEFT JOIN LATERAL (${DOWNLOADS_SQL("c.id")}) dl ON true
     LEFT JOIN LATERAL (SELECT value_numeric::float AS value_numeric, method_note FROM scale_estimates e
        WHERE e.company_id=c.id AND e.metric='review_velocity' ORDER BY e.id DESC LIMIT 1) rv ON true
     LEFT JOIN LATERAL (${WHY_NOW_SQL("c.id")}) wn ON true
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
     LEFT JOIN LATERAL (SELECT id, status, subject, body, revision, reviewed_at, use_case FROM drafts
        WHERE company_id=c.id AND status<>'discarded' ORDER BY updated_at DESC LIMIT 1) d ON true
     LEFT JOIN pipeline p ON p.company_id=c.id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY s.total DESC NULLS LAST, c.name`,
    params,
  );
  const ids = rows.map((r) => r.id);
  const pts = ids.length
    ? await q(`SELECT id, company_id, year, metric, value_numeric, is_projection, source_url FROM growth_points WHERE company_id = ANY($1)`, [ids])
    : [];
  // Ids the stored score breakdowns point at (signals, articles), resolved in two small queries.
  const evIds = (k: string) =>
    [...new Set(rows.flatMap((r) => ((r.score_raw?.evidence?.[k] ?? []) as unknown[]).map(Number).filter(Number.isFinite)))];
  const sigIds = evIds("why_now");
  const artIds = evIds("digital_intent");
  const [allEst, sigs, arts, sender, modeled, icp] = await Promise.all([
    ids.length ? q<EstimateRow>(`SELECT ${EST_COLS} FROM scale_estimates WHERE company_id = ANY($1)`, [ids]) : Promise.resolve([] as EstimateRow[]),
    sigIds.length
      ? q(`SELECT id, type, summary, url, event_date, detected_at, relevance, origin FROM signals WHERE id = ANY($1)`, [sigIds])
      : Promise.resolve([]),
    artIds.length ? q(`SELECT id, title, url, published_at FROM articles WHERE id = ANY($1)`, [artIds]) : Promise.resolve([]),
    getSender(),
    modeledScaleAll().catch(() => new Map()),
    getIcp().catch(() => null),
  ]);
  const estBy = new Map<number, EstimateRow[]>();
  for (const e of allEst) estBy.set(e.company_id!, [...(estBy.get(e.company_id!) ?? []), e]);
  return rows.map(({ review_note, score_raw, pain_classified, ...r }) => ({
    ...r,
    top_pain: r.top_pain ? { ...r.top_pain, total: pain_classified ?? null } : null,
    // Compact modeled figures for list views; null when the company reports the figure itself.
    ...(() => {
      const m = modeled.get(r.id);
      const est = estBy.get(r.id) ?? [];
      const bar = Number(r.mau_bar) || icp?.mau_bar || 1_000_000;
      const modeled_mau = m?.mau && !m.reported.mau ? m.mau : null;
      const fields = activityFields(est, m, modeledAsOf(est));
      const supporting = supportingEvidence(est, [fields.mau.estimate_id, fields.dau.estimate_id]);
      return {
        mau_bar: bar,
        modeled_mau,
        modeled_dau: m?.dau && !m.reported.dau ? m.dau : null,
        modeled_conf: m?.confidence ?? null,
        mau_field: fields.mau,
        dau_field: fields.dau,
        supporting,
        evidence_quality: evidenceQuality(fields.mau, fields.dau, r.evidence_class ?? null, supporting),
        needs_verification: needsVerification(r.verdict, modeled_mau?.value, m?.confidence, bar),
        score_detail: scoreDetail(r.score_total ?? null, score_raw ?? null, {
          signals: sigs.filter((x) => x.id != null),
          articles: arts,
          estimates: est,
          growth: pts.filter((p) => p.company_id === r.id),
        }),
      };
    })(),
    cagr: cagrFromPoints(pts.filter((p) => p.company_id === r.id)).cagr,
    review_activity: parseReviewActivity(r.review_per_day ?? null, review_note ?? null),
    draft: r.draft_id ? { id: r.draft_id, status: r.draft_status, revision: r.draft_revision } : null,
    why_now: r.why_now ?? null,
    ...(() => {
      const rd = readinessFor(r, r.contact?.full_name ?? null, r.draft_status ?? null, sender);
      const m = modeled.get(r.id);
      const nv = needsVerification(r.verdict, m?.mau && !m.reported.mau ? m.mau.value : null, m?.confidence, Number(r.mau_bar) || icp?.mau_bar || 1_000_000);
      return { ...rd, next_action: displayNextAction(r.verdict, nv, rd.next_action) };
    })(),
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
    one(
      `SELECT verdict, reason, confidence, stickiness_dau_mau::float, mau_bar::float, evidence_class, evidence_scope, stickiness_pair, icp_snapshot, run_id
       FROM qualifications WHERE company_id=$1`,
      [id],
    ),
    q(`SELECT id, year, metric, value_numeric::float, value_band, source_url, confidence, is_projection, method_note FROM growth_points WHERE company_id=$1 ORDER BY metric, year`, [id]),
    q(`SELECT id, title, url, publisher, published_at, topic, origin FROM articles WHERE company_id=$1 ORDER BY published_at DESC NULLS LAST`, [id]),
    q(`SELECT id, type, summary, url, event_date, detected_at, origin, relevance, workflow, event_key, supporting_urls FROM signals WHERE company_id=$1 ORDER BY COALESCE(event_date, detected_at::date::text) DESC`, [id]),
    q(`SELECT id, full_name, title, persona, source_url, source_date, linkedin_url, public_activity_note, confidence, source_type, evidence FROM contacts WHERE company_id=$1 ORDER BY id`, [id]),
    one(`SELECT total::float, breakdown FROM scores WHERE company_id=$1`, [id]),
    q(`SELECT id, contact_id, subject, body, insights_used, status, updated_at, revision, reviewed_by, reviewed_at, use_case FROM drafts WHERE company_id=$1 ORDER BY updated_at DESC`, [id]),
    one(`SELECT stage, owner, notes, blockers FROM pipeline WHERE company_id=$1`, [id]),
    q(`SELECT DISTINCT ON (step) step, status, error, updated_at FROM jobs WHERE company_id=$1 AND status <> 'cancelled' ORDER BY step, id DESC`, [id]),
    one(DOWNLOADS_SQL("$1"), [id]),
    one(
      `SELECT sample, avg_stars::float AS avg_stars, star_dist, low_star_share::float AS low_star_share, themes, source_url, captured_at
       FROM review_insights WHERE company_id=$1`,
      [id],
    ),
  ]);
  const [whyNow, sender] = await Promise.all([one(WHY_NOW_SQL("$1"), [id]), getSender()]);
  const firstContact =
    [...contacts].sort((a, b) => {
      const order = ["digital", "cx", "product", "marketing", "collections", "cxo"];
      const ia = order.indexOf(a.persona) < 0 ? 99 : order.indexOf(a.persona);
      const ib = order.indexOf(b.persona) < 0 ? 99 : order.indexOf(b.persona);
      return ia - ib || a.id - b.id;
    })[0] ?? null;
  const currentDraft = drafts.find((d) => d.status !== "discarded") ?? null;
  const rv = estimates.filter((e) => e.metric === "review_velocity").sort((a, b) => b.id - a.id)[0];
  const ready = readinessFor(
    { verdict: qualification?.verdict ?? null, evidence_class: qualification?.evidence_class ?? null, stage: pipeline?.stage ?? null },
    firstContact?.full_name ?? null,
    currentDraft?.status ?? null,
    sender,
  );
  // "Why" bullets for every confidence label, recomputed from the current evidence (pure functions).
  const icp = await getIcp().catch(() => null);
  const bar = Number(qualification?.mau_bar) || icp?.mau_bar || 1_000_000;
  const liveSnap = (store: string) => apps.find((a) => a.store === store && a.verified_match && a.snapshot)?.snapshot ?? null;
  const play = liveSnap("play");
  const ios = liveSnap("ios");
  const ranks = apps.map((a) => a.snapshot?.chart_rank).filter((r): r is number => r != null);
  const playCount = play?.max_installs != null ? Number(play.max_installs) : play?.min_installs != null ? Number(play.min_installs) : null;
  let verdictWhy: { confidence: string | null; why: string[] } | null = null;
  try {
    verdictWhy = qualification
      ? explainVerdict(
          bar,
          estimates.map((e) => ({ ...e, value_numeric: e.value_numeric == null ? null : Number(e.value_numeric) })),
          {
            play_min_installs: playCount,
            play_band: play?.max_installs != null ? `${fmt(Number(play.max_installs))} (page label ${play.installs_band})` : (play?.installs_band ?? null),
            ios_ratings: ios?.ratings_count != null ? Number(ios.ratings_count) : null,
            best_rank: ranks.length ? Math.min(...ranks) : null,
          },
          icp?.rank_boost_top_n ?? 100,
        )
      : null;
  } catch {
    verdictWhy = null;
  }
  const modeled = await modeledScaleFor(company.id, bar).catch(() => null);
  const estRows = estimates as EstimateRow[];
  const fields = activityFields(estRows, modeled, modeledAsOf(estRows));
  const supporting = supportingEvidence(estRows, [fields.mau.estimate_id, fields.dau.estimate_id]);
  const modeledMau = modeled?.mau && !modeled.reported.mau ? modeled.mau.value : null;
  return {
    ...ready,
    modeled,
    mau_field: fields.mau,
    dau_field: fields.dau,
    supporting,
    evidence_quality: evidenceQuality(fields.mau, fields.dau, qualification?.evidence_class ?? null, supporting),
    needs_verification: needsVerification(qualification?.verdict, modeledMau, modeled?.confidence, bar),
    next_action: displayNextAction(
      qualification?.verdict,
      needsVerification(qualification?.verdict, modeledMau, modeled?.confidence, bar),
      ready.next_action,
    ),
    mau_bar: bar,
    score_detail: score ? scoreDetail(Number(score.total), score.breakdown ?? null, { signals, articles, estimates: estRows, growth }) : null,
    // Only trust the recomputed bullets when they describe the stored decision.
    verdict_why: verdictWhy && verdictWhy.confidence === (qualification?.confidence ?? null) ? verdictWhy.why : null,
    why_now: whyNow?.why_now ?? null,
    review_activity: rv ? parseReviewActivity(rv.value_numeric, rv.method_note) : null,
    company, apps, qualification, articles, signals, score, drafts, pipeline, jobs,
    estimates: estimates.map((e) => ({ ...e, why: explainEstimate(e) })),
    contacts: contacts.map((c) => ({ ...c, why: explainContact(c) })),
    growth: growth.map((g) => ({ ...g, why: explainGrowth(g) })),
    downloads: downloads ?? null,
    feedback: feedback ?? null,
    // same inputs as the score: sourced growth points + reported estimates (e.g. this year's press MAU)
    cagr: companyCagr(growth, estimates).cagr,
  };
}
