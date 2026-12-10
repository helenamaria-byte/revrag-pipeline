// Data-integrity check for the rules in BUILD_PROMPT §1 and §12.
// Usage: npm run verify   (exits 1 if any check fails)
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true }); // same as `import "dotenv/config"`; never overrides values from .env.local

import { q, hasDb } from "../src/lib/db";

type Result = { name: string; ok: boolean; detail: string };
const results: Result[] = [];
const add = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

const URL_SAMPLE = 30;
const TIMEOUT_MS = 8000;
const UA = "Mozilla/5.0 (compatible; revrag-pipeline-verify/1.0)";

/** Tables whose rows must carry a non-empty source link. */
const SOURCED: { table: string; col: string; where?: string }[] = [
  { table: "scale_estimates", col: "source_url" },
  { table: "growth_points", col: "source_url", where: "is_projection = false" },
  { table: "contacts", col: "source_url" },
  { table: "articles", col: "url" },
  { table: "signals", col: "url" },
];

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const rows = await q<{ n: string }>(sql, params);
  return Number(rows[0]?.n ?? 0);
}

async function fetchStatus(url: string, method: "HEAD" | "GET"): Promise<number> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method, redirect: "follow", signal: ctl.signal, headers: { "user-agent": UA } });
    if (method === "GET") res.body?.cancel().catch(() => {});
    return res.status;
  } finally {
    clearTimeout(t);
  }
}

type UrlCheck = { url: string; table: string; status: number | null; outcome: "ok" | "fail" | "unverifiable"; note: string };

async function checkUrl(url: string, table: string): Promise<UrlCheck> {
  let status: number | null = null;
  let note = "";
  try {
    status = await fetchStatus(url, "HEAD");
  } catch (e) {
    note = `HEAD error: ${(e as Error).name}`;
  }
  // Many sites reject HEAD (405/403/404) or drop it; retry with GET before judging.
  if (status == null || status >= 400) {
    try {
      status = await fetchStatus(url, "GET");
      note = "";
    } catch (e) {
      note = `GET error: ${(e as Error).name === "AbortError" ? "timeout" : (e as Error).message}`;
    }
  }
  if (status != null && status < 400) return { url, table, status, outcome: "ok", note: "" };
  // Bot-blocking sites (Cloudflare, Akamai, LinkedIn 999) refuse scripts but work in a browser.
  if (status === 401 || status === 403 || status === 429 || status === 999)
    return { url, table, status, outcome: "unverifiable", note: "blocked automated request; open by hand" };
  if (status == null && /timeout/.test(note))
    return { url, table, status, outcome: "unverifiable", note: "timed out; open by hand" };
  return { url, table, status, outcome: "fail", note: note || `HTTP ${status}` };
}

