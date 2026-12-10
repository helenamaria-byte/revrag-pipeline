"use client";

import { fmt } from "@/lib/qualify";
import { buildGrowthSeries, pointsFromEstimates, type GPoint, type GrowthSeries, type Projection } from "@/lib/growth";
import type { CompanyDetail } from "./types";
import { num } from "./types";
import { Badge, ConfBadge, ExtLink, pct } from "./ui";

type Pt = { year: number; v: number; proj: boolean };

const METRIC_LABEL: Record<string, string> = {
  MAU: "Monthly active users (MAU)",
  MTU: "Monthly transacting users (MTU)",
  users: "Registered users",
  customers: "Customers",
  installs_band: "Google Play installs (cumulative band)",
};
const scopeLabel = (scope: string) => (scope === "company" ? "company-wide" : `${scope} only (one product)`);

/**
 * Growth tab: one block per series (one metric, one scope; never combined). Each series shows its growth over the
 * actual span of its sourced points, every point's date and source, and (for the series the score uses) projections
 * that start from its latest sourced point.
 */
export function GrowthSection({ growth, estimates }: { growth: CompanyDetail["growth"]; estimates: CompanyDetail["estimates"] }) {
  const series = buildGrowthSeries(
    growth.map((g) => ({ ...g, year: Number(g.year), origin: "growth" as const })),
    pointsFromEstimates(estimates),
  );

  if (!series.length) {
    return (
      <div className="rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-600">
        No sourced growth data yet.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500">
        <span>Each series is one metric and one scope; series are never combined. Growth rates cover only the span between the earliest and latest sourced point.</span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6">
            <line x1="0" y1="3" x2="22" y2="3" stroke="#4f46e5" strokeWidth="2" />
          </svg>
          Sourced
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="22" height="6">
            <line x1="0" y1="3" x2="22" y2="3" stroke="#a5b4fc" strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          Projection
        </span>
      </div>
      {series.map((s) => (
        <SeriesBlock key={s.key} s={s} />
      ))}
    </div>
  );
}

function rateText(s: GrowthSeries): string {
  if (s.cagr == null || !s.span_label) {
    const years = [...new Set(s.points.map((p) => p.year))];
    return years.length === 1 ? `One sourced point (${years[0]}): no growth rate` : "Points less than a year apart: no growth rate";
  }
  const one = s.to_year! - s.from_year! === 1;
  return `${s.span_label}: ${s.cagr >= 0 ? "+" : ""}${pct(s.cagr, 1)}${one ? "" : " a year"}`;
}

function SeriesBlock({ s }: { s: GrowthSeries }) {
  const pts: Pt[] = s.points
    .map((p) => ({ year: p.year, v: num(p.value_numeric) as number, proj: false }))
    .filter((p) => p.v != null && Number.isFinite(p.v));
  const proj: Pt[] = s.projections.map((p) => ({ year: p.year, v: p.value, proj: true }));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-gray-900">
          {METRIC_LABEL[s.metric] ?? s.metric} · <span className="font-normal text-gray-600">{scopeLabel(s.scope)}</span>
        </h3>
        {s.primary && s.cagr != null && <Badge tone="indigo" title="The score's growth part uses this series">used in score</Badge>}
      </div>
      <div className="text-sm text-gray-600">
        <span className="font-semibold text-gray-900">{rateText(s)}</span>
        {s.cagr != null && <span className="text-xs text-gray-500"> (sourced points only)</span>}
      </div>
      {pts.length >= 2 && <Chart pts={[...pts, ...proj]} sourced={pts} proj={proj} metric={s.metric} />}
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
          <tr>
            <th className="py-1.5 pr-3 font-medium">Year</th>
            <th className="py-1.5 pr-3 font-medium">As of</th>
            <th className="py-1.5 pr-3 font-medium">Value</th>
            <th className="py-1.5 pr-3 font-medium">Type</th>
            <th className="py-1.5 pr-3 font-medium">Confidence</th>
            <th className="py-1.5 font-medium">Source / method</th>
          </tr>
        </thead>
        <tbody>
          {s.points.map((p, i) => (
            <PointRow key={`${p.year}-${i}`} p={p} />
          ))}
          {s.projections.map((p) => (
            <ProjectionRow key={`proj-${p.year}`} p={p} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PointRow({ p }: { p: GPoint }) {
  const v = num(p.value_numeric);
  return (
    <tr className="border-t border-gray-100 align-top">
      <td className="py-1.5 pr-3">{p.year}</td>
      <td className="py-1.5 pr-3 text-xs text-gray-600">{p.as_of ?? `${p.year} (year only)`}</td>
      <td className="py-1.5 pr-3 font-medium">{v != null ? fmt(v) : (p.value_band ?? "—")}</td>
      <td className="py-1.5 pr-3 text-xs">{p.origin === "estimate" ? "Reported figure (also on Overview / Evidence)" : "Sourced (growth history)"}</td>
      <td className="py-1.5 pr-3">
        <ConfBadge confidence={p.confidence} />
      </td>
      <td className="py-1.5 text-xs">
        {p.source_url ? <ExtLink href={p.source_url}>{p.source_title ?? undefined}</ExtLink> : <span className="text-gray-400">no link</span>}
        {p.method_note && <div className="text-gray-500">{p.method_note}</div>}
        {p.alt?.map((a, i) => (
          <div key={i} className="mt-1 rounded-lg bg-amber-50 px-2 py-1 text-amber-800">
            Sources disagree: {a.source_url ? <ExtLink href={a.source_url}>{a.source_title ?? undefined}</ExtLink> : "another source"} reports{" "}
            <span className="font-semibold">{num(a.value_numeric) != null ? fmt(Number(num(a.value_numeric))) : "—"}</span> for {a.year}
            {a.as_of ? ` (${a.as_of})` : ""}. The figure above is the one used on Overview; check both before quoting.
          </div>
        ))}
      </td>
    </tr>
  );
}

function ProjectionRow({ p }: { p: Projection }) {
  return (
    <tr className="border-t border-gray-100 align-top">
      <td className="py-1.5 pr-3">{p.year}</td>
      <td className="py-1.5 pr-3 text-xs text-gray-400">—</td>
      <td className="py-1.5 pr-3 font-medium text-indigo-500">{fmt(p.value)}</td>
      <td className="py-1.5 pr-3 text-xs">
        <span className="italic text-indigo-500">Projection from {p.base_year}</span>
      </td>
      <td className="py-1.5 pr-3">
        <ConfBadge confidence="low" />
      </td>
      <td className="py-1.5 text-xs text-gray-500">{p.method_note}</td>
    </tr>
  );
}

function Chart({ pts, sourced, proj, metric }: { pts: Pt[]; sourced: Pt[]; proj: Pt[]; metric: string }) {
  const W = 640;
  const H = 240;
  const pad = { l: 52, r: 16, t: 14, b: 30 };
  const years = pts.map((p) => p.year);
  const minY = Math.min(...years);
  const maxY = Math.max(...years);
  const maxV = Math.max(...pts.map((p) => p.v)) * 1.1 || 1;
  const x = (yr: number) => pad.l + (maxY === minY ? 0.5 : (yr - minY) / (maxY - minY)) * (W - pad.l - pad.r);
  const y = (v: number) => H - pad.b - (v / maxV) * (H - pad.t - pad.b);
  const line = (arr: Pt[]) => arr.map((p) => `${x(p.year).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const lastSourced = sourced[sourced.length - 1];
  const projLine = proj.length ? [lastSourced, ...proj.filter((p) => p.year >= lastSourced.year)] : [];
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxV);
  const yearTicks = Array.from(new Set(years));

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full max-w-3xl" role="img" aria-label={`Growth of ${metric}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke="#f3f4f6" />
          <text x={pad.l - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#6b7280">
            {fmt(Math.round(t))}
          </text>
        </g>
      ))}
      {yearTicks.map((yr) => (
        <text key={yr} x={x(yr)} y={H - 10} textAnchor="middle" fontSize="10" fill="#6b7280">
          {yr}
        </text>
      ))}
      <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke="#d1d5db" />
      {projLine.length > 1 && <polyline points={line(projLine)} fill="none" stroke="#a5b4fc" strokeWidth="2" strokeDasharray="5 4" />}
      <polyline points={line(sourced)} fill="none" stroke="#4f46e5" strokeWidth="2.5" />
      {sourced.map((p) => (
        <g key={`s${p.year}`}>
          <circle cx={x(p.year)} cy={y(p.v)} r="4" fill="#4f46e5" />
          <text x={x(p.year)} y={y(p.v) - 8} textAnchor="middle" fontSize="10" fill="#374151">
            {fmt(p.v)}
          </text>
        </g>
      ))}
      {proj.map((p) => (
        <g key={`p${p.year}`}>
          <circle cx={x(p.year)} cy={y(p.v)} r="4" fill="#fff" stroke="#a5b4fc" strokeWidth="2" />
          <text x={x(p.year)} y={y(p.v) - 8} textAnchor="middle" fontSize="10" fill="#818cf8">
            {fmt(p.v)}
          </text>
        </g>
      ))}
    </svg>
  );
}
