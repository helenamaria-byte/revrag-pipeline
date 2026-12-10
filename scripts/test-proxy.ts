// Offline, table-driven checks of the modeled MAU / DAU proxy (src/lib/proxy.ts).
// No network, no database. Usage: npx tsx scripts/test-proxy.ts
import { buildCalibration, modelScale, defaultRatio, defaultStickiness, IOS_UPLIFT, type ProxyInput, type ModeledScale } from "../src/lib/proxy";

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
const near = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= Math.abs(b) * tol;
const YEAR = 2026;

let nextId = 1;
const row = (p: Partial<ProxyInput> = {}): ProxyInput => ({
  company_id: nextId++,
  segment: "bank",
  reported_mau: null,
  reported_mau_conf: null,
  reported_mau_year: 0,
  reported_dau: null,
  reported_dau_conf: null,
  reported_dau_year: 0,
  registered_users: null,
  play_installs: null,
  downloads_per_month: null,
  review_per_day: null,
  ios_ratings: null,
  best_rank: null,
  ...p,
});
// An anchor whose signals imply exact ratios: installs 0.2, reviews 20K/day, iOS 100/rating, DAU/MAU 0.1.
const anchor = (mau: number, segment = "bank", p: Partial<ProxyInput> = {}) =>
  row({
    segment, reported_mau: mau, reported_mau_conf: "high", reported_mau_year: 2025,
    reported_dau: mau * 0.1, reported_dau_conf: "medium", reported_dau_year: 2025,
    play_installs: mau / 0.2, review_per_day: mau / 20_000, ios_ratings: mau / 100, ...p,
  });
const show = (m: ModeledScale) => ({ mau: m.mau, dau: m.dau, conf: m.confidence, mauConf: m.mau_confidence, dauConf: m.dau_confidence, methods: m.methods.map((x) => [x.method, x.basis, x.anchors]), why: m.why });

// ---------- calibration ----------
const anchors = [anchor(4e6), anchor(8e6), anchor(2e7), anchor(1e7, "payments"), anchor(3e6, "insurance")];
const cal = buildCalibration(anchors, { year: YEAR });
check("5 anchors found", cal.anchors.length === 5, cal.anchors.length);
check("stale (2022), low-confidence and undated MAU are not anchors",
  buildCalibration([
    anchor(5e6, "bank", { reported_mau_year: 2022 }),
    anchor(5e6, "bank", { reported_mau_conf: "low" }),
    anchor(5e6, "bank", { reported_mau_year: 0 }),
  ], { year: YEAR }).anchors.length === 0, null);
check("absurd installs ratio (MAU 10× installs) excluded",
  buildCalibration([anchor(5e6, "bank", { play_installs: 5e5 })], { year: YEAR }).ratios.installs.length === 0, null);

