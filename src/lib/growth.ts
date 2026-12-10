import { cagr } from "./scoring";

export type GPoint = { year: number; metric: string; value_numeric: number | string | null; is_projection?: boolean };

const METRIC_PRIORITY = ["MAU", "users", "customers", "installs_band"];

/** CAGR from the earliest and latest sourced points of the same metric. Projections are never used. */
export function cagrFromPoints(points: GPoint[]): { cagr: number | null; metric: string | null; first?: GPoint; last?: GPoint } {
  const sourced = points.filter((p) => !p.is_projection && p.value_numeric != null && Number(p.value_numeric) > 0);
  for (const m of METRIC_PRIORITY) {
    const ps = sourced.filter((p) => p.metric === m).sort((a, b) => a.year - b.year);
    if (ps.length < 2) continue;
    const first = ps[0];
    const last = ps[ps.length - 1];
    if (last.year === first.year) continue;
    const c = cagr(Number(first.value_numeric), Number(last.value_numeric), last.year - first.year);
    if (c != null) return { cagr: c, metric: m, first, last };
  }
  return { cagr: null, metric: null };
}
