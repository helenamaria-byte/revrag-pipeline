"use client";

import { fmt } from "@/lib/qualify";
import type { CompanyDetail } from "./types";
import { num } from "./types";
import { ConfBadge, ExtLink, pct } from "./ui";

type Pt = { year: number; v: number; proj: boolean };

export function GrowthSection({ growth, cagr }: { growth: CompanyDetail["growth"]; cagr: number | null }) {
  const pts: Pt[] = growth
    .map((g) => ({ year: Number(g.year), v: num(g.value_numeric) as number, proj: !!g.is_projection }))
    .filter((p) => p.v != null && Number.isFinite(p.year))
    .sort((a, b) => a.year - b.year);
  const sourced = pts.filter((p) => !p.proj);
  const proj = pts.filter((p) => p.proj);
  const metric = growth.find((g) => !g.is_projection)?.metric ?? growth[0]?.metric ?? "";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <span className="text-gray-600">
          3-yr CAGR (sourced points only): <span className="font-semibold text-gray-900">{cagr != null ? pct(cagr, 1) : "—"}</span>
        </span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <svg width="22" height="6">
            <line x1="0" y1="3" x2="22" y2="3" stroke="#4f46e5" strokeWidth="2" />
          </svg>
          Sourced
        </span>
        <span className="flex items-center gap-1.5 text-xs text-gray-500">
          <svg width="22" height="6">
            <line x1="0" y1="3" x2="22" y2="3" stroke="#a5b4fc" strokeWidth="2" strokeDasharray="4 3" />
          </svg>
          Projection (CAGR model)
        </span>
      </div>

      {sourced.length < 2 ? (
        <div className="rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-center text-sm text-gray-600">
          Insufficient data for growth — fewer than two sourced numeric data points were found.
        </div>
      ) : (
        <Chart pts={pts} sourced={sourced} proj={proj} metric={metric} />
      )}

      {growth.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Year</th>
              <th className="py-1.5 pr-3 font-medium">Value</th>
              <th className="py-1.5 pr-3 font-medium">Type</th>
              <th className="py-1.5 pr-3 font-medium">Confidence</th>
              <th className="py-1.5 font-medium">Source / method</th>
            </tr>
          </thead>
          <tbody>
            {[...growth]
              .sort((a, b) => Number(a.year) - Number(b.year))
              .map((g, i) => (
                <tr key={`${g.year}-${i}`} className="border-t border-gray-100 align-top">
                  <td className="py-1.5 pr-3">{g.year}</td>
                  <td className="py-1.5 pr-3 font-medium">
                    {num(g.value_numeric) != null ? fmt(num(g.value_numeric)) : (g.value_band ?? "—")} <span className="text-xs font-normal text-gray-500">{g.metric}</span>
                  </td>
                  <td className="py-1.5 pr-3 text-xs">{g.is_projection ? <span className="italic text-indigo-500">Projection (CAGR model)</span> : "Sourced"}</td>
                  <td className="py-1.5 pr-3">
                    <ConfBadge confidence={g.confidence} />
                  </td>
                  <td className="py-1.5 text-xs">
                    {g.source_url && <ExtLink href={g.source_url} />}
                    {g.method_note && <div className="text-gray-500">{g.method_note}</div>}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
    </div>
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