// ---------- calibrated, 3 methods agree → high ----------
{
  const m = modelScale(row({ play_installs: 5e7, review_per_day: 500, ios_ratings: 1e5 }), cal);
  check("bank, 3 signals: installs calibrated on 3 bank anchors (segment)", m.methods.find((x) => x.method === "installs")?.basis === "segment" && m.methods[0].anchors === 3, show(m));
  check("bank, 3 signals: MAU ≈ 10M (all ratios agree)", near(m.mau!.value, 1e7), show(m));
  check("bank, 3 signals: confidence high", m.confidence === "high", show(m));
  check("bank, 3 signals: DAU = MAU × 10% calibrated stickiness", near(m.dau!.value, 1e6) && m.stickiness.basis === "segment", show(m));
  check("bank, 3 signals: not marked reported", !m.reported.mau && !m.reported.dau, m.reported);
  check("bank, 3 signals: above 1M bar", m.above_bar === true, m.above_bar);
  check("why[] has 3–6 bullets and mentions agreement", m.why.length >= 3 && m.why.length <= 6 && m.why.some((w) => /agree within 1\.0×/.test(w)), m.why);
  check("range contains point", m.mau!.low <= m.mau!.value && m.mau!.value <= m.mau!.high, m.mau);
}
// ---------- other segment, falls back to all segments ----------
{
  const m = modelScale(row({ segment: "nbfc_lending", play_installs: 1e7 }), cal);
  check("nbfc (no segment anchors): basis all_segments with 5 anchors", m.methods[0].basis === "all_segments" && m.methods[0].anchors === 5, show(m));
  check("single method on 5 anchors → medium", m.confidence === "medium", show(m));
  check("single method mentions 'nothing to cross-check'", m.why.some((w) => /Only one signal/.test(w)), m.why);
}
// ---------- uncalibrated defaults ----------
{
  const empty = buildCalibration([], { year: YEAR });
  const m = modelScale(row({ segment: "insurance", play_installs: 1e7 }), empty);
  const expect = 1e7 * defaultRatio("installs", "insurance") * IOS_UPLIFT;
  check("default insurance installs ratio 0.05 × iOS uplift", near(m.mau!.value, expect), show(m));
  check("default range ×0.6–×1.6", near(m.mau!.low, expect * 0.6) && near(m.mau!.high, expect * 1.6), m.mau);
  check("single default method → low", m.confidence === "low", show(m));
  check("default stickiness for insurance", near(m.stickiness.value, defaultStickiness("insurance")) && m.stickiness.basis === "default", m.stickiness);
  check("why[] mentions default ratios", m.why.some((w) => /default ratio/.test(w)), m.why);
  check("500K modeled MAU vs 1M bar → below", m.above_bar === false, m.above_bar);

  const r = modelScale(row({ segment: "insurance", play_installs: 1e7, best_rank: 40 }), empty);
  check("top-100 chart rank never raises modeled confidence (stays low, size unchanged)", r.confidence === "low" && r.mau_confidence === "low" && near(r.mau!.value, m.mau!.value), show(r));
  check("rank mentioned as context only in why[]", r.why.some((w) => /#40/.test(w) && /context only/.test(w) && /never raises/.test(w)), r.why);
  check("no why[] bullet says rank raised confidence", !r.why.some((w) => /Raised to medium/.test(w)), r.why);

  const two = modelScale(row({ segment: "payments", play_installs: 1e7, registered_users: 1e7 }), empty);
  check("2 default methods within 3× → medium", two.methods.length === 2 && two.confidence === "medium", show(two));
  const far = modelScale(row({ segment: "payments", play_installs: 1e8, ios_ratings: 1000 }), empty);
  check("2 methods spread > 3× → low", far.confidence === "low" && far.why.some((w) => /spread .*× apart/.test(w)), show(far));
  const capped = modelScale(row({ segment: "payments", play_installs: 1e8, registered_users: 5e6 }), empty);
  check("modeled MAU capped at registered users", capped.mau!.value <= 5e6 && capped.mau!.high <= 5e6, show(capped));
}
// ---------- 3 methods but one uncalibrated → not high ----------
{
  const m = modelScale(row({ play_installs: 5e7, review_per_day: 500, ios_ratings: 1e5, downloads_per_month: 1e6 }), cal);
  check("4 methods, downloads uncalibrated → medium, not high", m.methods.length === 4 && m.confidence === "medium", show(m));
}
// ---------- both reported ----------
{
  const a = anchors[0];
  const m = modelScale(a, cal);
  check("both reported: values as-is, low = high", m.mau!.value === 4e6 && m.mau!.low === 4e6 && m.dau!.value === 4e5, show(m));
  check("both reported: flags set, stickiness basis company", m.reported.mau && m.reported.dau && m.stickiness.basis === "company", m);
  check("both reported: methods still returned as cross-check", m.methods.length === 3, show(m));
  check("both reported: own figures excluded from calibration (leave-one-out → 2 bank anchors → all_segments)",
    m.methods.every((x) => x.basis === "all_segments" && x.anchors === 4), show(m));
  check("both reported: MAU / DAU confidence each from its own source (high / medium); confidence = MAU's", m.mau_confidence === "high" && m.dau_confidence === "medium" && m.confidence === "high", show(m));
}
// ---------- only MAU reported ----------
{
  const m = modelScale(row({ reported_mau: 5e6, reported_mau_conf: "high", reported_mau_year: 2026 }), cal);
  check("only MAU: MAU as-is, DAU = MAU × stickiness", m.mau!.value === 5e6 && near(m.dau!.value, 5e5) && m.reported.mau && !m.reported.dau, show(m));
  check("only MAU: MAU confidence = its source (high)", m.confidence === "high" && m.mau_confidence === "high", show(m));
  check("only MAU, calibrated stickiness: DAU confidence capped at medium", m.dau_confidence === "medium", show(m));
  const d = modelScale(row({ segment: "insurance", reported_mau: 5e6, reported_mau_conf: "high", reported_mau_year: 2026 }), buildCalibration([], { year: YEAR }));
  check("only MAU, default stickiness: MAU high, DAU low (Navi-like)", d.mau_confidence === "high" && d.dau_confidence === "low", show(d));
  check("only MAU: why[] states MAU and DAU confidence separately", d.why.some((w) => /MAU confidence high/.test(w) && /DAU confidence low/.test(w) && /uncalibrated default/.test(w)), d.why);
}
// ---------- only DAU reported ----------
{
  const m = modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2026, play_installs: 5e7 }), cal);
  check("only DAU: MAU = DAU / stickiness = 10M", near(m.mau!.value, 1e7) && m.dau!.value === 1e6, show(m));
  check("only DAU: MAU ≥ DAU across range", m.mau!.low >= 1e6, m.mau);
  check("only DAU: flags", !m.reported.mau && m.reported.dau, m.reported);
  const d = modelScale(row({ segment: "insurance", reported_dau: 1e6, reported_dau_conf: "high" }), buildCalibration([], { year: YEAR }));
  check("only DAU with default stickiness → MAU low, DAU keeps its source (high)", d.confidence === "low" && d.dau_confidence === "high" && near(d.mau!.value, 1e6 / 0.05), show(d));
}
// ---------- audit rules: rank never raises; >3× disagreement → low; default stickiness → DAU low (Paytm) ----------
{
  // Paytm-like: 4 calibrated methods spread ~3.4× apart, #1 chart rank, payments default stickiness
  const cal7 = buildCalibration([anchor(4e6), anchor(8e6), anchor(2e7), anchor(1e7, "payments"), anchor(3e6, "insurance"), anchor(5e6, "amc"), anchor(6e6, "neobank")].map((a) => ({ ...a, reported_dau: null })), { year: YEAR });
  // installs → 160M, reviews → 40M, iOS → 160M: 4× apart
  const paytm = modelScale(row({ segment: "payments", play_installs: 8e8, review_per_day: 2000, ios_ratings: 1.6e6, best_rank: 1 }), cal7);
  const pts = paytm.methods.map((x) => x.mau.value);
  const spread = Math.max(...pts) / Math.min(...pts);
  check("paytm-like: methods spread > 3×", spread > 3, { spread, methods: show(paytm).methods });
  check("paytm-like: MAU confidence low despite #1 rank", paytm.mau_confidence === "low" && paytm.confidence === "low", show(paytm));
  check("paytm-like: stickiness is the payments default (35%)", paytm.stickiness.basis === "default" && near(paytm.stickiness.value, defaultStickiness("payments")), paytm.stickiness);
  check("paytm-like: DAU confidence low", paytm.dau_confidence === "low", show(paytm));
  check("paytm-like: why[] says >3× disagreement → low", paytm.why.some((w) => /MAU confidence low: signals spread .*× apart/.test(w)), paytm.why);
  check("paytm-like: why[] gives DAU confidence separately", paytm.why.some((w) => /DAU confidence low: derived with an uncalibrated default stickiness/.test(w)), paytm.why);
  check("paytm-like: rank kept as context", paytm.why.some((w) => /#1 in an India Finance chart: context only/.test(w)), paytm.why);

  // >3× apart → low even when every ratio is calibrated on ≥5 anchors and there are 4 signals
  const far = modelScale(row({ play_installs: 5e7, review_per_day: 5000, ios_ratings: 1e5, registered_users: 1e8 }), cal);
  const fp = far.methods.map((x) => x.mau.value);
  check(">3× apart with 4 calibrated signals → low", Math.max(...fp) / Math.min(...fp) > 3 && far.confidence === "low", show(far));

  // calibrated stickiness: DAU of a high-confidence modeled MAU is at most medium
  const hi = modelScale(row({ play_installs: 5e7, review_per_day: 500, ios_ratings: 1e5 }), cal);
  check("calibrated stickiness: MAU high, DAU at most medium", hi.mau_confidence === "high" && hi.dau_confidence === "medium", show(hi));
  // single default method: DAU never above MAU's confidence
  const lo = modelScale(row({ segment: "nbfc_lending", play_installs: 1e7 }), cal);
  check("DAU confidence never above MAU confidence", lo.mau_confidence === "medium" && lo.dau_confidence === "medium", show(lo));
}
// ---------- no data ----------
{
  const m = modelScale(row(), cal);
  check("no data → mau/dau/confidence/above_bar null", m.mau === null && m.dau === null && m.confidence === null && m.mau_confidence === null && m.dau_confidence === null && m.above_bar === null && m.methods.length === 0, m);
  check("no data → why[] explains", m.why.length >= 1, m.why);
}
// ---------- straddling the bar ----------
{
  const m = modelScale(row({ segment: "insurance", play_installs: 2e7 }), buildCalibration([], { year: YEAR }));
  check("range straddling the bar is called out", m.why.some((w) => /straddles/.test(w)), show(m));
}

// ---------- stale reported figures don't anchor the model (Bajaj Finserv, FY22 DAU) ----------
{
  // DAU 1M "FY22" (company-reported, but 4 years old) + live store signals
  const bajaj = row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2022, play_installs: 5e7, review_per_day: 500, ios_ratings: 1e5 });
  const m = modelScale(bajaj, cal);
  check("stale DAU: not marked reported, not driving the model", !m.reported.dau && !m.reported.mau, m.reported);
  check("stale DAU: MAU modeled from signals (≈10M), not DAU ÷ stickiness", near(m.mau!.value, 1e7) && m.methods.length === 3, show(m));
  check("stale DAU: DAU modeled = MAU × stickiness (not the old 1M as-is)", m.dau!.low !== m.dau!.high && near(m.dau!.value, 1e6), m.dau);
  check("stale DAU: listed in stale_reported", m.stale_reported?.length === 1 && m.stale_reported[0].metric === "DAU" && m.stale_reported[0].year === 2022, m.stale_reported);
  check("stale DAU: why[] mentions it as context", m.why.some((w) => /A 2022 DAU of 1M exists but is too old/.test(w)), m.why);
  check("stale DAU: first bullet says no CURRENT company-wide figure", /no current company-wide/.test(m.why[0]), m.why);
  check("stale DAU: calibrated confidence still high", m.confidence === "high", m.confidence);

  // 2023 is also 3+ years old; 2024 is not
  check("DAU from 2023 is stale", !modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2023, play_installs: 5e7 }), cal).reported.dau, null);
  check("DAU from 2024 is still used", modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2024, play_installs: 5e7 }), cal).reported.dau, null);
  check("undated DAU is still used (age can't be judged)", modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", play_installs: 5e7 }), cal).reported.dau, null);

  // stale MAU + fresh DAU → DAU path; the stale MAU doesn't drive stickiness either
  const mixed = modelScale(row({ reported_mau: 3e6, reported_mau_conf: "high", reported_mau_year: 2021, reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2026, play_installs: 5e7 }), cal);
  check("stale MAU + fresh DAU: MAU modeled from DAU ÷ calibrated stickiness (≈10M)", !mixed.reported.mau && mixed.reported.dau && near(mixed.mau!.value, 1e7) && mixed.stickiness.basis !== "company", show(mixed));
  check("stale MAU + fresh DAU: why[] mentions the 2021 MAU", mixed.why.some((w) => /A 2021 MAU of 3M exists but is too old/.test(w)), mixed.why);

  // nothing current at all: the stale figure is still shown, but at low confidence
  const only = modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2022 }), cal);
  check("stale DAU with no signals: still shown, MAU and DAU confidence low", only.reported.dau && only.dau!.value === 1e6 && only.confidence === "low" && only.dau_confidence === "low", show(only));
  check("stale DAU with no signals: why[] explains the 3+ year age", only.why.some((w) => /3\+ years old/.test(w)), only.why);
}
// ---------- product-scope MAU is a lower bound ----------
{
  const empty = buildCalibration([], { year: YEAR });
  // modeled ≈ 525K (insurance default), product reports 2M → raise to 2M
  const m = modelScale(row({ segment: "insurance", play_installs: 1e7, product_mau: 2e6, product_mau_conf: "medium", product_mau_year: 2026, product_mau_label: "Bajaj Pay" }), empty);
  check("product floor: modeled MAU raised to ≥ product MAU (point and low)", m.mau!.value >= 2e6 && m.mau!.low >= 2e6 && m.mau!.high >= m.mau!.value, show(m));
  check("product floor: DAU follows the raised MAU", near(m.dau!.value, 2e6 * defaultStickiness("insurance")), m.dau);
  check("product floor: flagged as clamped", m.product_floor?.clamped === true && m.product_floor.label === "Bajaj Pay", m.product_floor);
  check("product floor: why[] names the product as a lower bound", m.why.some((w) => /Bajaj Pay alone reports 2M MAU \(2026\), a lower bound/.test(w) && /raised/.test(w)), m.why);
  check("product floor: still not a reported company figure", !m.reported.mau, m.reported);

  // already above the floor → unchanged, still mentioned
  const big = modelScale(row({ segment: "insurance", play_installs: 1e8, product_mau: 1e6, product_mau_conf: "high", product_mau_year: 2025 }), empty);
  check("product floor below estimate: no change, mentioned", big.product_floor?.clamped === false && near(big.mau!.value, 1e8 * 0.05 * IOS_UPLIFT) && big.why.some((w) => /already above it/.test(w)), show(big));

  // low-confidence product figure: mentioned, not clamped
  const weak = modelScale(row({ segment: "insurance", play_installs: 1e7, product_mau: 2e6, product_mau_conf: "low", product_mau_year: 2026 }), empty);
  check("low-confidence product MAU: not used to raise", weak.mau!.value < 2e6 && weak.product_floor?.clamped === false && weak.why.some((w) => /not used to raise/.test(w)), show(weak));

  // old product figure (2024: not this or last year) is ignored
  const old = modelScale(row({ segment: "insurance", play_installs: 1e7, product_mau: 2e6, product_mau_conf: "high", product_mau_year: 2024 }), empty);
  check("product MAU older than last year: ignored", old.mau!.value < 2e6 && old.product_floor == null, show(old));

  // never above a registered-users cap (inconsistent inputs)
  const cap = modelScale(row({ segment: "insurance", play_installs: 1e7, registered_users: 1e6, product_mau: 2e6, product_mau_conf: "high", product_mau_year: 2026 }), empty);
  check("product floor never exceeds the registered-users cap", cap.mau!.high <= 1e6, show(cap));

  // DAU-only path: MAU = DAU ÷ stickiness, then floored
  const d = modelScale(row({ segment: "insurance", reported_dau: 5e4, reported_dau_conf: "high", reported_dau_year: 2026, product_mau: 3e6, product_mau_conf: "high", product_mau_year: 2026 }), empty);
  check("DAU-only path: MAU floored at product MAU, DAU unchanged", d.mau!.low >= 3e6 && d.dau!.value === 5e4, show(d));

  // a reported company MAU is never changed, but a larger product MAU is called out
  const r = modelScale(row({ reported_mau: 1e6, reported_mau_conf: "high", reported_mau_year: 2026, product_mau: 2e6, product_mau_conf: "high", product_mau_year: 2026 }), cal);
  check("reported MAU < product MAU: reported kept, flagged as maybe partial", r.mau!.value === 1e6 && r.why.some((w) => /may be partial/.test(w)), show(r));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
