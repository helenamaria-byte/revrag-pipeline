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
const show = (m: ModeledScale) => ({ mau: m.mau, dau: m.dau, conf: m.confidence, methods: m.methods.map((x) => [x.method, x.basis, x.anchors]), why: m.why });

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
  check("top-100 chart rank nudges low → medium (size unchanged)", r.confidence === "medium" && near(r.mau!.value, m.mau!.value), show(r));
  check("rank nudge explained in why[]", r.why.some((w) => /#40/.test(w)), r.why);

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
  check("both reported: confidence = lower source confidence (medium)", m.confidence === "medium", m.confidence);
}
// ---------- only MAU reported ----------
{
  const m = modelScale(row({ reported_mau: 5e6, reported_mau_conf: "high", reported_mau_year: 2026 }), cal);
  check("only MAU: MAU as-is, DAU = MAU × stickiness", m.mau!.value === 5e6 && near(m.dau!.value, 5e5) && m.reported.mau && !m.reported.dau, show(m));
  check("only MAU: confidence capped at medium", m.confidence === "medium", m.confidence);
}
// ---------- only DAU reported ----------
{
  const m = modelScale(row({ reported_dau: 1e6, reported_dau_conf: "high", reported_dau_year: 2026, play_installs: 5e7 }), cal);
  check("only DAU: MAU = DAU / stickiness = 10M", near(m.mau!.value, 1e7) && m.dau!.value === 1e6, show(m));
  check("only DAU: MAU ≥ DAU across range", m.mau!.low >= 1e6, m.mau);
  check("only DAU: flags", !m.reported.mau && m.reported.dau, m.reported);
  const d = modelScale(row({ segment: "insurance", reported_dau: 1e6, reported_dau_conf: "high" }), buildCalibration([], { year: YEAR }));
  check("only DAU with default stickiness → low", d.confidence === "low" && near(d.mau!.value, 1e6 / 0.05), show(d));
}
// ---------- no data ----------
{
  const m = modelScale(row(), cal);
  check("no data → mau/dau/confidence/above_bar null", m.mau === null && m.dau === null && m.confidence === null && m.above_bar === null && m.methods.length === 0, m);
  check("no data → why[] explains", m.why.length >= 1, m.why);
}
// ---------- straddling the bar ----------
{
  const m = modelScale(row({ segment: "insurance", play_installs: 2e7 }), buildCalibration([], { year: YEAR }));
  check("range straddling the bar is called out", m.why.some((w) => /straddles/.test(w)), show(m));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
