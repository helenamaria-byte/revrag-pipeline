// Offline checks of the scale step's pure helpers (src/lib/pipeline.ts): prompt content, the follow-up
// trigger (needsRefresh) and the merge/dedupe of the two grounded passes. No network, no database.
// Usage: npx tsx scripts/test-scale-freshness.ts
import { needsRefresh, mergeFigures, cleanFigures, storedMetric, fyOf, scalePrompt, scaleRefreshPrompt } from "../src/lib/pipeline";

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
const Y = 2026;
type F = { metric: string; value: number; as_of?: string; scope?: string; product?: string };
const f = (metric: string, value: number, as_of?: string, scope?: string): F => ({ metric, value, as_of, scope });

// ---------- needsRefresh ----------
check("nothing found → refresh MAU and DAU", JSON.stringify(needsRefresh([], Y)) === '["MAU","DAU"]', needsRefresh([], Y));
{
  // Bajaj Finserv's first pass: FY22 DAU, Sept-2026 users/customers, a Bajaj Pay product MAU
  const bajaj = [f("DAU", 1e6, "FY22"), f("users", 1e8, "2026-09"), f("customers", 1e8, "Sep 2026"), f("MAU", 5e6, "2026-09", "sub_product")];
  check("Bajaj: stale DAU + product-only MAU → refresh both", JSON.stringify(needsRefresh(bajaj, Y)) === '["MAU","DAU"]', needsRefresh(bajaj, Y));
}
check("FY 2023-24 MAU (→ 2024) is older than last year → refresh MAU only",
  needsRefresh([f("MAU", 5e6, "FY 2023-24"), f("DAU", 1e6, "Q2 FY27")], Y).join() === "MAU", needsRefresh([f("MAU", 5e6, "FY 2023-24"), f("DAU", 1e6, "Q2 FY27")], Y));
check("FY 2024-25 MAU (→ 2025) is fresh", needsRefresh([f("MAU", 5e6, "FY 2024-25"), f("DAU", 1e6, "Q2 FY27")], Y).length === 0, null);
check("MAU 2025 + DAU 2026 → nothing missing", needsRefresh([f("MAU", 5e6, "2025-12"), f("DAU", 1e6, "Q2 FY27")], Y).length === 0, null);
check("newest MAU counts even if an older one exists", JSON.stringify(needsRefresh([f("MAU", 4e6, "2021"), f("MAU", 6e6, "2026-03"), f("DAU", 1e6, "2026")], Y)) === "[]", null);
check("undated MAU counts as missing", needsRefresh([f("MAU", 5e6), f("DAU", 1e6, "2026")], Y).join() === "MAU", needsRefresh([f("MAU", 5e6), f("DAU", 1e6, "2026")], Y));
check("MTU does not satisfy MAU", needsRefresh([f("MTU", 5e6, "2026"), f("DAU", 1e6, "2026")], Y).join() === "MAU", null);

// ---------- cleanFigures / storedMetric ----------
check("cleanFigures drops unknown metrics and non-positive values",
  cleanFigures([f("MAU", 1), f("installs", 5), f("DAU", 0), f("users", -1), f("customers", 3)] as never).length === 2, null);
check("cleanFigures tolerates null", cleanFigures(null).length === 0, null);
check("storedMetric: sub_product → product_MAU", storedMetric({ metric: "MAU", scope: "sub_product" }) === "product_MAU", null);

// ---------- mergeFigures ----------
{
  const first = [f("DAU", 1e6, "FY22"), f("MAU", 8e6, "FY22")];
  const extra = [f("MAU", 8e6, "fy 22"), f("MAU", 2.4e7, "Q2 FY27"), f("DAU", 3e6, "Q2 FY27"), f("MAU", 2.4e7, "Q2FY27")];
  const m = mergeFigures(first, extra);
  check("merge: dedupes metric+value+as_of (case/space-insensitive), keeps new ones", m.length === 4, m);
  check("merge: first pass wins on duplicates, order preserved", m[0] === first[0] && m[1] === first[1] && m[2] === extra[1], m);
  check("merge: same value, different period kept", mergeFigures([f("MAU", 8e6, "FY22")], [f("MAU", 8e6, "FY26")]).length === 2, null);
  check("merge: product and company figures with the same number are distinct",
    mergeFigures([f("MAU", 5e6, "2026", "sub_product")], [f("MAU", 5e6, "2026")]).length === 2, null);
}

// ---------- fiscal year + prompts ----------
check("fyOf: Dec 2026 → FY27", fyOf(new Date("2026-12-10T00:00:00Z")) === 2027, null);
check("fyOf: Mar 2026 → FY26", fyOf(new Date("2026-03-31T00:00:00Z")) === 2026, null);
{
  const p = scalePrompt(["Bajaj Finserv", "Bajaj Finance"], "nbfc_lending", "2026-12-10");
  check("prompt: asks for EVERY metric in a quote", /Extract EVERY metric stated in a quote/.test(p), null);
  check("prompt: names app engagement metrics and sources", /active users on app/.test(p) && /investor presentation/.test(p) && /earnings call transcript/.test(p) && /annual report/.test(p), null);
  check("prompt: latest FY27 quarter and FY26 annual report", /latest quarter of FY27/.test(p) && /FY26 annual report/.test(p), null);
  check("prompt: aliases included", /also known as "Bajaj Finance"/.test(p), null);
  check("prompt: still forbids estimates", /Never estimate, compute or round up/.test(p), null);
  const r = scaleRefreshPrompt(["Bajaj Finserv"], "nbfc_lending", ["MAU", "DAU"], "2026-12-10");
  check("refresh prompt: targeted queries for both metrics", /Bajaj Finserv MAU latest quarter FY27 investor presentation/.test(r) && /Bajaj Finserv DAU FY27 earnings call/.test(r), null);
  check("refresh prompt: only recent figures, same rules", /Only figures from 2025 or 2026/.test(r) && /Never estimate/.test(r), null);
  const only = scaleRefreshPrompt(["X"], "bank", ["DAU"], "2026-12-10");
  check("refresh prompt: only the missing metric", !/X MAU/.test(only) && /X DAU/.test(only), null);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
