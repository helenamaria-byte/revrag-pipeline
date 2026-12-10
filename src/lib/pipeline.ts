import { q, one } from "./db";
import { grounded, generate, verifySource, hasGemini, extractJson, type Source } from "./gemini";
import { findPlayApp, findIosApp, playDetails, iosDetails, getCharts, bestRank, CHARTS, chartUrl, playReviewVelocity, originOf } from "./stores";
import { recomputeReadiness } from "./readiness";
import { getSender } from "./settings";
import { decide, Confidence, fmt, yearOf } from "./qualify";
import { computeScore, WEIGHTS, classifySignal, eventKeys } from "./scoring";
import { cagrFromPoints, pointsFromEstimates, mergePoints } from "./growth";
import { waybackInstallHistory } from "./wayback";
import { DEFAULT_ICP, Icp, Step, segmentLabel } from "./constants";
import { REVRAG } from "@/config/revrag";
import { contactsFromArticles } from "./crawl";
import { computeFeedback, topRevragPain } from "./feedback";

type Company = { id: number; name: string; aliases: string[]; segment: string };
type Job = { id: number; run_id: number | null; company_id: number; step: Step; attempts: number };

const THIS_YEAR = new Date().getFullYear();
const TODAY = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- queue

export async function enqueueCompanies(runId: number, companyIds: number[]) {
  if (!companyIds.length) return 0;
  // cancel any pending work for these companies so a re-run starts clean
  await q(`UPDATE jobs SET status='cancelled', updated_at=now() WHERE status='pending' AND company_id = ANY($1)`, [companyIds]);
  await q(
    `INSERT INTO jobs(run_id, company_id, step) SELECT $1, unnest($2::int[]), 'apps'`,
    [runId, companyIds],
  );
  return companyIds.length;
}

async function runIcp(runId: number | null): Promise<Icp> {
  if (!runId) return DEFAULT_ICP;
  const r = await one<{ icp: Icp }>(`SELECT icp FROM runs WHERE id=$1`, [runId]);
  return { ...DEFAULT_ICP, ...(r?.icp ?? {}) };
}

/**
 * Step graph: apps → scale → qualify → (growth ‖ news ‖ contacts ‖ feedback) → score → draft.
 * The three research steps are independent, so they run in parallel on different workers;
 * score is enqueued once (unique index jobs_join_once) when the last of them finishes.
 */
const PARALLEL: Step[] = ["growth", "news", "contacts", "feedback"];

