// Offline, table-driven checks of the pass/fail rule (decide) and the fit score (computeScore).
// No network, no database. Usage: npx tsx scripts/test-qualify.ts
import { decide, type EstimateIn, type StoreIn, type Verdict, type Confidence } from "../src/lib/qualify";
import { computeScore, cagr, WEIGHTS, type ScoreInput } from "../src/lib/scoring";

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

const BAR = 1_000_000;
const noStore: StoreIn = { play_min_installs: null, play_band: null, ios_ratings: null, best_rank: null };
const store = (installs: number | null, extra: Partial<StoreIn> = {}): StoreIn => ({
  ...noStore,
  play_min_installs: installs,
  play_band: installs == null ? null : `${installs.toLocaleString("en-US")}+`,
  ...extra,
});
let nextId = 1;
const est = (metric: string, value: number, proxy_type: string, confidence: Confidence): EstimateIn => ({
  id: nextId++,
  metric,
  value_numeric: value,
  proxy_type,
  confidence,
  as_of: "2026-03",
});
const installEst = (): EstimateIn => ({ ...est("installs", 0, "install_band", "low"), value_numeric: null });

// ---------- decide() ----------
type DecideCase = {
  name: string;
  estimates: EstimateIn[];
  store: StoreIn;
  bar?: number;
  verdict: Verdict;
  confidence?: Confidence | null;
};

const decideCases: DecideCase[] = [
  { name: "company-reported MAU above bar → pass (high)", estimates: [est("MAU", 5e6, "company_reported", "high")], store: noStore, verdict: "pass", confidence: "high" },
  { name: "press-reported MAU below bar → fail_below_bar", estimates: [est("MAU", 4e5, "press_reported", "medium")], store: noStore, verdict: "fail_below_bar", confidence: "medium" },
  { name: "MAU exactly at bar → pass", estimates: [est("MAU", 1e6, "press_reported", "medium")], store: noStore, verdict: "pass", confidence: "medium" },
  { name: "press MAU (medium) + top-100 rank → pass, confidence bumped to high", estimates: [est("MAU", 3e6, "press_reported", "medium")], store: store(null, { best_rank: 12 }), verdict: "pass", confidence: "high" },
  { name: "small reported MAU next to a huge install base → needs_review (figure may be partial or old)", estimates: [est("MAU", 5e5, "company_reported", "high")], store: store(1e8), verdict: "needs_review", confidence: "low" },
  { name: "small reported MAU, small install base → fail_below_bar", estimates: [est("MAU", 5e5, "company_reported", "high")], store: store(5e5), verdict: "fail_below_bar" },
  { name: "higher-confidence MAU chosen over lower-confidence one", estimates: [est("MAU", 5e5, "press_reported", "low"), est("MAU", 2e6, "company_reported", "high")], store: noStore, verdict: "pass", confidence: "high" },
  { name: "custom bar 5M: 3M MAU → fail_below_bar", bar: 5e6, estimates: [est("MAU", 3e6, "company_reported", "high")], store: noStore, verdict: "fail_below_bar" },
  { name: "10M+ installs, no other proxy → pass (low)", estimates: [installEst()], store: store(1e7), verdict: "pass", confidence: "low" },
  { name: "10M+ installs + top-100 rank → pass (medium)", estimates: [], store: store(1e7, { best_rank: 60 }), verdict: "pass", confidence: "medium" },
  { name: "10M+ installs + rank outside top 100 → pass (low)", estimates: [], store: store(1e7, { best_rank: 150 }), verdict: "pass", confidence: "low" },
  { name: "10M+ installs + ≥50K iOS ratings → pass (medium)", estimates: [], store: store(1e7, { ios_ratings: 80_000 }), verdict: "pass", confidence: "medium" },
  { name: "10M+ installs + 5×-bar reported users → pass (medium)", estimates: [est("users", 6e6, "press_reported", "medium")], store: store(1e7), verdict: "pass", confidence: "medium" },
  { name: "5M installs (1×–10× bar) → needs_review", estimates: [], store: store(5e6), verdict: "needs_review", confidence: "low" },
  { name: "1M installs (exactly 1× bar) → needs_review", estimates: [], store: store(1e6), verdict: "needs_review" },
  { name: "5M installs + top-10 rank → still needs_review (rank never passes)", estimates: [], store: store(5e6, { best_rank: 3 }), verdict: "needs_review" },
  { name: "500K installs → fail_below_bar (medium)", estimates: [], store: store(5e5), verdict: "fail_below_bar", confidence: "medium" },
  { name: "500K installs + #1 rank → still fail_below_bar", estimates: [], store: store(5e5, { best_rank: 1 }), verdict: "fail_below_bar" },
  { name: "no data at all → fail_no_data", estimates: [], store: noStore, verdict: "fail_no_data", confidence: null },
  { name: "rank alone (#1), no installs, no estimates → fail_no_data", estimates: [], store: store(null, { best_rank: 1 }), verdict: "fail_no_data" },
  { name: "no store data, 10M reported users → needs_review", estimates: [est("customers", 1e7, "company_reported", "high")], store: noStore, verdict: "needs_review" },
  { name: "no store data, 2M reported users (<5× bar) → fail_no_data", estimates: [est("users", 2e6, "press_reported", "medium")], store: noStore, verdict: "fail_no_data" },
];

