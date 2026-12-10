import { yearOf, decide } from "../src/lib/qualify";
const cases: [string, number][] = [["FY 2025-26", 2026], ["2025-09", 2025], ["Dec'23", 2023], ["2023-12", 2023], ["H1 FY2026", 2026], ["", 0], ["FY 2023-24", 2024]];
let ok = true;
for (const [i, want] of cases) { const got = yearOf(i); if (got !== want) { ok = false; console.log("FAIL yearOf", i, got, want); } }
// HDFC Life-like: tiny old MAU next to 5M+ installs → needs_review, not fail
const d1 = decide(1e6, [{ id: 1, metric: "MAU", value_numeric: 1730, proxy_type: "company_reported", confidence: "low", as_of: "FY 2023-24" }], { play_min_installs: 5e6, play_band: "5,000,000+", ios_ratings: 1000, best_rank: null });
console.log("tiny MAU + 5M installs →", d1.verdict); if (d1.verdict !== "needs_review") ok = false;
// HDFC Bank-like: newer figure should win over older
const d2 = decide(1e6, [
  { id: 1, metric: "MAU", value_numeric: 60e6, proxy_type: "company_reported", confidence: "low", as_of: "2023-12" },
  { id: 2, metric: "MAU", value_numeric: 70e6, proxy_type: "press_reported", confidence: "medium", as_of: "FY 2025-26" },
], { play_min_installs: 1e7, play_band: "10,000,000+", ios_ratings: 4e5, best_rank: 8 });
console.log("newest MAU picked →", d2.best_estimate_id); if (d2.best_estimate_id !== 2) ok = false;
console.log(ok ? "PASS" : "FAIL"); process.exit(ok ? 0 : 1);