async function enqueueNext(job: Job, companyId: number) {
  const ins = (step: Step) =>
    q(`INSERT INTO jobs(run_id, company_id, step) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [job.run_id, companyId, step]);
  if (job.step === "apps") return ins("scale");
  if (job.step === "scale") return ins("qualify");
  if (job.step === "qualify") {
    for (const s of PARALLEL) await ins(s);
    return;
  }
  if (PARALLEL.includes(job.step)) {
    await q(
      `INSERT INTO jobs(run_id, company_id, step)
       SELECT $1, $2, 'score'
       WHERE NOT EXISTS (
         SELECT 1 FROM jobs WHERE company_id=$2 AND run_id IS NOT DISTINCT FROM $1
           AND step = ANY($3) AND status IN ('pending','running'))
       ON CONFLICT DO NOTHING`,
      [job.run_id, companyId, PARALLEL],
    );
    return;
  }
  if (job.step === "score") return ins("draft");
}

export async function tick() {
  const job = await one<Job>(
    `UPDATE jobs SET status='running', attempts=attempts+1, updated_at=now()
     WHERE id = (
       SELECT id FROM jobs
       WHERE status='pending' OR (status='running' AND updated_at < now() - interval '3 minutes')
       ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, run_id, company_id, step, attempts`,
  );
  if (!job) return { processed: null, remaining: 0 };
  const company = await one<Company>(`SELECT id, name, aliases, segment FROM companies WHERE id=$1`, [job.company_id]);
  let status = "done";
  let error: string | undefined;
  let stop = false;
  try {
    if (!company) throw new Error("company not found");
    const icp = await runIcp(job.run_id);
    const res = await STEP_FNS[job.step](company, icp);
    stop = res === "stop";
    await q(`UPDATE jobs SET status='done', error=NULL, updated_at=now() WHERE id=$1`, [job.id]);
  } catch (e) {
    error = String((e as Error)?.message ?? e).slice(0, 500);
    const retry = job.attempts < 2 && !/not configured/i.test(error);
    status = retry ? "pending" : "error";
    await q(`UPDATE jobs SET status=$2, error=$3, updated_at=now() WHERE id=$1`, [job.id, status, error]);
    if (retry) {
      const remaining = await countRemaining();
      return { processed: { job_id: job.id, company: company?.name ?? "?", step: job.step, status: "retrying", error }, remaining };
    }
  }
  // move on to the next step even if this one failed for good: later steps degrade gracefully
  if (company && !stop) await enqueueNext(job, company.id);
  if (job.run_id) {
    await q(
      `UPDATE runs SET finished_at=now() WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM jobs WHERE run_id=$1 AND status IN ('pending','running'))`,
      [job.run_id],
    );
  }
  return { processed: { job_id: job.id, company: company?.name ?? "?", step: job.step, status, error }, remaining: await countRemaining() };
}

async function countRemaining() {
  const r = await one<{ n: number }>(`SELECT count(*)::int AS n FROM jobs WHERE status IN ('pending','running')`);
  return r?.n ?? 0;
}

// ---------------------------------------------------------------- steps

function needGemini() {
  if (!hasGemini()) throw new Error("Gemini not configured (GEMINI_API_KEY)");
}

function names(c: Company) {
  return Array.from(new Set([c.name, ...(c.aliases ?? [])]));
}

/** Step 1: find the company's verified apps on both stores and snapshot live store data + chart rank. */
async function stepApps(c: Company) {
  const n = names(c);
  const charts = await getCharts();
  const found: { store: "play" | "ios"; app: { id: string; title: string; developer: string; url: string; note: string } | null; err?: string }[] = [];
  for (const store of ["play", "ios"] as const) {
    try {
      found.push({ store, app: store === "play" ? await findPlayApp(n) : await findIosApp(n) });
    } catch (e) {
      found.push({ store, app: null, err: String((e as Error).message) });
    }
  }
  await q(`DELETE FROM scale_estimates WHERE company_id=$1 AND proxy_type IN ('install_band','ratings_volume','chart_rank','review_velocity')`, [c.id]);
  for (const f of found) {
    if (!f.app) continue;
    // only one verified app per store per company: un-verify a previously matched, different app
    await q(`UPDATE apps SET verified_match=false WHERE company_id=$1 AND store=$2 AND store_id<>$3`, [c.id, f.store, f.app.id]);
    const appRow = await one<{ id: number }>(
      `INSERT INTO apps(company_id, store, store_id, title, developer, url, verified_match, match_note)
       VALUES ($1,$2,$3,$4,$5,$6,true,$7)
       ON CONFLICT (company_id, store, store_id) DO UPDATE SET title=EXCLUDED.title, developer=EXCLUDED.developer, url=EXCLUDED.url,
         verified_match=true, match_note=EXCLUDED.match_note
       RETURNING id`,
      [c.id, f.store, f.app.id, f.app.title, f.app.developer, f.app.url, f.app.note],
    );
    const d = f.store === "play" ? await playDetails(f.app.id) : await iosDetails(f.app.id);
    const rk = bestRank(charts, f.store, f.app.id);
    await q(
      `INSERT INTO app_snapshots(app_id, installs_band, min_installs, max_installs, ratings_count, reviews_count, score, chart_rank, chart_name, source_url, origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'live')`,
      [appRow!.id, d.installs_band, d.min_installs, d.max_installs, d.ratings_count, d.reviews_count, d.score, rk?.rank ?? null, rk?.chart ?? null, d.url],
    );
    if (f.store === "play") {
      const origin = originOf((d as { developer_website?: string | null }).developer_website);
      if (origin) await q(`UPDATE companies SET website=$2 WHERE id=$1 AND (website IS NULL OR website='')`, [c.id, origin]);
    }
    const precise = (d as { max_installs: number | null }).max_installs;
    if (f.store === "play" && d.min_installs != null) {
      await q(
        `INSERT INTO scale_estimates(company_id, metric, value_numeric, value_band, as_of, proxy_type, source_url, source_title, confidence, method_note)
         VALUES ($1,'installs',$2,$3,$4,'install_band',$5,$6,'high',$7)`,
        [c.id, precise ?? d.min_installs, d.installs_band, TODAY(), d.url, `Google Play India: ${f.app.title}`,
         precise
           ? `Precise cumulative Play installs: ${Number(precise).toLocaleString("en-IN")} (page label ${d.installs_band}). Total downloads, not monthly actives; used as a scale proxy.`
           : "Cumulative downloads band shown on Google Play. Not monthly actives; used as a scale proxy."],
      );
    }
    if (f.store === "play") {
      try {
        const v = await playReviewVelocity(f.app.id);
        await q(
          `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
           VALUES ($1,'review_velocity',$2,$3,'review_velocity',$4,$5,'high',$6)`,
          [c.id, v.per_day, TODAY(), d.url, `Google Play India reviews: ${f.app.title}`,
           `Engagement / DAU proxy: ${v.sample} English reviews in the last ${v.window_days} days = ${v.per_day} per day. Shows relative daily use; not a user count.`],
        );
      } catch {
        // review fetch failed: no engagement signal for this run, never a made-up one
      }
    }
    if (f.store === "ios" && d.ratings_count != null) {
      await q(
        `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
         VALUES ($1,'ratings',$2,$3,'ratings_volume',$4,$5,'high',$6)`,
        [c.id, d.ratings_count, TODAY(), d.url, `App Store India: ${f.app.title}`,
         "Number of App Store ratings: a signal of an engaged iOS user base, not a user count."],
      );
    }
    if (rk) {
      const chart = CHARTS.find((x) => x.label === rk.chart)!;
      await q(
        `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
         VALUES ($1,'rank',$2,$3,'chart_rank',$4,$5,'high',$6)`,
        [c.id, rk.rank, TODAY(), chartUrl(chart.store, chart.chart), rk.chart,
         "Chart rank is complementary evidence: it raises confidence but never qualifies a company by itself."],
      );
    }
  }
  const errs = found.filter((f) => f.err).map((f) => `${f.store}: ${f.err}`);
  if (!found.some((f) => f.app) && errs.length === 2) throw new Error(`store lookups failed: ${errs.join("; ")}`);
}

type Figure = { metric: string; value: number; as_of?: string; scope?: string; product?: string; source_type?: string; source_url?: string; source_title?: string; quote?: string };

function ageConfidence(base: Confidence, asOf?: string): Confidence {
  const y = Number((asOf ?? "").match(/(20\d\d)/)?.[1]);
  if (y && y <= THIS_YEAR - 2 && base !== "low") return "low";
  return base;
}

const SCALE_METRICS = ["MAU", "DAU", "MTU", "users", "customers"];
const MAX_FIGURES_PER_PASS = 10;

/** Indian fiscal year label for a date: FY27 = Apr 2026 – Mar 2027. */
export function fyOf(d: Date): number {
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
}
const fyLabel = (fy: number) => `FY${String(fy).slice(2)}`;

/** Keep only well-formed figures for the metrics we store. */
export function cleanFigures(raw: Figure[] | null | undefined): Figure[] {
  return (raw ?? []).filter((f) => f && SCALE_METRICS.includes(f.metric) && Number(f.value) > 0);
}

/** Stored metric name: a sub-product figure becomes product_<metric> so the verdict never treats it as company-wide. */
export function storedMetric(f: Pick<Figure, "metric" | "scope">): string {
  return f.scope === "sub_product" ? `product_${f.metric}` : f.metric;
}

/**
 * Which company-wide activity metrics still need a targeted search after the first pass:
 * MAU / DAU that are missing, or whose newest figure is older than last year (yearOf(as_of) < year − 1;
 * undated counts as missing). Same freshness rule as qualify's isFresh. Product-scope figures never count.
 */
export function needsRefresh(figs: Pick<Figure, "metric" | "scope" | "as_of">[], year = THIS_YEAR): ("MAU" | "DAU")[] {
  const out: ("MAU" | "DAU")[] = [];
  for (const m of ["MAU", "DAU"] as const) {
    const newest = Math.max(0, ...figs.filter((f) => storedMetric(f) === m).map((f) => yearOf(f.as_of)));
    if (newest < year - 1) out.push(m);
  }
  return out;
}

const normAsOf = (s?: string | null) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Dedupe key: stored metric + absolute value + normalised as_of label. */
export const figureKey = (f: Pick<Figure, "metric" | "scope" | "value" | "as_of">) => `${storedMetric(f)}|${Number(f.value)}|${normAsOf(f.as_of)}`;

/** Merge follow-up figures into the first pass; the first occurrence of a metric+value+as_of wins. */
export function mergeFigures<T extends Pick<Figure, "metric" | "scope" | "value" | "as_of">>(first: T[], extra: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const f of [...first, ...extra]) {
    const k = figureKey(f);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

const FIGURE_RULES = `Scope matters: say whether each figure covers the whole company / its main consumer app ("company_wide") or only one product, channel or sub-brand (e.g. a WhatsApp bot, a wallet, a microsite) ("sub_product", and name the product).
Extract EVERY metric stated in a quote as its own figure: if one sentence gives several numbers (e.g. "8 million monthly active users and almost 1 million daily active users"), return one figure per metric, each with the same quote and source.
Convert Indian units exactly: 1 lakh = 100,000; 1 crore = 10,000,000. "value" must be the absolute number.
Rules: only report numbers explicitly stated in a source. Never estimate, compute or round up. Each figure needs the exact source URL.
Return ONLY JSON, newest first:
{"figures":[{"metric":"MAU|DAU|MTU|users|customers","value":<absolute number, e.g. 12000000>,"as_of":"YYYY-MM or FY label","scope":"company_wide|sub_product","product":"name if sub_product","source_type":"company_reported|press_reported|analytics_estimate","source_url":"https://...","source_title":"...","quote":"short exact phrase from the source containing the number"}]}
If nothing is found, return {"figures":[]}.`;

const aka = (n: string[]) => (n.length > 1 ? ` (also known as ${n.slice(1).map((x) => `"${x}"`).join(", ")})` : "");

export function scalePrompt(n: string[], segment: string, today: string): string {
  const now = new Date(`${today}T00:00:00Z`);
  const fy = fyOf(now);
  const y = now.getUTCFullYear();
  return `You are a careful financial research analyst. Find publicly reported user-scale figures for "${n[0]}"${aka(n)} (${segmentLabel(segment)}, India), for its consumer app or digital platform.
Look for: monthly active users (MAU), daily active users (DAU), monthly transacting users (MTU), total registered users, total customers. Keep these metrics apart: never report registered users or customers as MAU.
App engagement metrics matter most: MAU, DAU, monthly transacting users, "active users on app", "app MAU", "monthly active users on the app / platform". Listed companies usually publish them in the quarterly investor presentation, the earnings call transcript and the annual report: check the latest of each.
For DAU and MAU, give the exact period (month or quarter) each figure refers to.
Prefer the company's own investor presentations, annual reports, earnings calls and press releases; then credible news outlets. If the app is run by a listed group entity (parent or subsidiary), that entity's disclosures count; name it in source_title.
Prefer the MOST RECENT figures: today is ${today}. Search for the latest quarter of ${fyLabel(fy)} (calendar ${y}) and the ${fyLabel(fy - 1)} annual report first; only fall back to older figures if nothing newer exists.
${FIGURE_RULES}`;
}

/** Follow-up prompt for MAU / DAU the first pass did not find (or found only in old reports). */
export function scaleRefreshPrompt(n: string[], segment: string, metrics: ("MAU" | "DAU")[], today: string): string {
  const now = new Date(`${today}T00:00:00Z`);
  const fy = fyLabel(fyOf(now));
  const prev = fyLabel(fyOf(now) - 1);
  const want = metrics.map((m) => (m === "MAU" ? "monthly active users (MAU, app MAU, monthly transacting users)" : "daily active users (DAU)")).join(" and ");
  const queries = metrics
    .flatMap((m) => [`"${n[0]} ${m} latest quarter ${fy} investor presentation"`, `"${n[0]} ${m} ${fy} earnings call"`, `"${n[0]} app ${m} ${prev} annual report"`])
    .join(", ");
  return `You are a careful financial research analyst. Find the LATEST company-wide ${want} of "${n[0]}"${aka(n)} (${segmentLabel(segment)}, India) for its consumer app or digital platform.
Today is ${today}. Search the most recent quarterly investor presentation, earnings call transcript and annual report (and the press coverage of them), for example: ${queries}.
Only figures from ${THIS_YEAR - 1} or ${THIS_YEAR} (${prev} or ${fy}) are useful; skip anything older. If the app is run by a listed group entity (parent or subsidiary), that entity's disclosures count; name it in source_title.
${FIGURE_RULES}`;
}

type VerifiedFigure = Figure & { url: string };

/** Keep only figures whose cited URL passes verifySource against THIS call's grounding sources. */
async function verifyFigures(figs: Figure[], sources: Source[]): Promise<VerifiedFigure[]> {
  const out: VerifiedFigure[] = [];
  for (const f of figs.slice(0, MAX_FIGURES_PER_PASS)) {
    const url = await verifySource(f.source_url, sources);
    if (url) out.push({ ...f, url }); // no grounding citation → discard
  }
  return out;
}

/**
 * Step 2: grounded search for reported MAU / DAU / users. Only explicitly stated, cited numbers are kept.
 * At most two grounded calls: the broad pass, plus one targeted pass when the newest company-wide MAU or DAU
 * is missing or older than last year (needsRefresh). Each pass is verified against its own sources.
 */
async function stepScale(c: Company) {
  needGemini();
  const n = names(c);
  const first = await grounded<{ figures: Figure[] }>(scalePrompt(n, c.segment, TODAY()));
  let figs = await verifyFigures(cleanFigures(first.data?.figures), first.sources);
  const missing = needsRefresh(figs);
  if (missing.length) {
    try {
      const extra = await grounded<{ figures: Figure[] }>(scaleRefreshPrompt(n, c.segment, missing, TODAY()));
      // the follow-up only adds MAU / DAU / MTU; users / customers come from the broad pass
      const more = cleanFigures(extra.data?.figures).filter((f) => ["MAU", "DAU", "MTU"].includes(f.metric));
      figs = mergeFigures(figs, await verifyFigures(more, extra.sources));
    } catch {
      // the follow-up is best effort: keep the first pass rather than failing the step
    }
  }
  await q(`DELETE FROM scale_estimates WHERE company_id=$1 AND proxy_type IN ('company_reported','press_reported','analytics_estimate')`, [c.id]);
  for (const f of figs) {
    const type = ["company_reported", "press_reported", "analytics_estimate"].includes(f.source_type ?? "") ? f.source_type! : "press_reported";
    const base: Confidence = type === "company_reported" ? "high" : type === "press_reported" ? "medium" : "low";
    // A figure for one product/channel (e.g. a WhatsApp bot) is evidence, but must never stand in for the company:
    // store it as product_* so the verdict ignores it.
    const sub = f.scope === "sub_product";
    const metric = storedMetric(f);
    const note = [sub ? `Covers only: ${f.product || "one product/channel"}.` : null, f.quote ? `Source says: "${String(f.quote).slice(0, 240)}"` : null]
      .filter(Boolean).join(" ") || null;
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [c.id, metric, Number(f.value), f.as_of ?? null, type, f.url, f.source_title ?? null, ageConfidence(base, f.as_of), note],
    );
  }
}

/** Step 3: pass/fail against the bar. Failing companies stop here and land on the rejected list. */
async function stepQualify(c: Company, icp: Icp) {
  const est = await q(`SELECT id, metric, value_numeric, proxy_type, confidence, as_of, method_note, source_url FROM scale_estimates WHERE company_id=$1`, [c.id]);
  const snaps = await q<{ store: string; installs_band: string | null; min_installs: string | null; max_installs: string | null; ratings_count: string | null; chart_rank: number | null }>(
    `SELECT DISTINCT ON (a.store) a.store, s.installs_band, s.min_installs, s.max_installs, s.ratings_count, s.chart_rank
     FROM apps a JOIN app_snapshots s ON s.app_id=a.id
     WHERE a.company_id=$1 AND a.verified_match AND s.origin='live'
     ORDER BY a.store, s.captured_at DESC`,
    [c.id],
  );
  const play = snaps.find((s) => s.store === "play");
  const ios = snaps.find((s) => s.store === "ios");
  const ranks = snaps.map((s) => s.chart_rank).filter((r): r is number => r != null);

  // Corroboration: a recent press-reported MAU/DAU (last ~18 months) backed by live store data
  // (Play installs >= the figure, and a top-50 chart rank or >= 20 Play reviews/day) is upgraded to high,
  // with the reason appended to the method note.
  {
    const playCount = play?.max_installs != null ? Number(play.max_installs) : play?.min_installs != null ? Number(play.min_installs) : null;
    const bestRank = ranks.length ? Math.min(...ranks) : null;
    const rpdRow = est.find((e) => e.metric === "review_velocity");
    const rpd = rpdRow ? Number(rpdRow.value_numeric) : 0;
    for (const e of est) {
      const v = e.value_numeric == null ? null : Number(e.value_numeric);
      if (!["MAU", "DAU"].includes(e.metric) || e.proxy_type !== "press_reported" || e.confidence === "high" || v == null) continue;
      if (yearOf(e.as_of) < THIS_YEAR - 1 || playCount == null || playCount < v) continue;
      if (!((bestRank != null && bestRank <= 50) || rpd >= 20)) continue;
      const why = `Upgraded to high: recent and corroborated by live store data (${fmt(playCount)} Play installs${bestRank != null && bestRank <= 50 ? `, #${bestRank} in an India Finance chart` : ""}${rpd >= 20 ? `, ${rpd} Play reviews/day` : ""}).`;
      await q(`UPDATE scale_estimates SET confidence='high', method_note = COALESCE(method_note,'') || ' ' || $2 WHERE id=$1`, [e.id, why]);
      e.confidence = "high";
    }
  }
  const d = decide(
    icp.mau_bar,
    est.map((e) => ({ ...e, value_numeric: e.value_numeric == null ? null : Number(e.value_numeric) })),
    {
      // use Play's precise install count when available, else the page label's floor
      play_min_installs: play?.max_installs != null ? Number(play.max_installs) : play?.min_installs != null ? Number(play.min_installs) : null,
      play_band: play?.max_installs != null ? `${fmt(Number(play.max_installs))} (page label ${play.installs_band})` : play?.installs_band ?? null,
      ios_ratings: ios?.ratings_count != null ? Number(ios.ratings_count) : null,
      best_rank: ranks.length ? Math.min(...ranks) : null,
    },
    icp.rank_boost_top_n,
  );
  await q(
    `INSERT INTO qualifications(company_id, verdict, reason, confidence, best_estimate_id, stickiness_dau_mau, mau_bar,
       evidence_class, evidence_scope, stickiness_pair, icp_snapshot, decided_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
     ON CONFLICT (company_id) DO UPDATE SET verdict=EXCLUDED.verdict, reason=EXCLUDED.reason, confidence=EXCLUDED.confidence,
       best_estimate_id=EXCLUDED.best_estimate_id, stickiness_dau_mau=EXCLUDED.stickiness_dau_mau, mau_bar=EXCLUDED.mau_bar,
       evidence_class=EXCLUDED.evidence_class, evidence_scope=EXCLUDED.evidence_scope, stickiness_pair=EXCLUDED.stickiness_pair,
       icp_snapshot=EXCLUDED.icp_snapshot, decided_at=now()`,
    [c.id, d.verdict, d.reason, d.confidence, d.best_estimate_id, d.stickiness, icp.mau_bar,
     d.evidence_class, d.evidence_scope, d.stickiness_pair ? JSON.stringify(d.stickiness_pair) : null, JSON.stringify(icp)],
  );
  const passed = d.verdict === "pass" || d.verdict === "needs_review";
  await q(
    `INSERT INTO pipeline(company_id, stage) VALUES ($1,$2)
     ON CONFLICT (company_id) DO UPDATE SET stage = CASE
       WHEN pipeline.stage IN ('new','qualified','researching','disqualified') THEN EXCLUDED.stage ELSE pipeline.stage END, updated_at=now()`,
    [c.id, passed ? "researching" : "disqualified"],
  );
  if (!passed) {
    await q(`DELETE FROM scores WHERE company_id=$1`, [c.id]);
    return "stop" as const;
  }
}

/** Step 4: 3-year growth from sourced figures + archived Play Store pages, then a labelled CAGR projection. */
async function stepGrowth(c: Company) {
  const play = await one<{ store_id: string }>(`SELECT store_id FROM apps WHERE company_id=$1 AND store='play' AND verified_match LIMIT 1`, [c.id]);
  const years = [THIS_YEAR - 3, THIS_YEAR - 2, THIS_YEAR - 1];

  const groundedPart = hasGemini()
    ? grounded<{ points: { year: number; metric: string; value: number; scope?: string; source_url?: string; quote?: string }[] }>(
        `Find the yearly user-scale history of "${c.name}" (${segmentLabel(c.segment)}, India) for ${years[0]}–${THIS_YEAR}.
Metrics, kept strictly apart: monthly active users ("MAU"), registered users ("users"), or customers ("customers"). Never label registered users or customers as MAU. Use the company's annual reports, investor presentations and credible press.
Include the latest available figure, including ${THIS_YEAR} if one has been reported.
Scope: "company_wide" for the whole company / main app, "sub_product" for one product or channel only.
Rules: one data point per year per metric, only numbers explicitly stated in a source, each with its exact source URL. Never estimate.
Return ONLY JSON: {"points":[{"year":2023,"metric":"MAU|users|customers","value":<absolute number>,"scope":"company_wide|sub_product","source_url":"https://...","quote":"short phrase from source"}]}
If nothing is found return {"points":[]}.`,
      ).catch(() => null)
    : Promise.resolve(null);

  const waybackPart = play
    ? Promise.race([
        waybackInstallHistory(play.store_id, years),
        new Promise<[]>((r) => setTimeout(() => r([]), 35000)),
      ])
    : Promise.resolve([]);

  const [g, wb] = await Promise.all([groundedPart, waybackPart]);
  await q(`DELETE FROM growth_points WHERE company_id=$1`, [c.id]);

  if (g?.data?.points) {
    for (const p of g.data.points.slice(0, 12)) {
      if (!["MAU", "users", "customers"].includes(p.metric) || !(Number(p.value) > 0) || !(p.year >= 2015 && p.year <= THIS_YEAR)) continue;
      if (p.scope === "sub_product") continue; // a product's series must never be mixed with the company's
      const url = await verifySource(p.source_url, g.sources);
      if (!url) continue;
      await q(
        `INSERT INTO growth_points(company_id, year, metric, value_numeric, source_url, confidence, is_projection, method_note)
         VALUES ($1,$2,$3,$4,$5,'medium',false,$6)`,
        [c.id, p.year, p.metric, Number(p.value), url, p.quote ? `Source says: "${String(p.quote).slice(0, 200)}"` : null],
      );
    }
  }
  for (const w of wb) {
    await q(
      `INSERT INTO growth_points(company_id, year, metric, value_numeric, value_band, source_url, confidence, is_projection, method_note)
       VALUES ($1,$2,'installs_band',$3,$4,$5,'low',false,'Install band on an archived Google Play page (Wayback Machine). Bands are coarse steps.')`,
      [c.id, w.year, w.min_installs, w.installs_band, w.source_url],
    );
  }
  // current install band from today's live snapshot
  const live = await one<{ min_installs: string; installs_band: string; source_url: string }>(
    `SELECT s.min_installs, s.installs_band, s.source_url FROM apps a JOIN app_snapshots s ON s.app_id=a.id
     WHERE a.company_id=$1 AND a.store='play' AND s.origin='live' AND s.min_installs IS NOT NULL ORDER BY s.captured_at DESC LIMIT 1`,
    [c.id],
  );
  if (live && wb.length) {
    await q(
      `INSERT INTO growth_points(company_id, year, metric, value_numeric, value_band, source_url, confidence, is_projection, method_note)
       VALUES ($1,$2,'installs_band',$3,$4,$5,'medium',false,'Install band on the live Google Play page today.')`,
      [c.id, THIS_YEAR, Number(live.min_installs), live.installs_band, live.source_url],
    );
  }

  // CAGR from two sourced points of the same metric and scope (incl. a current-year reported figure); projections are secondary.
  const g2 = await growthCagr(c.id);
  if (g2.cagr != null && g2.last && g2.scope === "company") {
    for (const y of [THIS_YEAR + 1, THIS_YEAR + 2]) {
      const n = y - g2.last.year;
      if (n <= 0) continue;
      const v = Number(g2.last.value_numeric) * Math.pow(1 + g2.cagr, n);
      await q(
        `INSERT INTO growth_points(company_id, year, metric, value_numeric, source_url, confidence, is_projection, method_note)
         VALUES ($1,$2,$3,$4,NULL,'low',true,$5)`,
        [c.id, y, g2.metric, Math.round(v),
         `Projection (CAGR model, secondary): ${g2.metric} CAGR ${g2.from_year}→${g2.to_year} of ${(g2.cagr * 100).toFixed(1)}%/yr applied to the ${g2.last.year} sourced value, ^${n}. Not a sourced figure.`],
      );
    }
  }
}

type NewsItem = { title: string; url: string; publisher?: string; published_at?: string; topic?: string; signal_type?: string; signal_summary?: string };

/** Step 5: digital-intent articles and buying signals from the last 12 months. */
async function stepNews(c: Company) {
  needGemini();
  const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const { data, sources } = await grounded<{ articles: NewsItem[] }>(
    `Find up to 10 news articles published since ${since} about "${c.name}" (${segmentLabel(c.segment)}, India).
Focus on: digital initiatives (app launches, new digital features, AI, digital onboarding, customer experience, tech partnerships), funding, leadership hires in digital/CX/marketing/product, hiring drives, regulatory actions, expansion, app-rating or complaint issues.
Rules: only real articles you found, each with its exact URL and publish date.
Return ONLY JSON: {"articles":[{"title":"...","url":"https://...","publisher":"...","published_at":"YYYY-MM-DD","topic":"digital|product|funding|leadership|regulatory|other","signal_type":"funding|app_launch|leadership_hire|cx_hiring|regulatory|rating_drop|partnership|expansion|other|none","signal_summary":"one factual sentence"}]}`,
  );
  await q(`DELETE FROM articles WHERE company_id=$1 AND origin='grounded_search'`, [c.id]);
  await q(`DELETE FROM signals WHERE company_id=$1 AND origin='grounded_search'`, [c.id]);
  const topics = ["digital", "product", "funding", "leadership", "regulatory", "other"];
  const sigTypes = ["funding", "app_launch", "leadership_hire", "cx_hiring", "regulatory", "rating_drop", "partnership", "expansion", "other"];
  const items = (data?.articles ?? []).filter((a) => a?.title && a?.url).slice(0, 10);
  const checked = await Promise.all(items.map(async (a) => ({ a, url: await verifySource(a.url, sources) })));
  for (const { a, url } of checked) {
    if (!url) continue;
    const topic = topics.includes(a.topic ?? "") ? a.topic : "other";
    await q(
      `INSERT INTO articles(company_id, title, url, publisher, published_at, topic, origin) VALUES ($1,$2,$3,$4,$5,$6,'grounded_search')
       ON CONFLICT (company_id, url) DO NOTHING`,
      [c.id, a.title.slice(0, 300), url, a.publisher ?? null, a.published_at ?? null, topic],
    );
    if (a.signal_type && sigTypes.includes(a.signal_type)) {
      await q(
        `INSERT INTO signals(company_id, type, summary, url, event_date, origin) VALUES ($1,$2,$3,$4,$5,'grounded_search')
         ON CONFLICT (company_id, url, type) DO NOTHING`,
        [c.id, a.signal_type, (a.signal_summary || a.title).slice(0, 400), url, a.published_at ?? null],
      );
    }
  }
}

type ContactIn = { full_name: string; title: string; persona?: string; source_url?: string; source_date?: string; linkedin_url?: string; public_activity_note?: string; public_activity_url?: string };

/** Step 6: real decision-makers named in a cited public source. No guessing, no emails, no LinkedIn scraping. */
async function stepContacts(c: Company) {
  needGemini();
  const { data, sources } = await grounded<{ contacts: ContactIn[] }>(
    `Find up to 3 current senior decision-makers at "${c.name}" (${segmentLabel(c.segment)}, India) who would own customer engagement, digital channels or conversion:
e.g. Chief Digital Officer, Head/VP of Digital, Head of Customer Experience, Head of Collections, CMO / Head of Marketing, Chief Product Officer, CTO.
Rules: only people whose full name AND current title appear in a public source from the last 24 months (company leadership page, annual report, press release, news interview). Give the exact source URL. Never guess names, titles or emails.
If a public LinkedIn profile URL or a public post/article by the person appears in your search results, include it; otherwise leave it empty.
Return ONLY JSON: {"contacts":[{"full_name":"...","title":"...","persona":"digital|cx|collections|marketing|product|cxo","source_url":"https://...","source_date":"YYYY-MM","linkedin_url":"","public_activity_note":"","public_activity_url":""}]}
If nobody can be found, return {"contacts":[]}.`,
  );
  await q(`DELETE FROM contacts WHERE company_id=$1 AND source_type='search'`, [c.id]);
  const personas = ["digital", "cx", "collections", "marketing", "product", "cxo"];
  for (const p of (data?.contacts ?? []).slice(0, 3)) {
    if (!p.full_name || !p.title || p.full_name.split(/\s+/).length < 2) continue;
    const url = await verifySource(p.source_url, sources);
    if (!url) continue;
    const li = p.linkedin_url ? await verifySource(p.linkedin_url, sources, { requireDomain: "linkedin.com" }) : null;
    const actUrl = p.public_activity_url ? await verifySource(p.public_activity_url, sources) : null;
    const y = Number((p.source_date ?? "").match(/(20\d\d)/)?.[1]);
    const conf: Confidence = y && y >= THIS_YEAR - 1 ? "medium" : "low";
    await q(
      `INSERT INTO contacts(company_id, full_name, title, persona, source_url, source_date, linkedin_url, public_activity_note, confidence)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
      [c.id, p.full_name.trim(), p.title.trim(), personas.includes(p.persona ?? "") ? p.persona : "cxo", url, p.source_date ?? null,
       li, actUrl && p.public_activity_note ? `${p.public_activity_note} (${actUrl})` : null, conf],
    );
  }
  // people named in the company's own news coverage (name + title verified in the fetched article text)
  await contactsFromArticles(c).catch(() => null);
}