console.log("\ndecide()");
for (const c of decideCases) {
  const r = decide(c.bar ?? BAR, c.estimates, c.store);
  const ok =
    r.verdict === c.verdict &&
    (c.confidence === undefined || r.confidence === c.confidence) &&
    r.reason.trim().length > 0;
  check(c.name, ok, { verdict: r.verdict, confidence: r.confidence });
}

{
  const ie = installEst();
  const r = decide(BAR, [ie], store(5e7));
  check("install-band pass points best_estimate_id at the install_band estimate", r.best_estimate_id === ie.id, r.best_estimate_id);
  const r2 = decide(BAR, [est("MAU", 1e7, "company_reported", "high"), est("DAU", 3e6, "company_reported", "high")], noStore);
  check("DAU/MAU stickiness computed when both are sourced (0.3)", r2.stickiness != null && Math.abs(r2.stickiness - 0.3) < 1e-9, r2.stickiness);
  const r3 = decide(BAR, [], noStore);
  check("fail_no_data reason says no public data found", /no public data found/i.test(r3.reason), r3.reason);
  const r4 = decide(BAR, [], store(2e7, { best_rank: 40 }));
  check("rank is mentioned in the reason when it boosts confidence", /#40/.test(r4.reason), r4.reason);
}

// ---------- computeScore() ----------
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const base: ScoreInput = {
  bar: BAR,
  mau: null,
  play_min_installs: null,
  verdict_confidence: "high",
  cagr: null,
  articles: [],
  signals: [],
  best_rank: null,
  contacts: 0,
};
const S = (over: Partial<ScoreInput>) => computeScore({ ...base, ...over });
const near = (a: number, b: number) => Math.abs(a - b) < 0.051;

console.log("\ncomputeScore()");
check("weights add up to 100", Object.values(WEIGHTS).reduce((a, b) => a + b, 0) === 100, WEIGHTS);
{
  const r = S({});
  check("empty input → total 0 and no negative parts", r.total === 0 && Object.values(r.parts).every((v) => v >= 0), r);
}
check("scale: MAU = bar, high → 10 (40% of 25)", near(S({ mau: 1e6 }).parts.scale, 10), S({ mau: 1e6 }).parts);
check("scale: MAU = 10× bar, high → 20", near(S({ mau: 1e7 }).parts.scale, 20), S({ mau: 1e7 }).parts);
check("scale: MAU = 100× bar, high → 25 (cap)", near(S({ mau: 1e9 }).parts.scale, 25), S({ mau: 1e9 }).parts);
check("scale: MAU = 100× bar, medium → 21.25", near(S({ mau: 1e8, verdict_confidence: "medium" }).parts.scale, 21.3), S({ mau: 1e8, verdict_confidence: "medium" }).parts);
check("scale: MAU below bar → 0", S({ mau: 5e5 }).parts.scale === 0, S({ mau: 5e5 }).parts);
check("scale: 100M installs, low conf → 14 (installs/10 vs bar)", near(S({ play_min_installs: 1e8, verdict_confidence: "low" }).parts.scale, 14), S({ play_min_installs: 1e8, verdict_confidence: "low" }).parts);
check("scale: 5M installs (needs_review band) → 0", S({ play_min_installs: 5e6 }).parts.scale === 0, S({ play_min_installs: 5e6 }).parts);
check("growth: CAGR 25% → 10", near(S({ cagr: 0.25 }).parts.growth, 10), S({ cagr: 0.25 }).parts);
check("growth: CAGR 80% → 20 (cap)", near(S({ cagr: 0.8 }).parts.growth, 20), S({ cagr: 0.8 }).parts);
check("growth: negative CAGR → 0", S({ cagr: -0.1 }).parts.growth === 0, S({ cagr: -0.1 }).parts);
check("growth: no CAGR → 0", S({ cagr: null }).parts.growth === 0, S({}).parts);
{
  const digital = Array.from({ length: 8 }, (_, i) => ({ topic: "digital", published_at: daysAgo(10 + i) }));
  check("intent: 8 recent digital articles → 20", near(S({ articles: digital }).parts.digital_intent, 20), S({ articles: digital }).parts);
  const other = Array.from({ length: 4 }, (_, i) => ({ topic: "funding", published_at: daysAgo(30 + i) }));
  check("intent: 4 recent non-digital articles → 5", near(S({ articles: other }).parts.digital_intent, 5), S({ articles: other }).parts);
  const old = Array.from({ length: 8 }, () => ({ topic: "digital", published_at: daysAgo(720) }));
  check("intent: articles older than 12 months → 0", S({ articles: old }).parts.digital_intent === 0, S({ articles: old }).parts);
}
{
  const fresh = [{ type: "funding", event_date: daysAgo(20), detected_at: daysAgo(1) }];
  check("signal: funding 20 days ago → 15", near(S({ signals: fresh }).parts.buying_signal, 15), S({ signals: fresh }).parts);
  const stale = [{ type: "funding", event_date: daysAgo(240), detected_at: daysAgo(1) }];
  check("signal: funding 8 months ago → 6", near(S({ signals: stale }).parts.buying_signal, 6), S({ signals: stale }).parts);
  const weak = [{ type: "other", event_date: daysAgo(10), detected_at: daysAgo(1) }];
  check("signal: one recent 'other' signal → 6", near(S({ signals: weak }).parts.buying_signal, 6), S({ signals: weak }).parts);
}
check("rank: #5 → 5", S({ best_rank: 5 }).parts.store_rank === 5, S({ best_rank: 5 }).parts);
check("rank: #30 → 3.5", near(S({ best_rank: 30 }).parts.store_rank, 3.5), S({ best_rank: 30 }).parts);
check("rank: #80 → 2", near(S({ best_rank: 80 }).parts.store_rank, 2), S({ best_rank: 80 }).parts);
check("rank: #150 → 0", S({ best_rank: 150 }).parts.store_rank === 0, S({ best_rank: 150 }).parts);
check("contact: one sourced contact → 5", S({ contacts: 1 }).parts.contact === 5, S({ contacts: 1 }).parts);
{
  const max = S({
    mau: 1e9,
    cagr: 0.6,
    review_per_day: 500,
    articles: Array.from({ length: 10 }, () => ({ topic: "digital", published_at: daysAgo(5) })),
    signals: [{ type: "funding", event_date: daysAgo(5), detected_at: daysAgo(1) }],
    best_rank: 1,
    contacts: 2,
  });
  check("everything maxed → total 100", max.total === 100, max);
}
check("cagr(): 1 → 8 over 3 years = 100%", near(cagr(1, 8, 3) ?? -1, 1), cagr(1, 8, 3));
check("cagr(): zero start → null", cagr(0, 8, 3) === null, cagr(0, 8, 3));

// ---------- Spec gaps (observed behaviour, reported but not counted as failures) ----------
console.log("\nObserved behaviour worth a human look (not counted):");
{
  const ios = decide(BAR, [], store(null, { ios_ratings: 500_000 }));
  console.log(`  iOS-only app with 500K ratings, no Play app → ${ios.verdict} ("${ios.reason}")`);
  const dau = decide(BAR, [est("DAU", 5e6, "company_reported", "high")], noStore);
  console.log(`  5M sourced DAU but no MAU and no store data → ${dau.verdict}`);
  const nr = decide(BAR, [est("users", 2e7, "company_reported", "high")], store(5e6));
  console.log(`  5M installs + 20M reported users → ${nr.verdict} (spec: needs_review "unless another proxy supports it")`);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}: ${passed} passed, ${failed} failed.\n`);

// Tightened rule (Dec 2026): customers / registered users never qualify a company on their own.
{
  const d = decide(1e6, [{ id: 9, metric: "customers", value_numeric: 9.4e7, proxy_type: "company_reported", confidence: "high", as_of: "FY25" }],
    { play_min_installs: 5e6, play_band: "5,000,000+", ios_ratings: 1000, best_rank: null });
  console.log(d.verdict === "needs_review" ? "  ok    94M customers + 5M installs → needs_review (customers ≠ app users)" : `  FAIL  customers-only rule (got ${d.verdict})`);
  if (d.verdict !== "needs_review") process.exitCode = 1;
}
{
  const base: ScoreInput = { bar: 1e6, mau: null, play_min_installs: null, verdict_confidence: null, cagr: null, articles: [], signals: [], best_rank: null, contacts: 0 };
  const e = (v: number) => computeScore({ ...base, review_per_day: v }).parts.engagement;
  const ok = e(0) === 0 && Math.abs(e(200) - 10) < 0.1 && e(20) > 5 && e(20) < 6.5 && e(1) > 1 && e(1) < 1.6;
  console.log(ok ? "  ok    engagement: 0/day → 0, 1/day ≈ 1.3, 20/day ≈ 5.7, 200/day → 10" : `  FAIL  engagement curve ${e(0)} ${e(1)} ${e(20)} ${e(200)}`);
  if (!ok) process.exitCode = 1;
}

if (failed > 0) process.exitCode = 1;
