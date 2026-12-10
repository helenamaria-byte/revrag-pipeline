// Offline checks for the confidence explanations (decide().why and src/lib/explain.ts).
// Also pins decide()'s verdict / reason / confidence / best_estimate_id / stickiness to the values
// produced by upstream decide() (no `why`), so the explanations can never change a decision.
// No network, no database. Usage: npx tsx scripts/test-explain.ts
import { decide, type EstimateIn, type StoreIn } from "../src/lib/qualify";
import { CONFIDENCE_LEGEND, explainContact, explainEstimate, explainGrowth, explainVerdict } from "../src/lib/explain";

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, got: unknown) {
  if (ok) {
    passed++;
    console.log(`  ok    ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}  (got ${JSON.stringify(got)})`);
  }
}
const MAX_LEN = 110;
const wellFormed = (xs: string[]) => xs.length >= 2 && xs.length <= 5 && xs.every((x) => x.trim().length > 0 && x.length <= MAX_LEN);

const Y = new Date().getFullYear();
const noStore: StoreIn = { play_min_installs: null, play_band: null, ios_ratings: null, best_rank: null };
const store = (installs: number | null, extra: Partial<StoreIn> = {}): StoreIn => ({
  ...noStore, play_min_installs: installs, play_band: installs == null ? null : `${installs.toLocaleString("en-US")}+`, ...extra,
});
let id = 1;
const est = (metric: string, value: number | null, proxy_type: string, confidence: EstimateIn["confidence"], as_of: string | null = `${Y}-03`, method_note: string | null = null): EstimateIn =>
  ({ id: id++, metric, value_numeric: value, proxy_type, confidence, as_of, method_note });