/** Step 6b: Google Play review feedback — star stats + pain themes of recent 1–2★ reviews. */
async function stepFeedback(c: Company) {
  await computeFeedback(c.id);
}

/** Step 7: explainable 0–100 fit score. */
async function stepScore(c: Company, icp: Icp) {
  const ql = await one<{ confidence: Confidence | null; best_estimate_id: number | null; evidence_class: string | null }>(
    `SELECT confidence, best_estimate_id, evidence_class FROM qualifications WHERE company_id=$1`, [c.id]);
  // Scale uses the figure the verdict rests on: a reported MAU/DAU/MTU (or product lower bound) for reported_activity;
  // proxy leads fall back on installs / 10 inside computeScore.
  const best = ql?.evidence_class === "reported_activity" && ql.best_estimate_id != null
    ? await one<{ id: number; value_numeric: string }>(`SELECT id, value_numeric FROM scale_estimates WHERE id=$1`, [ql.best_estimate_id])
    : null;
  const play = await one<{ min_installs: string }>(
    `SELECT COALESCE(s.max_installs, s.min_installs) AS min_installs FROM apps a JOIN app_snapshots s ON s.app_id=a.id WHERE a.company_id=$1 AND a.store='play' AND s.origin='live' ORDER BY s.captured_at DESC LIMIT 1`,
    [c.id],
  );
  const g = await growthCagr(c.id);
  const articles = await q<{ id: number; topic: string; published_at: string | null }>(`SELECT id, topic, published_at FROM articles WHERE company_id=$1`, [c.id]);
  const signals = await classifyAndDedupeSignals(c);
  const vel = await one<{ id: number; v: string }>(`SELECT id, value_numeric AS v FROM scale_estimates WHERE company_id=$1 AND metric='review_velocity' ORDER BY id DESC LIMIT 1`, [c.id]);
  const s = computeScore({
    bar: icp.mau_bar,
    mau: best ? Number(best.value_numeric) : null,
    play_min_installs: ql?.evidence_class === "proxy_lead" && play?.min_installs ? Number(play.min_installs) : null,
    verdict_confidence: ql?.confidence ?? null,
    cagr: g.cagr,
    articles,
    signals,
    review_per_day: vel ? Number(vel.v) : null,
    scale_evidence_id: best?.id ?? (ql?.evidence_class === "proxy_lead" ? ql.best_estimate_id : null),
    growth_evidence: [g.first?.id, g.last?.id].filter((x): x is number | string => x != null),
    engagement_evidence_id: vel?.id ?? null,
  });
  await q(
    `INSERT INTO scores(company_id, total, breakdown, computed_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (company_id) DO UPDATE SET total=EXCLUDED.total, breakdown=EXCLUDED.breakdown, computed_at=now()`,
    [c.id, s.total, JSON.stringify({
      parts: s.parts, weights: WEIGHTS, evidence: s.evidence,
      cagr: g.cagr, cagr_metric: g.metric, cagr_scope: g.scope, cagr_from_year: g.from_year, cagr_to_year: g.to_year,
      evidence_class: ql?.evidence_class ?? null,
    })],
  );
}

