import { cagr } from "./scoring";
import { yearOf, productScope } from "./qualify";

/**
 * A growth point. `scope` is "company" (default) or a product name; points of different scopes are never combined.
 * `id` / `source_url` let the score keep evidence ids.
 */
export type GPoint = {
  year: number;
  metric: string;
  value_numeric: number | string | null;
  is_projection?: boolean;
  scope?: string | null;
  id?: number | string | null;
  source_url?: string | null;
  method_note?: string | null;
  as_of?: string | null;
};

export type CagrResult = {
  cagr: number | null;
  metric: string | null;
  scope: string | null;
  from_year: number | null;
  to_year: number | null;
  first?: GPoint;
  last?: GPoint;
};

// Active users first. Customers / registered users / installs are different metrics and are never mixed.
const METRIC_PRIORITY = ["MAU", "MTU", "users", "customers", "installs_band"];

const scopeOf = (p: GPoint) => p.scope ?? productScope(p.method_note) ?? "company";

/**
 * CAGR from the earliest and latest SOURCED points of the same metric and scope (projections never used).
 * Endpoints are the actual years of those points (the latest can be the current year); they must be ≥ 1 year apart.
 * Returns the interval so the UI can say e.g. "MAU CAGR 2024→2026".
 */
export function cagrFromPoints(points: GPoint[]): CagrResult {
  const sourced = points.filter((p) => !p.is_projection && p.value_numeric != null && Number(p.value_numeric) > 0 && p.year > 0);
  for (const m of METRIC_PRIORITY) {
    // company-wide series first, then the product series with the most points
    const scopes = [...new Set(sourced.filter((p) => p.metric === m).map(scopeOf))].sort((a, b) =>
      (a === "company" ? 0 : 1) - (b === "company" ? 0 : 1));
    for (const sc of scopes) {
      const ps = sourced.filter((p) => p.metric === m && scopeOf(p) === sc).sort((a, b) => a.year - b.year);
      if (ps.length < 2) continue;
      const first = ps[0];
      const last = ps[ps.length - 1];
      if (last.year - first.year < 1) continue;
      const c = cagr(Number(first.value_numeric), Number(last.value_numeric), last.year - first.year);
      if (c != null) return { cagr: c, metric: m, scope: sc, from_year: first.year, to_year: last.year, first, last };
    }
  }
  return { cagr: null, metric: null, scope: null, from_year: null, to_year: null };
}

/**
 * Turn sourced scale estimates into growth points so the latest reported figure (e.g. a current-year MAU) can be a CAGR endpoint.
 * Only activity metrics and customers, each keeping its own metric and scope; "users" is skipped because it mixes
 * registered, transacting and active users. Monthly-transacting-user figures become metric "MTU".
 */
export function pointsFromEstimates(
  est: { id: number | string; metric: string; value_numeric: number | string | null; as_of: string | null; proxy_type: string; source_url?: string | null; method_note?: string | null }[],
): GPoint[] {
  const out: GPoint[] = [];
  for (const e of est) {
    if (!["company_reported", "press_reported", "analytics_estimate"].includes(e.proxy_type)) continue;
    const product = e.metric.startsWith("product_");
    let metric = product ? e.metric.slice(8) : e.metric;
    if (metric === "users" && /monthly\s+transacting\s+users?|\bMTUs?\b/i.test(e.method_note ?? "")) metric = "MTU";
    if (!["MAU", "MTU", "customers"].includes(metric)) continue;
    const year = yearOf(e.as_of);
    if (!year || e.value_numeric == null) continue;
    out.push({
      year, metric, value_numeric: Number(e.value_numeric), is_projection: false,
      scope: product ? productScope(e.method_note) ?? "one product" : "company",
      id: `est:${e.id}`, as_of: e.as_of, source_url: e.source_url ?? null, method_note: e.method_note ?? null,
    });
  }
  return out;
}

/** Merge growth points with estimate-derived points: one point per (metric, scope, year); the sourced growth point wins a tie. */
export function mergePoints(growth: GPoint[], fromEstimates: GPoint[]): GPoint[] {
  const key = (p: GPoint) => `${p.metric}|${scopeOf(p)}|${p.year}`;
  const seen = new Set(growth.filter((p) => !p.is_projection).map(key));
  const extra: GPoint[] = [];
  // several estimates in one year (quarterly figures): keep the latest label, e.g. "Q4 FY 2026" over "Q1 FY 2026"
  const sorted = [...fromEstimates].sort((a, b) => String(b.as_of ?? "").localeCompare(String(a.as_of ?? "")));
  for (const p of sorted) {
    if (seen.has(key(p))) continue;
    seen.add(key(p));
    extra.push(p);
  }
  return [...growth, ...extra];
}