type Case = { name: string; bar?: number; estimates: EstimateIn[]; store: StoreIn; rankTopN?: number; must: RegExp[] };
const cases: Case[] = [
  { name: "MAU pass, company-reported, recent", estimates: [est("MAU", 5e6, "company_reported", "high")], store: noStore, must: [/company-reported/i, /start(s)? high/i] },
  { name: "MAU pass, press-reported, no rank", estimates: [est("MAU", 3e6, "press_reported", "medium")], store: noStore, must: [/press/i, /would make this high/i] },
  { name: "MAU pass, press + top rank bump", estimates: [est("MAU", 3e6, "press_reported", "medium")], store: store(null, { best_rank: 12 }), must: [/#12/, /raises confidence one level/i] },
  { name: "stale MAU ≥ bar + big installs → pass low", estimates: [est("MAU", 8e6, "company_reported", "low", `${Y - 2}-06`)], store: store(1e7, { best_rank: 5 }), must: [new RegExp(`Dated ${Y - 2}`), /stale/, /#5/] },
  { name: "MAU pass, analytics estimate", estimates: [est("MAU", 2e6, "analytics_estimate", "low")], store: noStore, must: [/analytics/i, /start(s)? low/i] },
  { name: "MAU undated, no installs → needs_review", estimates: [est("MAU", 2e6, "press_reported", "medium", null)], store: noStore, must: [/undated|no date/i, /install base/] },
  { name: "small MAU next to huge install base → needs_review", estimates: [est("MAU", 5e5, "company_reported", "high")], store: store(1e8), must: [/installs/, /part of the business/i] },
  { name: "small stale MAU → needs_review", estimates: [est("MAU", 5e5, "company_reported", "low", `${Y - 3}-03`)], store: store(5e5), must: [new RegExp(`Dated ${Y - 3}`), /stale/] },
  { name: "small MAU, small installs → fail_below_bar", estimates: [est("MAU", 5e5, "press_reported", "medium")], store: store(5e5, { best_rank: 20 }), must: [/below/, /doesn't raise/] },
  { name: "DAU pass (no MAU)", estimates: [est("DAU", 5e6, "company_reported", "high")], store: noStore, must: [/DAU/, /at least daily/i] },
  { name: "DAU pass press + rank", estimates: [est("DAU", 5e6, "press_reported", "medium")], store: store(null, { best_rank: 30 }), must: [/#30/] },
  { name: "10M+ installs alone → pass low", estimates: [est("installs", null, "install_band", "medium")], store: store(1e7), must: [/cumulative downloads/i, /Stays low/, /caps at medium/i] },
  { name: "10M+ installs + rank → medium", estimates: [], store: store(1e7, { best_rank: 60 }), must: [/Raised to medium/, /#60/] },
  { name: "10M+ installs + rank outside top N → low", estimates: [], store: store(1e7, { best_rank: 150 }), must: [/Stays low/] },
  { name: "10M+ installs + iOS ratings → medium", estimates: [], store: store(1e7, { ios_ratings: 80_000 }), must: [/80K App Store ratings/] },
  { name: "10M+ installs + 5x users → medium", estimates: [est("users", 6e6, "press_reported", "medium")], store: store(1e7), must: [/6M reported users/] },
  { name: "5M installs + 20M users → needs_review", estimates: [est("users", 2e7, "company_reported", "high")], store: store(5e6), must: [/not monthly app users|sign-ups/i, /never qualify/i] },
  { name: "5M installs → needs_review", estimates: [], store: store(5e6, { best_rank: 3 }), must: [/under 10×/, /#3/] },
  { name: "500K installs → fail medium", estimates: [], store: store(5e5), must: [/every install/, /Medium, not high/] },
  { name: "iOS only → needs_review", estimates: [], store: store(null, { ios_ratings: 500_000 }), must: [/install counts/] },
  { name: "users only, no store → needs_review", estimates: [est("customers", 1e7, "company_reported", "high")], store: noStore, must: [/10M reported customers/] },
  { name: "no data → fail_no_data", estimates: [], store: store(null, { best_rank: 1 }), must: [/No matched store app/, /#1 alone/] },
  { name: "weak users, no store → fail_no_data", estimates: [est("users", 2e6, "press_reported", "medium")], store: noStore, must: [/under 5×/] },
  { name: "product-scope MAU pass (lower bound)", estimates: [est("product_MAU", 3e6, "press_reported", "medium", `${Y}-02`, "Covers only: Bajaj Pay. Source says x")], store: noStore, must: [/for Bajaj Pay/, /lower bound/] },
  { name: "MTU pass (users + monthly transacting note)", estimates: [est("users", 7e7, "company_reported", "high", `${Y}-06`, "71M monthly transacting users")], store: noStore, must: [/MTU/, /subset of monthly actives/] },
  { name: "corroborated press MAU → high", estimates: [est("MAU", 4e6, "press_reported", "high", `${Y}-05`, "Upgraded to high: recent and corroborated by live store data (50M Play installs).")], store: store(5e7), must: [/upgraded to high/i] },
  { name: "matched DAU/MAU pair → stickiness", estimates: [est("MAU", 2e7, "company_reported", "high", `${Y}-03`), est("DAU", 4e6, "company_reported", "high", `${Y}-03`)], store: noStore, must: [/20M MAU/] },
  { name: "custom bar 5M, rankTopN 10", bar: 5e6, rankTopN: 10, estimates: [est("MAU", 6e6, "press_reported", "medium")], store: store(null, { best_rank: 8 }), must: [/top 10/] },
];

// [verdict, confidence, evidence_class, best_estimate_id, stickiness, reason] from upstream decide() (61fc825, before `why`).
const expected: [string, string | null, string, number | null, number | null, string][] = [
  ["pass", "high", "reported_activity", 1, null, `5M MAU (company reported, as of ${Y}-03). It clears the 1M bar.`],
  ["pass", "medium", "reported_activity", 2, null, `3M MAU (press reported, as of ${Y}-03). It clears the 1M bar.`],
  ["pass", "high", "reported_activity", 3, null, `3M MAU (press reported, as of ${Y}-03). It clears the 1M bar. Also ranked #12 in an India Finance chart (raises confidence).`],
  ["pass", "low", "reported_activity", 4, null, `8M MAU (company reported, as of ${Y - 2}-06) clears the 1M bar, but the figure is stale (as of ${Y - 2}-06); Play Store shows 10,000,000+ installs today. Also ranked #5 in an India Finance chart (raises confidence).`],
  ["pass", "low", "reported_activity", 5, null, `2M MAU (analytics estimate, as of ${Y}-03). It clears the 1M bar.`],
  ["needs_review", "low", "needs_review", 6, null, `2M MAU (press reported, as of n/a) would clear the 1M bar, but the figure is stale (as of an unknown date) and no current install base supports it.`],
  ["needs_review", "low", "needs_review", 7, null, `Reported 500K MAU (company reported, as of ${Y}-03) is below the 1M bar, but Play Store shows 100,000,000+ installs: check whether it covers the whole company.`],
  ["needs_review", "low", "needs_review", 8, null, `Reported 500K MAU (company reported, as of ${Y - 3}-03) is below the 1M bar, but the figure is stale (as of ${Y - 3}-03): check whether it covers the whole company today.`],
  ["fail_below_bar", "medium", "below_bar", 9, null, `500K MAU (press reported, as of ${Y}-03) is below the 1M bar.`],
  ["pass", "high", "reported_activity", 10, null, `5M DAU (company reported, as of ${Y}-03). MAU is at least DAU, so it clears the 1M bar.`],
  ["pass", "high", "reported_activity", 11, null, `5M DAU (press reported, as of ${Y}-03). MAU is at least DAU, so it clears the 1M bar. Also ranked #30 in an India Finance chart (raises confidence).`],
  ["pass", "low", "proxy_lead", 12, null, `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows 10,000,000+ installs. ≥ 1M MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass.`],
  ["pass", "medium", "proxy_lead", null, null, `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows 10,000,000+ installs. ≥ 1M MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass. Also ranked #60 in an India Finance chart (raises confidence).`],
  ["pass", "low", "proxy_lead", null, null, `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows 10,000,000+ installs. ≥ 1M MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass.`],
  ["pass", "medium", "proxy_lead", null, null, `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows 10,000,000+ installs and 80K App Store ratings. ≥ 1M MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass.`],
  ["pass", "medium", "proxy_lead", null, null, `Proxy lead: no reported MAU, DAU or MTU found. Play Store shows 10,000,000+ installs; 6M reported users (not monthly actives). ≥ 1M MAU rests on an unvalidated 10:1 installs-to-MAU assumption; this is not a reported-MAU pass.`],
  ["needs_review", "low", "needs_review", 14, null, `Play Store shows only 5,000,000+ installs. 20M reported users is not the same as monthly app users, so this needs a reported MAU or a human check.`],
  ["needs_review", "low", "needs_review", null, null, `Play Store shows 5,000,000+ installs: enough downloads, but too few to infer 1M monthly actives without a reported figure. Also ranked #3 in an India Finance chart (raises confidence).`],
  ["fail_below_bar", "medium", "below_bar", null, null, `Play Store shows only 500,000+ installs, below the 1M MAU bar even if every install were active.`],
  ["needs_review", "low", "needs_review", null, null, `Only an App Store app was found (500K ratings). iOS does not publish install counts, so scale cannot be judged without a reported figure.`],
  ["needs_review", "low", "needs_review", 15, null, `No app-store install data or MAU found; 10M reported customers suggests scale, but registered users are not monthly actives.`],
  ["fail_no_data", null, "no_data", null, null, `No public data found: no matched store app with usable figures and no sourced MAU/DAU/user figure.`],
  ["fail_no_data", null, "no_data", null, null, `No public data found: no matched store app with usable figures and no sourced MAU/DAU/user figure.`],
  ["pass", "medium", "reported_activity", 17, null, `Reported MAU for Bajaj Pay (lower bound for the company): 3M (press reported, as of ${Y}-02). It clears the 1M bar.`],
  ["pass", "high", "reported_activity", 18, null, `70M monthly transacting users (MTU, a subset of MAU; company reported, as of ${Y}-06). MAU is at least MTU, so it clears the 1M bar.`],
  ["pass", "high", "reported_activity", 19, null, `4M MAU (press reported, as of ${Y}-05). It clears the 1M bar.`],
  ["pass", "high", "reported_activity", 20, 0.2, `20M MAU (company reported, as of ${Y}-03). It clears the 1M bar.`],
  ["pass", "high", "reported_activity", 22, null, `6M MAU (press reported, as of ${Y}-03). It clears the 5M bar. Also ranked #8 in an India Finance chart (raises confidence).`],
];

console.log("\ndecide().why");
cases.forEach((c, i) => {
  const d = decide(c.bar ?? 1e6, c.estimates, c.store, c.rankTopN);
  const [verdict, confidence, evClass, bestId, stick, reason] = expected[i];
  check(`${c.name}: decision unchanged`, d.verdict === verdict && d.confidence === confidence && d.evidence_class === evClass && d.best_estimate_id === bestId && d.stickiness === stick && d.reason === reason, { verdict: d.verdict, confidence: d.confidence, evidence_class: d.evidence_class, reason: d.reason });
  check(`${c.name}: 2–5 bullets, each ≤ ${MAX_LEN} chars`, wellFormed(d.why), d.why);
  const missing = c.must.filter((re) => !d.why.some((w) => re.test(w)));
  check(`${c.name}: mentions ${c.must.map(String).join(", ")}`, missing.length === 0, d.why);
  const v = explainVerdict(c.bar ?? 1e6, c.estimates, c.store, c.rankTopN);
  check(`${c.name}: explainVerdict matches decide`, v.confidence === d.confidence && JSON.stringify(v.why) === JSON.stringify(d.why), v);
});

console.log("\nexplainEstimate()");
{
  const e = (o: Partial<Parameters<typeof explainEstimate>[0]>) =>
    explainEstimate({ metric: "MAU", proxy_type: "company_reported", confidence: "high", as_of: `${Y}-03`, ...o });
  const a = e({ source_title: "Q2 investor presentation" });
  check("company-reported → starts high, names source", wellFormed(a) && /start(s)? high/.test(a[0]) && a.some((x) => /investor presentation/.test(x)), a);
  const b = e({ confidence: "low", as_of: `FY ${Y - 3}-${String(Y - 2).slice(2)}` });
  check("old company figure → explains 2+ years rule", wellFormed(b) && b.some((x) => new RegExp(`Dated ${Y - 2}.*2\\+ years`).test(x)), b);
  const c = e({ proxy_type: "press_reported", confidence: "medium" });
  check("press-reported → starts medium", wellFormed(c) && /start(s)? medium/.test(c[0]), c);
  const d = e({ metric: "product_MAU", method_note: "Covers only: WhatsApp bot. Source says: \"2M users\"" });
  check("sub-product → names product, can't stand in for company", wellFormed(d) && d.some((x) => /WhatsApp bot.*whole company/.test(x)), d);
  const f = e({ metric: "installs", proxy_type: "install_band", confidence: "medium" });
  check("install_band → measured, cumulative downloads", wellFormed(f) && /Google Play install count/.test(f[0]) && f.some((x) => /cumulative downloads/.test(x)), f);
  for (const t of ["review_velocity", "ratings_volume", "chart_rank"]) {
    const r = e({ proxy_type: t, metric: t, confidence: "medium" });
    check(`${t} → fixed high bullets (measured store data)`, wellFormed(r) && /high/.test(r[0]), r);
  }
  const u = e({ metric: "customers" });
  check("customers → not monthly app users", wellFormed(u) && u.some((x) => /not monthly app users/.test(x)), u);
  const n = e({ as_of: null, proxy_type: "press_reported", confidence: "medium" });
  check("undated → says freshness can't be checked", wellFormed(n) && n.some((x) => /No date/.test(x)), n);
}

console.log("\nexplainContact()");
{
  const s = explainContact({ confidence: "medium", source_date: `${Y}-02`, source_type: "search", linkedin_url: "https://linkedin.com/in/x" });
  check("recent search contact → medium, LinkedIn noted", wellFormed(s) && s.some((x) => /recent, so medium/.test(x)) && s.some((x) => /LinkedIn/.test(x)), s);
  const o = explainContact({ confidence: "low", source_date: `${Y - 3}-05`, source_type: "search" });
  check("old search contact → low", wellFormed(o) && o.some((x) => /so low/.test(x)), o);
  const a = explainContact({ confidence: "medium", source_date: `${Y}-01-04`, source_type: "article", evidence: "Jane Doe, Chief Digital Officer, said the app..." });
  check("article contact → checked in article text, quotes evidence", wellFormed(a) && /news article/.test(a[0]) && a.some((x) => /^Quote:/.test(x)), a);
  const n = explainContact({ confidence: "low", source_date: null });
  check("undated contact → low", wellFormed(n) && n.some((x) => /no date/.test(x)), n);
}

console.log("\nexplainGrowth()");
{
  const p = explainGrowth({ year: Y + 1, metric: "MAU", confidence: "low", is_projection: true });
  check("projection → low, not sourced", wellFormed(p) && /projection/.test(p[0]), p);
  const w = explainGrowth({ year: Y - 2, metric: "installs_band", confidence: "low", is_projection: false, source_url: "https://web.archive.org/web/2023/x" });
  check("wayback band → archived, low", wellFormed(w) && /archived/.test(w[0]), w);
  const l = explainGrowth({ year: Y, metric: "installs_band", confidence: "medium", is_projection: false, source_url: "https://play.google.com/x" });
  check("live band → medium", wellFormed(l) && /live/.test(l[0]), l);
  const g = explainGrowth({ year: Y - 1, metric: "users", confidence: "medium", is_projection: false, source_url: "https://x" });
  check("sourced users point → medium, not MAU", wellFormed(g) && g.some((x) => /not monthly active/.test(x)), g);
}

console.log("\nCONFIDENCE_LEGEND");
for (const k of ["high", "medium", "low"] as const) check(`legend ${k}: 2–3 bullets`, CONFIDENCE_LEGEND[k].length >= 2 && CONFIDENCE_LEGEND[k].length <= 3 && CONFIDENCE_LEGEND[k].every((x) => x.length <= MAX_LEN), CONFIDENCE_LEGEND[k]);

console.log("\nSample bullets:");
for (const i of [3, 12, 16, 23, 25]) {
  const c = cases[i];
  const d = decide(c.bar ?? 1e6, c.estimates, c.store, c.rankTopN);
  console.log(`  ${c.name} → ${d.verdict} (${d.confidence})`);
  for (const w of d.why) console.log(`    - ${w}`);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exitCode = 1;