/** Sourced growth points + company-wide/product scale estimates (so a current-year reported figure can be the endpoint). */
async function growthCagr(companyId: number) {
  const pts = await q(`SELECT id, year, metric, value_numeric, is_projection, source_url, method_note FROM growth_points WHERE company_id=$1`, [companyId]);
  const est = await q(
    `SELECT id, metric, value_numeric, as_of, proxy_type, source_url, method_note FROM scale_estimates WHERE company_id=$1 AND value_numeric IS NOT NULL`,
    [companyId],
  );
  return cagrFromPoints(mergePoints(pts.map((p) => ({ ...p, id: Number(p.id) })), pointsFromEstimates(est)));
}

/**
 * Classify signals (relevance + workflow, keyword rules) and give each an event_key so the same event reported by several
 * outlets counts once. The kept row (lowest id) carries every outlet's url in supporting_urls; duplicates keep their row
 * (nothing is deleted) and share the event_key.
 */
async function classifyAndDedupeSignals(c: Company) {
  const rows = await q<{ id: number; type: string; summary: string | null; url: string | null; event_date: string | null; detected_at: string }>(
    `SELECT id, type, summary, url, event_date::text, detected_at::text FROM signals WHERE company_id=$1 ORDER BY id`,
    [c.id],
  );
  const keys = eventKeys(rows, c.name);
  const out = rows.map((r, i) => ({ ...r, ...classifySignal(r.type, r.summary), event_key: keys[i] }));
  const groups = new Map<string, typeof out>();
  for (const r of out) groups.set(r.event_key, [...(groups.get(r.event_key) ?? []), r]);
  for (const [key, members] of groups) {
    const kept = members[0];
    const urls = [...new Set(members.map((m) => m.url).filter((u): u is string => !!u))];
    for (const m of members)
      await q(`UPDATE signals SET relevance=$2, workflow=$3, event_key=$4, supporting_urls=$5 WHERE id=$1`,
        [m.id, m.relevance, m.workflow, key, m === kept ? JSON.stringify(urls) : null]);
  }
  return out;
}

