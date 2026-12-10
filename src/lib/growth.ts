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
  confidence?: string | null;
  value_band?: string | null;
  /** Where the point came from: the growth history step, or a reported scale estimate (the Overview figure). */
  origin?: "growth" | "estimate";
  source_title?: string | null;
  /** Other sourced figures for the same metric, scope and year that disagree with this one (shown, not used). */
  alt?: GPoint[];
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

const MTU_RE = /monthly\s+transacting\s+users?|\bMTUs?\b/i;
/**
 * The metric a point really measures: a figure stored as MAU or users whose source quote says "monthly transacting
 * users" (MTU) is an MTU series, a different population from MAU, so the two are never one series.
 */
export function metricOf(p: { metric: string; method_note?: string | null }): string {
  if ((p.metric === "MAU" || p.metric === "users") && MTU_RE.test(p.method_note ?? "")) return "MTU";
  return p.metric;
}

/**
 * Label for a growth rate over the actual span of its endpoints: "1-yr growth 2025→2026" for one year,
 * "2-yr CAGR 2024→2026" for more. Never claims a longer span than the points cover.
 */
export function spanLabel(fromYear: number, toYear: number): string {
  const n = toYear - fromYear;
  return n === 1 ? `1-yr growth ${fromYear}→${toYear}` : `${n}-yr CAGR ${fromYear}→${toYear}`;
}

/**
 * CAGR from the earliest and latest SOURCED points of the same metric and scope (projections never used).
 * Endpoints are the actual years of those points (the latest can be the current year); they must be ≥ 1 year apart.
 * Returns the interval so the UI can say e.g. "MAU CAGR 2024→2026".
 */
export function cagrFromPoints(points: GPoint[]): CagrResult {
  const sourced = points.filter((p) => !p.is_projection && p.value_numeric != null && Number(p.value_numeric) > 0 && p.year > 0);
  for (const m of METRIC_PRIORITY) {
    // company-wide series first, then the product series with the most points
    const scopes = [...new Set(sourced.filter((p) => metricOf(p) === m).map(scopeOf))].sort((a, b) =>
      (a === "company" ? 0 : 1) - (b === "company" ? 0 : 1));
    for (const sc of scopes) {
      const ps = sourced.filter((p) => metricOf(p) === m && scopeOf(p) === sc).sort((a, b) => a.year - b.year);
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
  est: {
    id: number | string; metric: string; value_numeric: number | string | null; as_of: string | null; proxy_type: string;
    source_url?: string | null; method_note?: string | null; confidence?: string | null; source_title?: string | null;
  }[],
): GPoint[] {
  const out: GPoint[] = [];
  for (const e of est) {
    if (!["company_reported", "press_reported", "analytics_estimate"].includes(e.proxy_type)) continue;
    const product = e.metric.startsWith("product_");
    let metric = product ? e.metric.slice(8) : e.metric;
    metric = metricOf({ metric, method_note: e.method_note });
    if (!["MAU", "MTU", "customers"].includes(metric)) continue;
    const year = yearOf(e.as_of);
    if (!year || e.value_numeric == null) continue;
    out.push({
      year, metric, value_numeric: Number(e.value_numeric), is_projection: false,
      scope: product ? productScope(e.method_note) ?? "one product" : "company",
      id: `est:${e.id}`, as_of: e.as_of, source_url: e.source_url ?? null, method_note: e.method_note ?? null,
      confidence: e.confidence ?? null, source_title: e.source_title ?? null, origin: "estimate",
    });
  }
  return out;
}

/** Merge growth points with estimate-derived points: one point per (metric, scope, year); the sourced growth point wins a tie. */
export function mergePoints(growth: GPoint[], fromEstimates: GPoint[]): GPoint[] {
  const key = (p: GPoint) => `${metricOf(p)}|${scopeOf(p)}|${p.year}`;
  // One point per (metric, scope, year). The reported scale estimate (the Overview / Evidence figure) wins over a
  // growth-history point for the same year, so both tabs show the same number; several estimates in one year
  // (quarterly figures) keep the latest label. A different value from another source is kept on `alt`, never dropped.
  const byKey = new Map<string, GPoint>();
  const sorted = [...fromEstimates].sort((a, b) => String(b.as_of ?? "").localeCompare(String(a.as_of ?? "")));
  for (const p of sorted) if (!byKey.has(key(p))) byKey.set(key(p), p);
  for (const p of growth.filter((g) => !g.is_projection)) {
    const k = key(p);
    const kept = byKey.get(k);
    if (!kept) {
      byKey.set(k, p);
      continue;
    }
    const a = Number(kept.value_numeric);
    const b = Number(p.value_numeric);
    // same figure (within 10%) from the growth step is a duplicate; a different one is a disagreement to show
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) > 1.1) {
      byKey.set(k, { ...kept, alt: [...(kept.alt ?? []), p] });
    }
  }
  return [...byKey.values()];
}

