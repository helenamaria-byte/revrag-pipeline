// Offline checks of growth series, span labels and projections (src/lib/growth.ts).
// No network, no database. Usage: npx tsx scripts/test-growth.ts
import { buildGrowthSeries, cagrFromPoints, companyCagr, metricOf, pointsFromEstimates, projectionsFor, spanLabel, type GPoint } from "../src/lib/growth";
import { explainGrowth } from "../src/lib/explain";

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
const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= Math.abs(b) * tol;

// ---------- span labels ----------
check("1-year span → '1-yr growth 2025→2026'", spanLabel(2025, 2026) === "1-yr growth 2025→2026", spanLabel(2025, 2026));
check("2-year span → '2-yr CAGR 2024→2026'", spanLabel(2024, 2026) === "2-yr CAGR 2024→2026", spanLabel(2024, 2026));
check("3-year span → '3-yr CAGR 2023→2026'", spanLabel(2023, 2026) === "3-yr CAGR 2023→2026", spanLabel(2023, 2026));

// ---------- MTU is its own metric ----------
check("MAU row quoting 'Monthly Transacting Users' → MTU", metricOf({ metric: "MAU", method_note: 'Source says: "average Monthly Transacting User (MTU) base reached 96 million"' }) === "MTU", null);
check("plain MAU stays MAU", metricOf({ metric: "MAU", method_note: 'Source says: "20 million monthly active users"' }) === "MAU", null);
check("customers never become MTU", metricOf({ metric: "customers", method_note: "MTU" }) === "customers", null);

// ---------- Navi-like: stored growth history (2024, 2025), a stale stored projection from 2025, and a 2026 press MAU ----------
{
  const growth: GPoint[] = [
    { year: 2024, metric: "MAU", value_numeric: 10e6, source_url: "https://example.org/a", method_note: 'Source says: "about 1 crore (10 million) monthly active users"', confidence: "medium" },
    { year: 2025, metric: "MAU", value_numeric: 20e6, source_url: "https://example.org/b", method_note: 'Source says: "it has 20 million monthly active users"', confidence: "medium" },
    // written by an older run: projected from the 2025 point though a 2026 figure exists
    { year: 2027, metric: "MAU", value_numeric: 80e6, is_projection: true, method_note: "Projection (CAGR model): 2025 value × (1 + 100.0%)^2." },
    { year: 2025, metric: "users", value_numeric: 40e6, source_url: "https://example.org/b", method_note: 'Source says: "around 40 million users have used the platform"', confidence: "medium" },
  ];
  const est = [
    { id: 514, metric: "MAU", value_numeric: 50e6, as_of: "2026-07", proxy_type: "press_reported", source_url: "https://example.org/c", method_note: "Source says: close to 50 million monthly active users", confidence: "high" },
    { id: 515, metric: "MAU", value_numeric: 20e6, as_of: "2025-04", proxy_type: "press_reported", source_url: "https://example.org/b", method_note: null, confidence: "high" },
    { id: 517, metric: "product_customers", value_numeric: 2.2e6, as_of: "FY 2024-25", proxy_type: "company_reported", method_note: "Covers only: Navi Mutual Fund (Navi AMC).", confidence: "low" },
    { id: 519, metric: "product_users", value_numeric: 10e6, as_of: "2024-04", proxy_type: "press_reported", method_note: "Covers only: Navi UPI.", confidence: "low" },
    { id: 1170, metric: "installs", value_numeric: 233e6, as_of: "2026-12-10", proxy_type: "install_band", method_note: null, confidence: "high" },
  ];
  const series = buildGrowthSeries(growth, pointsFromEstimates(est), 2026);
  const mau = series.find((s) => s.metric === "MAU" && s.scope === "company")!;
  check("navi: MAU company series is primary and listed first", series[0] === mau && mau.primary, series.map((s) => s.key));
  check("navi: MAU series = 2024, 2025, 2026 (the Overview's 50M is the 2026 point)", mau.points.map((p) => p.year).join() === "2024,2025,2026" && Number(mau.points[2].value_numeric) === 50e6, mau.points);
  check("navi: 2026 point keeps its date and source", mau.points[2].as_of === "2026-07" && mau.points[2].source_url === "https://example.org/c" && mau.points[2].origin === "estimate", mau.points[2]);
  check("navi: one point per year (the Overview's reported estimate wins over a same-year growth row)", mau.points.filter((p) => p.year === 2025).length === 1 && mau.points[1].origin === "estimate", mau.points);
  {
    const conflict = buildGrowthSeries(
      [{ year: 2026, metric: "MAU", value_numeric: 21e6, source_url: "https://example.org/care", confidence: "medium" }],
      [{ year: 2026, metric: "MAU", value_numeric: 50e6, as_of: "2026-07", source_url: "https://example.org/c", confidence: "high", origin: "estimate" }],
      2026,
    ).find((s) => s.metric === "MAU")!;
    check("conflict: the Overview figure is used and the disagreeing source is kept on alt", conflict.points.length === 1 && Number(conflict.points[0].value_numeric) === 50e6 && conflict.points[0].alt?.length === 1 && Number(conflict.points[0].alt[0].value_numeric) === 21e6, conflict.points);
    const same = buildGrowthSeries(
      [{ year: 2026, metric: "MAU", value_numeric: 49e6, source_url: "https://example.org/x" }],
      [{ year: 2026, metric: "MAU", value_numeric: 50e6, as_of: "2026-07", source_url: "https://example.org/c", origin: "estimate" }],
      2026,
    ).find((s) => s.metric === "MAU")!;
    check("conflict: figures within 10% are duplicates, not a disagreement", !same.points[0].alt, same.points);
  }
  check("navi: span label is 2-yr CAGR 2024→2026, never 3-yr", mau.span_label === "2-yr CAGR 2024→2026", mau.span_label);
  check("navi: CAGR 10M → 50M over 2 years ≈ 123.6%", near(mau.cagr!, Math.sqrt(5) - 1), mau.cagr);
  check("navi: stored projection ignored; projections start from the 2026 point", mau.projections.length === 2 && mau.projections.every((p) => p.base_year === 2026) && !series.some((s) => s.points.some((p) => p.is_projection)), mau.projections);
  check("navi: 2027 projection = 50M × (1 + CAGR)", mau.projections[0].year === 2027 && near(mau.projections[0].value, 50e6 * Math.sqrt(5)), mau.projections);
  check("navi: projection note names the real span", /2-yr CAGR 2024→2026/.test(mau.projections[0].method_note) && !/3-yr/.test(mau.projections[0].method_note), mau.projections[0].method_note);
  const users = series.find((s) => s.metric === "users");
  check("navi: registered users are a separate series with one point and no rate", !!users && users.points.length === 1 && users.cagr === null && users.span_label === null && users.projections.length === 0, users);
  check("navi: product registered users (Navi UPI) are not a growth series; only MAU, MTU and customers are", series.every((s) => s.scope === "company" || s.metric === "customers"), series.map((s) => s.key));
  const amc = series.find((s) => s.scope.startsWith("Navi Mutual Fund"));
  check("navi: product customers kept as their own scope, never projected", !!amc && amc.metric === "customers" && !amc.primary && amc.projections.length === 0, amc);
  check("navi: companyCagr (score/Overview) agrees with the series", near(companyCagr(growth, est).cagr!, mau.cagr!) && companyCagr(growth, est).from_year === 2024 && companyCagr(growth, est).to_year === 2026, companyCagr(growth, est));
}