async function segmentInsight(segment: string) {
  const cached = await one<{ insight: string; source_url: string }>(
    `SELECT insight, source_url FROM segment_insights WHERE segment=$1 AND fetched_at > now() - interval '7 days'`,
    [segment],
  );
  if (cached) return cached;
  const { data, sources } = await grounded<{ insight: string; source_url: string }>(
    `Give ONE recent (${THIS_YEAR - 2}–${THIS_YEAR}), specific, verifiable fact about digital adoption, app usage or customer engagement in India's ${segmentLabel(segment)} sector (e.g. from RBI, NPCI, IRDAI, SEBI, AMFI, or a credible industry report).
Return ONLY JSON: {"insight":"one sentence with the number and who reported it","source_url":"https://..."}`,
  );
  if (!data?.insight) return null;
  const url = await verifySource(data.source_url, sources);
  if (!url) return null;
  await q(
    `INSERT INTO segment_insights(segment, insight, source_url, fetched_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (segment) DO UPDATE SET insight=EXCLUDED.insight, source_url=EXCLUDED.source_url, fetched_at=now()`,
    [segment, data.insight, url],
  );
  return { insight: data.insight, source_url: url };
}

/** RevRag workflows a draft can pitch. Exactly one is chosen per draft. */
const USE_CASES: Record<string, { label: string; pitch: string }> = {
  claims_followup: { label: "Claims follow-up", pitch: "an AI voice/chat agent that proactively updates policyholders on claim status and collects missing documents" },
  onboarding_kyc: { label: "KYC / onboarding drop-off recovery", pitch: "an AI agent that calls or messages users who drop off mid-onboarding or KYC and helps them finish" },
  loan_status_followup: { label: "Loan / application status follow-up", pitch: "an AI agent that answers \"where is my application?\" and follows up on pending loan steps automatically" },
  collections: { label: "Collections reminders", pitch: "an AI voice agent for polite, compliant early-bucket payment reminders and promise-to-pay capture" },
  support_deflection: { label: "Routine support conversations", pitch: "an AI agent that resolves routine customer queries so the support team can focus on complex cases" },
  lead_followup: { label: "Lead / application follow-up", pitch: "an AI agent that follows up on new leads and incomplete applications within minutes, at scale" },
};