/** Years ahead projected from the latest sourced point of the primary company-wide series. */
export const PROJECTION_YEARS = 2;

export type Projection = { year: number; metric: string; value: number; base_year: number; method_note: string };

/**
 * Projections for thisYear+1 … thisYear+PROJECTION_YEARS: the CAGR applied to the LATEST sourced point of the same
 * series (c.last), only for a company-wide series. Same formula in the pipeline (stored) and the UI (read time).
 */
export function projectionsFor(c: CagrResult, thisYear: number): Projection[] {
  if (c.cagr == null || !c.last || c.scope !== "company" || c.metric == null || c.from_year == null || c.to_year == null) return [];
  const out: Projection[] = [];
  for (let k = 1; k <= PROJECTION_YEARS; k++) {
    const year = thisYear + k;
    const n = year - c.last.year;
    if (n <= 0) continue;
    out.push({
      year, metric: c.metric, base_year: c.last.year,
      value: Math.round(Number(c.last.value_numeric) * Math.pow(1 + c.cagr, n)),
      method_note: `Projection (CAGR model, secondary): ${c.metric} ${spanLabel(c.from_year, c.to_year)} of ${(c.cagr * 100).toFixed(1)}%/yr applied to the ${c.last.year} sourced value, ^${n}. Not a sourced figure.`,
    });
  }
  return out;
}

export type GrowthSeries = {
  key: string;
  metric: string;
  scope: string; // "company" or a product name
  /** Sourced points only, oldest first; one per year. */
  points: GPoint[];
  cagr: number | null;
  from_year: number | null;
  to_year: number | null;
  /** e.g. "1-yr growth 2025→2026", "2-yr CAGR 2024→2026"; null with fewer than two points a year+ apart. */
  span_label: string | null;
  /** True for the series the score's growth rate uses (and the only one projected). */
  primary: boolean;
  projections: Projection[];
};

const SERIES_ORDER = [...METRIC_PRIORITY];

/**
 * Split sourced growth points and reported scale estimates into separate series, one per (metric, scope).
 * Stored projections are ignored: projections are recomputed from the latest sourced point of the primary series, so
 * they always start where the sourced data ends. Metrics and scopes are never combined.
 */
export function buildGrowthSeries(growth: GPoint[], fromEstimates: GPoint[], thisYear = new Date().getFullYear()): GrowthSeries[] {
  const merged = mergePoints(
    growth.filter((p) => !p.is_projection).map((p) => ({ ...p, origin: p.origin ?? "growth" })),
    fromEstimates,
  ).filter((p) => !p.is_projection && p.year > 0 && (p.value_numeric != null || p.value_band != null));
  const main = cagrFromPoints(merged);
  const groups = new Map<string, GPoint[]>();
  for (const p of merged) {
    const k = `${metricOf(p)}|${scopeOf(p)}`;
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const out: GrowthSeries[] = [];
  for (const [key, pts] of groups) {
    const [metric, scope] = key.split("|");
    const points = [...pts].sort((a, b) => a.year - b.year);
    const c = cagrFromPoints(points.map((p) => ({ ...p, metric, scope })));
    const primary = main.metric === metric && main.scope === scope;
    out.push({
      key, metric, scope, points,
      cagr: c.cagr, from_year: c.from_year, to_year: c.to_year,
      span_label: c.from_year != null && c.to_year != null ? spanLabel(c.from_year, c.to_year) : null,
      primary,
      projections: primary ? projectionsFor(main, thisYear) : [],
    });
  }
  const rank = (s: GrowthSeries) => (s.primary ? -1 : 0) * 100 + (SERIES_ORDER.indexOf(s.metric) + 1 || 99) * 2 + (s.scope === "company" ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Read-time CAGR for a company: sourced growth points plus reported estimates (same inputs as the pipeline's score). */
export function companyCagr(growth: GPoint[], est: Parameters<typeof pointsFromEstimates>[0]): CagrResult {
  return cagrFromPoints(mergePoints(growth, pointsFromEstimates(est)));
}
