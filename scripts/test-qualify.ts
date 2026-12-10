// Offline, table-driven checks of the pass/fail rule (decide) and the fit score (computeScore).
// No network, no database. Usage: npx tsx scripts/test-qualify.ts
import { decide, scaleRank, compareScale, type EstimateIn, type StoreIn, type Verdict, type Confidence } from "../src/lib/qualify";
import { computeScore, cagr, WEIGHTS, classifySignal, eventKeys, type ScoreInput } from "../src/lib/scoring";
import { cagrFromPoints } from "../src/lib/growth";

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

// ---------- Audit fixes (Dec 2026): evidence classes, product lower bounds, freshness, matched stickiness ----------
console.log("\naudit fixes");
const Y = new Date().getFullYear();
const E = (id: number, metric: string, value: number, as_of: string, extra: Partial<EstimateIn> = {}): EstimateIn => ({
  id, metric, value_numeric: value, proxy_type: "company_reported", confidence: "high", as_of, ...extra,
});
{
  const r = decide(BAR, [E(1, "product_MAU", 1.94e6, `${Y}-09`, { method_note: "Covers only: AU 0101. Source says: \"19.4 lac MAUs\"" })], store(1.05e7));
  check("fresh product MAU ≥ bar → pass / reported_activity, scope = product", r.verdict === "pass" && r.evidence_class === "reported_activity" && r.evidence_scope === "AU 0101" && /lower bound for the company/.test(r.reason) && r.best_estimate_id === 1, r);
}
{
  const r = decide(BAR, [E(1, "product_MAU", 4e5, `${Y}-09`, { method_note: "Covers only: Some Bot." })], store(5e5));
  check("product MAU < bar is ignored (installs decide: below_bar from installs, not from the product)", r.verdict === "fail_below_bar" && r.best_estimate_id !== 1, r);
  const r2 = decide(BAR, [E(1, "product_MAU", 4e5, `${Y}-09`, { method_note: "Covers only: Some Bot." })], store(5e7));
  check("product MAU < bar never fails a company with big installs (→ proxy_lead)", r2.verdict === "pass" && r2.evidence_class === "proxy_lead", r2);
}
{
  const r = decide(BAR, [
    E(1, "DAU", 1e6, "FY22"),
    E(2, "product_MAU", 1.13e7, `${Y}-03`, { method_note: "Covers only: Bajaj Pay. Source says…" }),
  ], store(2.1e8, { best_rank: 9 }));
  check("stale DAU (FY22) vs fresh product MAU → product wins, stale noted", r.best_estimate_id === 2 && r.evidence_class === "reported_activity" && r.evidence_scope === "Bajaj Pay" && /stale \(as of FY22\)/.test(r.reason), r);
}
{
  const r = decide(BAR, [E(1, "DAU", 3e6, "FY22")], store(2e8));
  check("stale-only DAU ≥ bar + big installs → reported_activity, low, says stale", r.verdict === "pass" && r.evidence_class === "reported_activity" && r.confidence === "low" && /stale \(as of FY22\)/.test(r.reason), r);
}
{
  const r = decide(BAR, [installEst()], store(7.7e8));
  check("installs-only → pass but proxy_lead, reason states the 10:1 assumption", r.verdict === "pass" && r.evidence_class === "proxy_lead" && /^Proxy lead:/.test(r.reason) && /unvalidated 10:1 installs-to-MAU assumption/.test(r.reason), r.reason);
}
{
  const r = decide(BAR, [E(1, "users", 8.5e7, `Q2 FY ${Y + 1}`, { method_note: 'Source says: "MONTHLY TRANSACTING USERS 8.5 Cr."' }), E(2, "users", 4.2e8, "Q2 FY 2024", { proxy_type: "press_reported" })], store(7.7e8));
  check("Paytm-style MTU → reported_activity, reason keeps the MTU definition", r.evidence_class === "reported_activity" && r.best_estimate_id === 1 && /monthly transacting users \(MTU, a subset of MAU/.test(r.reason), r.reason);
}
{
  const r = decide(BAR, [E(1, "DAU", 7.1e6, "2025-06", { source_url: "u1" }), E(2, "MAU", 1.3e7, `${Y}-10`)], noStore);
  check("mismatched-period DAU/MAU → no stickiness", r.stickiness === null && r.stickiness_pair === null, r.stickiness_pair);
  const r2 = decide(BAR, [E(1, "DAU", 7.1e6, "2025-06", { source_url: "u1" }), E(2, "MAU", 1.26e7, "2025-06", { source_url: "u2" }), E(3, "MAU", 1.3e7, `${Y}-10`)], noStore);
  check("same-period DAU/MAU → stickiness ≈ 56% with the pair stored", r2.stickiness != null && Math.abs(r2.stickiness - 7.1 / 12.6) < 1e-9 && r2.stickiness_pair?.mau_source === "u2" && r2.stickiness_pair?.scope === "company" && r2.best_estimate_id === 3, r2.stickiness_pair);
  const r3 = decide(BAR, [E(1, "DAU", 1e6, "Q1 FY 2026"), E(2, "MAU", 5e6, "Q2 FY 2026")], noStore);
  check("same year, different quarter → no stickiness", r3.stickiness === null, r3.stickiness_pair);
  const r4 = decide(BAR, [E(1, "DAU", 1e6, `${Y}-03`), E(2, "product_MAU", 5e6, `${Y}-03`, { method_note: "Covers only: X." })], noStore);
  check("company DAU vs product MAU (different scope) → no stickiness", r4.stickiness === null, r4.stickiness_pair);
}
{
  const rows = [
    { evidence_class: "no_data", value: null },
    { evidence_class: "proxy_lead", value: 7e8 },
    { evidence_class: "reported_activity", value: 2e6 },
    { evidence_class: "reported_activity", value: 5e7 },
    { evidence_class: "needs_review", value: 1e9 },
  ];
  const sorted = [...rows].sort(compareScale).map((r) => `${r.evidence_class}:${r.value}`);
  check("scaleRank groups reported < proxy < review < no_data, larger first within group",
    JSON.stringify(sorted) === JSON.stringify(["reported_activity:50000000", "reported_activity:2000000", "proxy_lead:700000000", "needs_review:1000000000", "no_data:null"]), sorted);
  check("scaleRank returns [group, value]", JSON.stringify(scaleRank({ evidence_class: "below_bar", value: "5" })) === "[3,5]", scaleRank({ evidence_class: "below_bar", value: "5" }));
}

// ---------- growth ----------
console.log("\ngrowth");
{
  const g = cagrFromPoints([
    { year: 2024, metric: "MAU", value_numeric: 1e7 },
    { year: 2026, metric: "MAU", value_numeric: 4e7 },
    { year: 2023, metric: "customers", value_numeric: 1 },
    { year: 2027, metric: "MAU", value_numeric: 9e9, is_projection: true },
  ]);
  check("CAGR uses same metric, actual endpoint years, reports interval (MAU 2024→2026 = 100%)", g.metric === "MAU" && g.from_year === 2024 && g.to_year === 2026 && near(g.cagr ?? 0, 1), g);
  const g2 = cagrFromPoints([{ year: 2025, metric: "MAU", value_numeric: 1e7 }, { year: 2025, metric: "MAU", value_numeric: 2e7 }, { year: 2023, metric: "users", value_numeric: 1e6 }]);
  check("never mixes metrics; needs ≥ 1 year between endpoints", g2.cagr === null, g2);
  const g3 = cagrFromPoints([{ year: 2024, metric: "MAU", value_numeric: 1e6, scope: "Product A" }, { year: 2026, metric: "MAU", value_numeric: 5e7 }]);
  check("never mixes scopes (product 2024 + company 2026 → no CAGR)", g3.cagr === null, g3);
}

// ---------- computeScore() ----------
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const base: ScoreInput = { bar: BAR, mau: null, play_min_installs: null, verdict_confidence: "high", cagr: null, articles: [], signals: [] };
const S = (over: Partial<ScoreInput>) => computeScore({ ...base, ...over });
function near(a: number, b: number) { return Math.abs(a - b) < 0.051; }

console.log("\ncomputeScore()");
check("weights add up to 100", Object.values(WEIGHTS).reduce((a, b) => a + b, 0) === 100, WEIGHTS);
check("no store_rank / contact parts", !("store_rank" in WEIGHTS) && !("contact" in WEIGHTS), WEIGHTS);
{
  const r = S({});
  check("empty input → total 0 and no negative parts", r.total === 0 && Object.values(r.parts).every((v) => v >= 0), r);
}
check("scale: MAU = bar, high → 10 (40% of 25)", near(S({ mau: 1e6 }).parts.scale, 10), S({ mau: 1e6 }).parts);
check("scale: MAU = 100× bar, high → 25 (cap)", near(S({ mau: 1e9 }).parts.scale, 25), S({ mau: 1e9 }).parts);
check("scale: MAU below bar → 0", S({ mau: 5e5 }).parts.scale === 0, S({ mau: 5e5 }).parts);
check("scale: 100M installs proxy, low conf → 14", near(S({ play_min_installs: 1e8, verdict_confidence: "low" }).parts.scale, 14), S({ play_min_installs: 1e8, verdict_confidence: "low" }).parts);
check("scale keeps its evidence id", JSON.stringify(S({ mau: 2e6, scale_evidence_id: 42 }).evidence.scale) === "[42]", S({ mau: 2e6, scale_evidence_id: 42 }).evidence);
check("growth: CAGR 25% → 7.5", near(S({ cagr: 0.25 }).parts.growth, 7.5), S({ cagr: 0.25 }).parts);
check("growth: CAGR 80% → 15 (cap)", near(S({ cagr: 0.8 }).parts.growth, 15), S({ cagr: 0.8 }).parts);
check("growth: negative CAGR → 0", S({ cagr: -0.1 }).parts.growth === 0, S({ cagr: -0.1 }).parts);
{
  const digital = Array.from({ length: 20 }, (_, i) => ({ id: i, topic: "digital", published_at: daysAgo(10 + i) }));
  check("intent: capped at 10 however many articles", near(S({ articles: digital }).parts.digital_intent, 10), S({ articles: digital }).parts);
  const other = Array.from({ length: 20 }, (_, i) => ({ topic: "funding", published_at: daysAgo(30 + i) }));
  check("intent: non-digital news volume → 0", S({ articles: other }).parts.digital_intent === 0, S({ articles: other }).parts);
}
{
  const pain = [{ id: 1, type: "cx_pain", summary: "Users complain support never answers", event_date: daysAgo(10), detected_at: daysAgo(1) }];
  check("why_now: one fresh high-relevance cx_pain → 40", near(S({ signals: pain }).parts.why_now, 40) && S({ signals: pain }).evidence.why_now[0] === 1, S({ signals: pain }));
  const funding = [{ id: 2, type: "funding", summary: "Raises Series C", event_date: daysAgo(10), detected_at: daysAgo(1) }];
  check("why_now: fresh funding (medium) → 16", near(S({ signals: funding }).parts.why_now, 16), S({ signals: funding }).parts);
  const branch = [{ id: 3, type: "expansion", summary: "Opens 50 new branches", event_date: daysAgo(10), detected_at: daysAgo(1) }];
  check("why_now: generic branch expansion (low) → 6", near(S({ signals: branch }).parts.why_now, 6), S({ signals: branch }).parts);
  const dup = [1, 2, 3].map((id) => ({ id, type: "app_launch", summary: "x", event_date: daysAgo(5), detected_at: daysAgo(1), event_key: "launch:card:2026-12" }));
  check("why_now: same event_key from 3 outlets counts once", near(S({ signals: dup }).parts.why_now, 16), S({ signals: dup }).parts);
  const old = [{ id: 4, type: "cx_pain", summary: "complaints", event_date: daysAgo(500), detected_at: daysAgo(400) }];
  const many = Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, type: "app_launch", summary: `launch ${i}`, event_date: daysAgo(5), detected_at: daysAgo(1), event_key: `k${i}` }));
  check("why_now: 10 medium launches can't max it out (→ 23.2)", near(S({ signals: many }).parts.why_now, 23.2), S({ signals: many }).parts);
  check("why_now: weighted by recency (old pain → 4)", near(S({ signals: old }).parts.why_now, 4), S({ signals: old }).parts);
}
{
  check("classify: CX hiring → high/support", JSON.stringify(classifySignal("other", "Bank is hiring 500 customer service executives")) === '{"relevance":"high","workflow":"support"}', classifySignal("other", "Bank is hiring 500 customer service executives"));
  check("classify: video KYC friction → high/onboarding_kyc", classifySignal("regulatory", "RBI flags video KYC failures").workflow === "onboarding_kyc" && classifySignal("regulatory", "RBI flags video KYC failures").relevance === "high", classifySignal("regulatory", "RBI flags video KYC failures"));
  check("classify: branch expansion → low", classifySignal("expansion", "Opens 100 branches in UP").relevance === "low", classifySignal("expansion", "Opens 100 branches in UP"));
  const k = eventKeys([
    { type: "app_launch", summary: "HDFC Bank , Times Internet and Mastercard launch India's first entertainment-led credit card", event_date: "2026-12-10" },
    { type: "app_launch", summary: "HDFC Bank Launches Pixel Times Credit Card, Movie Discounts And Up To 10X Rewards On Offer", event_date: "2026-12-10" },
    { type: "app_launch", summary: "HDFC Bank , Times Internet launch credit card with entertainment benefits | Company News", event_date: "2026-12-10" },
    { type: "app_launch", summary: "HDFC Bank rolled out Vyapar AI at Global Fintech Fest 2026", event_date: "2026-09-11" },
  ], "HDFC Bank");
  check("event_key: 3 outlets on one card launch share a key; a different launch does not", k[0] === k[1] && k[1] === k[2] && k[3] !== k[0], k);
}
{
  const max = S({
    mau: 1e9, cagr: 0.6, review_per_day: 500,
    articles: Array.from({ length: 10 }, () => ({ topic: "digital", published_at: daysAgo(5) })),
    signals: [{ type: "cx_pain", summary: "support complaints", event_date: daysAgo(5), detected_at: daysAgo(1) }],
  });
  check("everything maxed → total 100", max.total === 100, max);
}
{
  const e = (v: number) => S({ review_per_day: v }).parts.engagement;
  check("engagement: 0/day → 0, 200/day → 10", e(0) === 0 && Math.abs(e(200) - 10) < 0.1 && e(20) > 5 && e(20) < 6.5, [e(0), e(20), e(200)]);
}
check("cagr(): 1 → 8 over 3 years = 100%", near(cagr(1, 8, 3) ?? -1, 1), cagr(1, 8, 3));
check("cagr(): zero start → null", cagr(0, 8, 3) === null, cagr(0, 8, 3));
{
  const d = decide(1e6, [{ id: 9, metric: "customers", value_numeric: 9.4e7, proxy_type: "company_reported", confidence: "high", as_of: "FY25" }],
    { play_min_installs: 5e6, play_band: "5,000,000+", ios_ratings: 1000, best_rank: null });
  check("94M customers + 5M installs → needs_review (customers ≠ app users)", d.verdict === "needs_review" && d.evidence_class === "needs_review", d.verdict);
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}: ${passed} passed, ${failed} failed.\n`);
if (failed > 0) process.exitCode = 1;