function pickUseCase(segment: string, workflow: string | null, painTheme: string | null): string {
  const w = (workflow ?? "").toLowerCase();
  if (w.includes("claim")) return "claims_followup";
  if (w.includes("kyc") || w.includes("onboard")) return "onboarding_kyc";
  if (w.includes("collection")) return "collections";
  if (w.includes("loan") || w.includes("application")) return "loan_status_followup";
  if (w.includes("support") || w.includes("service")) return segment === "insurance" ? "claims_followup" : "support_deflection";
  if (painTheme === "onboarding_kyc") return "onboarding_kyc";
  if (painTheme === "loan_status_followup") return "loan_status_followup";
  if (painTheme === "collections_calls") return "collections";
  if (painTheme === "support_unresponsive") return segment === "insurance" ? "claims_followup" : "support_deflection";
  if (segment === "insurance") return "claims_followup";
  if (["nbfc_lending", "microfinance", "cards_bnpl"].includes(segment)) return "loan_status_followup";
  if (["broking_wealth", "amc", "neobank", "bank"].includes(segment)) return "onboarding_kyc";
  return "lead_followup";
}

/** Step 8: first-touch email draft built only from facts we hold with sources. Never sent.
 *  Only for verdict=pass companies with a sourced contact; otherwise no draft (readiness explains why). */