async function main() {
  if (!hasDb()) {
    console.error("verify: DATABASE_URL is not set. Add your Neon connection string to .env.local (see .env.example) and run `npm run db:seed` first.");
    process.exit(1);
  }

  // 1. Every sourced row has a non-empty URL.
  for (const s of SOURCED) {
    const where = [`(${s.col} IS NULL OR btrim(${s.col}) = '')`, s.where].filter(Boolean).join(" AND ");
    const total = await count(`SELECT count(*) AS n FROM ${s.table}${s.where ? ` WHERE ${s.where}` : ""}`);
    const missing = await count(`SELECT count(*) AS n FROM ${s.table} WHERE ${where}`);
    add(`${s.table}${s.where ? " (sourced)" : ""}: every row has ${s.col}`, missing === 0, `${missing} missing of ${total}`);
  }

  // 2. URLs look like real http(s) links.
  for (const s of SOURCED) {
    const bad = await count(
      `SELECT count(*) AS n FROM ${s.table} WHERE ${s.col} IS NOT NULL AND btrim(${s.col}) <> '' AND ${s.col} !~* '^https?://'${s.where ? ` AND ${s.where}` : ""}`,
    );
    add(`${s.table}: ${s.col} is an http(s) URL`, bad === 0, `${bad} malformed`);
  }

  // 3. Grounding redirect links should have been resolved to the real page before storing.
  for (const s of SOURCED) {
    const redirects = await count(
      `SELECT count(*) AS n FROM ${s.table} WHERE ${s.col} ILIKE '%vertexaisearch.cloud.google.com/grounding-api-redirect%'`,
    );
    add(`${s.table}: no unresolved grounding redirect URLs`, redirects === 0, `${redirects} unresolved`);
  }

  // 4. Contacts: name and title are required.
  const noTitle = await count(`SELECT count(*) AS n FROM contacts WHERE title IS NULL OR btrim(title) = ''`);
  const noName = await count(`SELECT count(*) AS n FROM contacts WHERE full_name IS NULL OR btrim(full_name) = ''`);
  add("contacts: every contact has a title", noTitle === 0, `${noTitle} without title`);
  add("contacts: every contact has a name", noName === 0, `${noName} without name`);

  // 5. Every fail_* verdict carries a reason.
  const noReason = await count(
    `SELECT count(*) AS n FROM qualifications WHERE verdict LIKE 'fail_%' AND (reason IS NULL OR btrim(reason) = '')`,
  );
  add("qualifications: every fail_* verdict has a reason", noReason === 0, `${noReason} without reason`);

  // 6. Projections are never presented as sourced points.
  const year = new Date().getFullYear();
  const futureSourced = await count(`SELECT count(*) AS n FROM growth_points WHERE is_projection = false AND year > $1`, [year]);
  add("growth_points: no future-year point stored as sourced", futureSourced === 0, `${futureSourced} non-projection rows after ${year}`);
  const projNoNote = await count(
    `SELECT count(*) AS n FROM growth_points WHERE is_projection = true AND (method_note IS NULL OR btrim(method_note) = '')`,
  );
  add("growth_points: every projection explains its formula", projNoNote === 0, `${projNoNote} projections without method_note`);
  const projWithSource = await count(
    `SELECT count(*) AS n FROM growth_points WHERE is_projection = true AND source_url IS NOT NULL AND btrim(source_url) <> ''`,
  );
  add("growth_points: projections carry no source URL (they are not sources)", projWithSource === 0, `${projWithSource} projections with a source_url`);
  const dupVerified = await count(
    `SELECT count(*) AS n FROM (SELECT company_id, store FROM apps WHERE verified_match GROUP BY company_id, store HAVING count(*) > 1) d`,
  );
  add("apps: at most one verified app per store per company", dupVerified === 0, `${dupVerified} company/store pairs with several verified apps`);
  const unknownProxy = await count(
    `SELECT count(*) AS n FROM scale_estimates WHERE proxy_type NOT IN ('company_reported','press_reported','install_band','chart_rank','ratings_volume','analytics_estimate','review_velocity')`,
  );
  add("scale_estimates: proxy_type is a known public proxy", unknownProxy === 0, `${unknownProxy} unknown proxy types`);

  // 7. Metric rows carry a confidence label.
  const noConf = await count(`SELECT count(*) AS n FROM scale_estimates WHERE confidence NOT IN ('high','medium','low')`);
  add("scale_estimates: confidence is high/medium/low", noConf === 0, `${noConf} bad confidence`);

  // 8. Drafts: nothing is sent by code. sent_manually may only be set by a human in the UI.
  const sent = await count(`SELECT count(*) AS n FROM drafts WHERE status = 'sent_manually'`);
  const badStatus = await count(`SELECT count(*) AS n FROM drafts WHERE status NOT IN ('draft','approved','sent_manually','discarded')`);
  add("drafts: status is draft/approved/sent_manually/discarded", badStatus === 0, `${badStatus} unknown statuses`);
  const info: string[] = [`drafts marked sent_manually: ${sent} (only a person can set this in the UI; check it matches your own sends)`];

  // 9. Sample live URLs and check they resolve.
  const union = SOURCED.map(
    (s) => `SELECT '${s.table}' AS t, ${s.col} AS url FROM ${s.table} WHERE ${s.col} ~* '^https?://'${s.where ? ` AND ${s.where}` : ""}`,
  ).join(" UNION ALL ");
  const sample = await q<{ t: string; url: string }>(
    `SELECT t, url FROM (SELECT DISTINCT ON (url) t, url FROM (${union}) u) d ORDER BY random() LIMIT ${URL_SAMPLE}`,
  );
  const checks: UrlCheck[] = [];
  const queue = [...sample];
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) checks.push(await checkUrl(item.url, item.t));
    }),
  );
  const ok = checks.filter((c) => c.outcome === "ok");
  const failed = checks.filter((c) => c.outcome === "fail");
  const unverifiable = checks.filter((c) => c.outcome === "unverifiable");
  add(
    `source URLs resolve with HTTP < 400 (sample of ${checks.length})`,
    failed.length === 0,
    `${ok.length} ok, ${failed.length} failed, ${unverifiable.length} unverifiable`,
  );

  // Report.
  const row = (r: Result) => `${r.ok ? "PASS" : "FAIL"}  ${r.name}  —  ${r.detail}`;
  console.log("\nRevRag Pipeline-in-a-Box: data verification\n");
  for (const r of results) console.log(row(r));
  if (failed.length) {
    console.log("\nFailed URLs:");
    for (const c of failed) console.log(`  [${c.table}] ${c.status ?? "-"}  ${c.url}  (${c.note})`);
  }
  if (unverifiable.length) {
    console.log("\nUnverifiable URLs (bot-blocked or slow; not counted as failures, check by hand):");
    for (const c of unverifiable) console.log(`  [${c.table}] ${c.status ?? "-"}  ${c.url}  (${c.note})`);
  }
  if (checks.length === 0) console.log("\nNo source URLs in the database yet. Run the pipeline first, then verify again.");
  console.log("\nInfo:");
  for (const i of info) console.log(`  ${i}`);

  const failures = results.filter((r) => !r.ok).length;
  console.log(`\n${failures === 0 ? "PASS" : "FAIL"}: ${results.length - failures}/${results.length} checks passed.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error("verify crashed:", (e as Error).message);
  process.exit(1);
});
