import { q, one } from "./db";
import { grounded, generate, verifySource, hasGemini, extractJson } from "./gemini";
import { findPlayApp, findIosApp, playDetails, iosDetails, getCharts, bestRank, CHARTS, chartUrl, playReviewVelocity } from "./stores";
import { decide, Confidence, fmt } from "./qualify";
import { computeScore, WEIGHTS } from "./scoring";
import { cagrFromPoints } from "./growth";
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
    const precise = (d as { max_installs: number | null }).max_installs;
    if (f.store === "play" && d.min_installs != null) {
      await q(
        `INSERT INTO scale_estimates(company_id, metric, value_numeric, value_band, as_of, proxy_type, source_url, source_title, confidence, method_note)
         VALUES ($1,'installs',$2,$3,$4,'install_band',$5,$6,'medium',$7)`,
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
           VALUES ($1,'review_velocity',$2,$3,'review_velocity',$4,$5,'medium',$6)`,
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
         VALUES ($1,'ratings',$2,$3,'ratings_volume',$4,$5,'medium',$6)`,
        [c.id, d.ratings_count, TODAY(), d.url, `App Store India: ${f.app.title}`,
         "Number of App Store ratings: a signal of an engaged iOS user base, not a user count."],
      );
    }
    if (rk) {
      const chart = CHARTS.find((x) => x.label === rk.chart)!;
      await q(
        `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
         VALUES ($1,'rank',$2,$3,'chart_rank',$4,$5,'medium',$6)`,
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

/** Step 2: grounded search for reported MAU / DAU / users. Only explicitly stated, cited numbers are kept. */
async function stepScale(c: Company) {
  needGemini();
  const prompt = `You are a careful financial research analyst. Find publicly reported user-scale figures for "${c.name}" (${segmentLabel(c.segment)}, India), for its consumer app or digital platform.
Look for: monthly active users (MAU), daily active users (DAU), total registered users, total customers.
Prefer the company's own investor presentations, annual reports, earnings calls and press releases; then credible news outlets.
Prefer the MOST RECENT figures: today is ${TODAY()}. Search for the latest quarter / FY ${THIS_YEAR - 1}-${String(THIS_YEAR).slice(2)} and ${THIS_YEAR} first; only fall back to older figures if nothing newer exists.
Scope matters: say whether each figure covers the whole company / its main consumer app ("company_wide") or only one product, channel or sub-brand (e.g. a WhatsApp bot, a wallet, a microsite) ("sub_product", and name the product).
Convert Indian units exactly: 1 lakh = 100,000; 1 crore = 10,000,000. "value" must be the absolute number.
Rules: only report numbers explicitly stated in a source. Never estimate, compute or round up. Each figure needs the exact source URL.
Return ONLY JSON, newest first:
{"figures":[{"metric":"MAU|DAU|users|customers","value":<absolute number, e.g. 12000000>,"as_of":"YYYY-MM or FY label","scope":"company_wide|sub_product","product":"name if sub_product","source_type":"company_reported|press_reported|analytics_estimate","source_url":"https://...","source_title":"...","quote":"short exact phrase from the source containing the number"}]}
If nothing is found, return {"figures":[]}.`;
  const { data, sources } = await grounded<{ figures: Figure[] }>(prompt);
  await q(`DELETE FROM scale_estimates WHERE company_id=$1 AND proxy_type IN ('company_reported','press_reported','analytics_estimate')`, [c.id]);
  const figs = (data?.figures ?? []).filter(
    (f) => ["MAU", "DAU", "users", "customers"].includes(f.metric) && Number(f.value) > 0,
  );
  for (const f of figs.slice(0, 10)) {
    const url = await verifySource(f.source_url, sources);
    if (!url) continue; // no grounding citation → discard
    const type = ["company_reported", "press_reported", "analytics_estimate"].includes(f.source_type ?? "") ? f.source_type! : "press_reported";
    const base: Confidence = type === "company_reported" ? "high" : type === "press_reported" ? "medium" : "low";
    // A figure for one product/channel (e.g. a WhatsApp bot) is evidence, but must never stand in for the company:
    // store it as product_* so the verdict ignores it.
    const sub = f.scope === "sub_product";
    const metric = sub ? `product_${f.metric}` : f.metric;
    const note = [sub ? `Covers only: ${f.product || "one product/channel"}.` : null, f.quote ? `Source says: "${String(f.quote).slice(0, 240)}"` : null]
      .filter(Boolean).join(" ") || null;
    await q(
      `INSERT INTO scale_estimates(company_id, metric, value_numeric, as_of, proxy_type, source_url, source_title, confidence, method_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [c.id, metric, Number(f.value), f.as_of ?? null, type, url, f.source_title ?? null, ageConfidence(base, f.as_of), note],
    );
  }
}

/** Step 3: pass/fail against the bar. Failing companies stop here and land on the rejected list. */
async function stepQualify(c: Company, icp: Icp) {
  const est = await q(`SELECT id, metric, value_numeric, proxy_type, confidence, as_of FROM scale_estimates WHERE company_id=$1`, [c.id]);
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
    `INSERT INTO qualifications(company_id, verdict, reason, confidence, best_estimate_id, stickiness_dau_mau, mau_bar, decided_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (company_id) DO UPDATE SET verdict=EXCLUDED.verdict, reason=EXCLUDED.reason, confidence=EXCLUDED.confidence,
       best_estimate_id=EXCLUDED.best_estimate_id, stickiness_dau_mau=EXCLUDED.stickiness_dau_mau, mau_bar=EXCLUDED.mau_bar, decided_at=now()`,
    [c.id, d.verdict, d.reason, d.confidence, d.best_estimate_id, d.stickiness, icp.mau_bar],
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
    ? grounded<{ points: { year: number; metric: string; value: number; source_url?: string; quote?: string }[] }>(
        `Find the yearly user-scale history of "${c.name}" (${segmentLabel(c.segment)}, India) for ${years[0]}–${THIS_YEAR}.
Metrics: monthly active users (MAU), registered users, or customers. Use the company's annual reports, investor presentations and credible press.
Rules: one data point per year per metric, only numbers explicitly stated in a source, each with its exact source URL. Never estimate.
Return ONLY JSON: {"points":[{"year":2023,"metric":"MAU|users|customers","value":<absolute number>,"source_url":"https://...","quote":"short phrase from source"}]}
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

  const pts = await q(`SELECT year, metric, value_numeric, is_projection FROM growth_points WHERE company_id=$1`, [c.id]);
  const g2 = cagrFromPoints(pts);
  if (g2.cagr != null && g2.last) {
    for (const y of [THIS_YEAR + 1, THIS_YEAR + 2]) {
      const n = y - g2.last.year;
      if (n <= 0) continue;
      const v = Number(g2.last.value_numeric) * Math.pow(1 + g2.cagr, n);
      await q(
        `INSERT INTO growth_points(company_id, year, metric, value_numeric, source_url, confidence, is_projection, method_note)
         VALUES ($1,$2,$3,$4,NULL,'low',true,$5)`,
        [c.id, y, g2.metric, Math.round(v),
         `Projection (CAGR model): ${g2.last.year} value × (1 + ${(g2.cagr * 100).toFixed(1)}%)^${n}. Not a sourced figure.`],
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
  const ql = await one<{ confidence: Confidence | null; best_estimate_id: number | null }>(`SELECT confidence, best_estimate_id FROM qualifications WHERE company_id=$1`, [c.id]);
  const mau = await one<{ value_numeric: string }>(
    `SELECT value_numeric FROM scale_estimates WHERE company_id=$1 AND metric='MAU' AND value_numeric IS NOT NULL
     ORDER BY CASE confidence WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END LIMIT 1`,
    [c.id],
  );
  const play = await one<{ min_installs: string }>(
    `SELECT COALESCE(s.max_installs, s.min_installs) AS min_installs FROM apps a JOIN app_snapshots s ON s.app_id=a.id WHERE a.company_id=$1 AND a.store='play' AND s.origin='live' ORDER BY s.captured_at DESC LIMIT 1`,
    [c.id],
  );
  const rank = await one<{ r: number | null }>(
    `SELECT min(s.chart_rank) AS r FROM apps a JOIN app_snapshots s ON s.app_id=a.id WHERE a.company_id=$1 AND s.captured_at > now() - interval '2 days'`,
    [c.id],
  );
  const pts = await q(`SELECT year, metric, value_numeric, is_projection FROM growth_points WHERE company_id=$1`, [c.id]);
  const articles = await q<{ topic: string; published_at: string | null }>(`SELECT topic, published_at FROM articles WHERE company_id=$1`, [c.id]);
  const signals = await q<{ type: string; event_date: string | null; detected_at: string }>(`SELECT type, event_date, detected_at::text FROM signals WHERE company_id=$1`, [c.id]);
  const contacts = await one<{ n: number }>(`SELECT count(*)::int AS n FROM contacts WHERE company_id=$1`, [c.id]);
  const vel = await one<{ v: string }>(`SELECT value_numeric AS v FROM scale_estimates WHERE company_id=$1 AND metric='review_velocity' ORDER BY id DESC LIMIT 1`, [c.id]);
  const g = cagrFromPoints(pts);
  const s = computeScore({
    bar: icp.mau_bar,
    mau: mau ? Number(mau.value_numeric) : null,
    play_min_installs: play?.min_installs ? Number(play.min_installs) : null,
    verdict_confidence: ql?.confidence ?? null,
    cagr: g.cagr,
    articles,
    signals,
    best_rank: rank?.r ?? null,
    contacts: contacts?.n ?? 0,
    review_per_day: vel ? Number(vel.v) : null,
  });
  await q(
    `INSERT INTO scores(company_id, total, breakdown, computed_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (company_id) DO UPDATE SET total=EXCLUDED.total, breakdown=EXCLUDED.breakdown, computed_at=now()`,
    [c.id, s.total, JSON.stringify({ parts: s.parts, weights: WEIGHTS, cagr: g.cagr, cagr_metric: g.metric })],
  );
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

/** Step 8: first-touch email draft built only from facts we hold with sources. Never sent. */
async function stepDraft(c: Company) {
  needGemini();
  const insights: { label: string; text: string; source_url: string | null }[] = [];
  const ind = await segmentInsight(c.segment).catch(() => null);
  if (ind) insights.push({ label: "Industry insight", text: ind.insight, source_url: ind.source_url });
  const ql = await one<{ reason: string; source_url: string | null }>(
    `SELECT ql.reason, se.source_url FROM qualifications ql LEFT JOIN scale_estimates se ON se.id=ql.best_estimate_id WHERE ql.company_id=$1`,
    [c.id],
  );
  if (ql) insights.push({ label: "Company scale", text: ql.reason, source_url: ql.source_url });
  const sig = await one<{ type: string; summary: string; url: string }>(
    `SELECT type, summary, url FROM signals WHERE company_id=$1 AND type<>'cx_pain' ORDER BY COALESCE(event_date, detected_at::date::text) DESC LIMIT 1`,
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
  const contact = await one<{ id: number; full_name: string; title: string }>(
    `SELECT id, full_name, title FROM contacts WHERE company_id=$1
     ORDER BY array_position(ARRAY['digital','cx','product','marketing','collections','cxo'], persona), id LIMIT 1`,
    [c.id],
  );

  const facts = insights.map((i, n) => `${n + 1}. [${i.label}] ${i.text}`).join("\n");
  const text = await generate(
    `Write a short first-touch B2B email from ${REVRAG.name} to ${contact ? `${contact.full_name}, ${contact.title}` : "the digital team"} at ${c.name} (${segmentLabel(c.segment)}, India).
About ${REVRAG.name}: ${REVRAG.oneLiner} It can help ${REVRAG.outcomes.join("; ")}.
Facts you may use (use ONLY these; do not add any other numbers, customers or claims):
${facts || "(no extra facts available — keep it general)"}
Requirements: subject ≤ 8 words; body ≤ 120 words; plain text; greet ${contact ? `by first name (${contact.full_name.split(" ")[0]})` : '"Hi team"'}; one sentence that shows you know their context from the facts; one sentence on how ${REVRAG.name} could help; one clear ask: ${REVRAG.ask}; no hype words (revolutionary, game-changing, cutting-edge); sign off with "${REVRAG.senderName}\n${REVRAG.senderTitle}".
Return ONLY JSON: {"subject":"...","body":"..."}`,
  );
  const draft = extractJson<{ subject: string; body: string }>(text);
  if (!draft?.subject || !draft?.body) throw new Error("draft generation returned no usable JSON");
  await q(`DELETE FROM drafts WHERE company_id=$1 AND status='draft'`, [c.id]);
  await q(
    `INSERT INTO drafts(company_id, contact_id, subject, body, insights_used, status) VALUES ($1,$2,$3,$4,$5,'draft')`,
    [c.id, contact?.id ?? null, draft.subject.slice(0, 200), draft.body.slice(0, 3000), JSON.stringify(insights)],
  );
  await q(`UPDATE pipeline SET stage='ready_to_contact', updated_at=now() WHERE company_id=$1 AND stage IN ('new','qualified','researching')`, [c.id]);
}

export { stepApps, stepQualify, stepScore, stepFeedback };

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