// ---------- 1-year span ----------
{
  const series = buildGrowthSeries(
    [{ year: 2025, metric: "MAU", value_numeric: 20e6 }, { year: 2026, metric: "MAU", value_numeric: 30e6 }],
    [],
    2026,
  );
  check("1-year series labelled '1-yr growth 2025→2026' at +50%", series[0].span_label === "1-yr growth 2025→2026" && near(series[0].cagr!, 0.5), series[0]);
}

// ---------- Paytm-like: MTU stored as MAU is one MTU series with the reported MTU estimates ----------
{
  const growth: GPoint[] = [
    { year: 2023, metric: "MAU", value_numeric: 90e6, method_note: 'Source says: "Average Monthly Transacting Users (MTU) for Q4 FY 2023 grew by 27% YoY to 90 Mn"' },
    { year: 2026, metric: "MAU", value_numeric: 77e6, method_note: 'Source says: "Monthly Transacting Users (MTU) expanded to 7.7 Crores in Q4 FY26"' },
  ];
  const est = [
    { id: 551, metric: "users", value_numeric: 85e6, as_of: "Q2 FY 2027", proxy_type: "company_reported", method_note: 'Source says: "MONTHLY TRANSACTING USERS 8.5 Cr."', confidence: "high" },
    { id: 552, metric: "users", value_numeric: 80e6, as_of: "Q1 FY 2027", proxy_type: "company_reported", method_note: 'Source says: "MONTHLY TRANSACTING USERS 8.0 Cr."', confidence: "high" },
    { id: 558, metric: "users", value_numeric: 420e6, as_of: "Q2 FY 2024", proxy_type: "press_reported", method_note: "420 million registered users", confidence: "low" },
  ];
  const series = buildGrowthSeries(growth, pointsFromEstimates(est), 2026);
  check("paytm: no MAU series (all figures are MTU)", !series.some((s) => s.metric === "MAU"), series.map((s) => s.key));
  const mtu = series.find((s) => s.metric === "MTU")!;
  check("paytm: MTU series 2023, 2026, 2027 (latest FY label kept for 2027)", mtu.points.map((p) => `${p.year}:${p.value_numeric}`).join() === "2023:90000000,2026:77000000,2027:85000000", mtu.points);
  check("paytm: span label 4-yr CAGR 2023→2027", mtu.span_label === "4-yr CAGR 2023→2027", mtu.span_label);
  check("paytm: registered users (420M) are not an MTU point", !mtu.points.some((p) => Number(p.value_numeric) === 420e6), mtu.points);
  check("paytm: projection only after the latest point (2028 from 2027)", mtu.projections.length === 1 && mtu.projections[0].year === 2028 && mtu.projections[0].base_year === 2027, mtu.projections);
  check("explainGrowth: an MTU-quoted MAU row is explained as MTU", explainGrowth({ ...growth[0], confidence: "medium", is_projection: false }).some((w) => /monthly transacting users/.test(w)), explainGrowth({ ...growth[0], confidence: "medium", is_projection: false }));
}

// ---------- scope and projection rules ----------
{
  const prod = cagrFromPoints([
    { year: 2024, metric: "MAU", value_numeric: 1e6, scope: "Product A" },
    { year: 2026, metric: "MAU", value_numeric: 4e6, scope: "Product A" },
  ]);
  check("product-only series gets a rate but no projections", prod.cagr != null && projectionsFor(prod, 2026).length === 0, prod);
  const mixed = buildGrowthSeries([{ year: 2024, metric: "MAU", value_numeric: 1e6, scope: "Product A" }, { year: 2026, metric: "MAU", value_numeric: 5e7 }], [], 2026);
  check("company and product points stay separate series (no rate across scopes)", mixed.length === 2 && mixed.every((s) => s.cagr === null), mixed);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