async function stepDraft(c: Company) {
  const ql = await one<{ verdict: string; reason: string; source_url: string | null }>(
    `SELECT ql.verdict, ql.reason, se.source_url FROM qualifications ql LEFT JOIN scale_estimates se ON se.id=ql.best_estimate_id WHERE ql.company_id=$1`,
    [c.id],
  );
  const contact = await one<{ id: number; full_name: string; title: string }>(
    `SELECT id, full_name, title FROM contacts WHERE company_id=$1 AND source_url IS NOT NULL AND source_url<>''
     ORDER BY array_position(ARRAY['digital','cx','product','marketing','collections','cxo'], persona), id LIMIT 1`,
    [c.id],
  );
  if (ql?.verdict !== "pass" || !contact) {
    // never leave an unreviewed draft for a company that is not ready for one
    await q(`DELETE FROM drafts WHERE company_id=$1 AND status='draft'`, [c.id]);
    await recomputeReadiness(c.id);
    return;
  }
  needGemini();
  const insights: { label: string; text: string; source_url: string | null }[] = [];
  const ind = await segmentInsight(c.segment).catch(() => null);
  if (ind) insights.push({ label: "Industry insight", text: ind.insight, source_url: ind.source_url });
  insights.push({ label: "Company scale", text: ql.reason, source_url: ql.source_url });
  const sig = await one<{ type: string; summary: string; url: string; workflow: string | null }>(
    `SELECT type, summary, url, workflow FROM signals WHERE company_id=$1 AND type<>'cx_pain'
     ORDER BY CASE relevance WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END,
       COALESCE(event_date, detected_at::date::text) DESC LIMIT 1`,
    [c.id],
  );
  if (sig) insights.push({ label: `Signal (${sig.type.replace("_", " ")})`, text: sig.summary, source_url: sig.url });
  const pain = await topRevragPain(c.id).catch(() => null);
  if (pain) {
    insights.push({
      label: "Company insight (Play reviews)",
      text: `${Math.round(pain.share * 100)}% of ${c.name}'s recent 1–2 star Google Play reviews that we classified mention ${pain.phrase}.`,
      source_url: pain.source_url,
    });
  }
  const useCaseKey = pickUseCase(c.segment, sig?.workflow ?? null, pain?.theme ?? null);
  const useCase = USE_CASES[useCaseKey];
  const sender = await getSender();
  const senderName = sender.sender_name.trim() || "{{sender_name}}";
  const signoff = [senderName, [sender.sender_title.trim(), sender.sender_company].filter(Boolean).join(", "), sender.sender_email.trim()]
    .filter(Boolean)
    .join("\n");
  const first = contact.full_name.split(" ")[0];

  const facts = insights.map((i, n) => `${n + 1}. [${i.label}] ${i.text}`).join("\n");
  const text = await generate(
    `Write a short first-touch B2B email from ${sender.sender_company} to ${contact.full_name}, ${contact.title} at ${c.name} (${segmentLabel(c.segment)}, India).
About ${REVRAG.name}: ${REVRAG.oneLiner}
Pitch exactly ONE use case: ${useCase.label} — ${useCase.pitch}. Do not list other use cases.
Facts you may use (use ONLY these; do not add any other numbers, customers or claims):
${facts}
Requirements: subject ≤ 8 words; body ≤ 120 words; plain text; greet by first name ("Hi ${first},"); one sentence that shows you know their context from the facts (prefer the fact most related to the use case); one sentence on how the use case could help; end with ONE small next step: a 15-minute call OR scoping a short pilot on this one workflow; no hype words (revolutionary, game-changing, cutting-edge); no placeholders in square brackets; do NOT write a sign-off or signature (it is appended automatically).
Return ONLY JSON: {"subject":"...","body":"..."}`,
  );
  const draft = extractJson<{ subject: string; body: string }>(text);
  if (!draft?.subject || !draft?.body) throw new Error("draft generation returned no usable JSON");
  const body = `${draft.body.replace(/\[[^\]\n]{1,40}\]/g, "").trim()}\n\n${signoff}`;
  await q(`DELETE FROM drafts WHERE company_id=$1 AND status='draft'`, [c.id]);
  await q(
    `INSERT INTO drafts(company_id, contact_id, subject, body, insights_used, status, use_case, revision) VALUES ($1,$2,$3,$4,$5,'draft',$6,1)`,
    [c.id, contact.id, draft.subject.slice(0, 200), body.slice(0, 3000), JSON.stringify(insights), useCaseKey],
  );
  await recomputeReadiness(c.id);
}

export { stepApps, stepQualify, stepScore, stepFeedback, stepDraft };

const STEP_FNS: Record<Step, (c: Company, icp: Icp) => Promise<void | "stop">> = {
  apps: stepApps,
  scale: stepScale,
  qualify: stepQualify,
  growth: stepGrowth,
  news: stepNews,
  contacts: stepContacts,
  feedback: stepFeedback,
  score: stepScore,
  draft: stepDraft,
};
