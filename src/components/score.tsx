"use client";

import { WEIGHTS } from "@/lib/scoring";

export const WEIGHT_INFO: Record<string, { label: string; explain: string }> = {
  scale: {
    label: "Scale",
    explain:
      "The figure the verdict rests on (reported MAU/DAU/MTU, or installs ÷ 10 for a proxy lead), on a log scale against the bar, multiplied by verdict confidence.",
  },
  why_now: {
    label: "Why now (RevRag-relevant)",
    explain:
      "Dated signals tied to RevRag use cases: review pain (KYC, support, loan status, collections), CX/service hiring, service transformation. Weighted by relevance (high 1, medium 0.4, low 0.15) and recency; each event counted once; top 3 only.",
  },
  growth: { label: "Growth", explain: "CAGR between two sourced points of the same metric and scope, at least a year apart. Projections never count." },
  digital_intent: { label: "Digital intent", explain: "Digital or product news in the last 12 months, capped so coverage volume can't dominate." },
  engagement: {
    label: "Engagement (Play review activity)",
    explain: "Google Play English reviews per day over the sampled window. Corroborates app activity; not a user count.",
  },
};

export function partLabel(k: string) {
  return WEIGHT_INFO[k]?.label ?? k.replace(/_/g, " ");
}

/** Horizontal bars of each score part against its max weight. */
export function ScoreBars({ parts, weights }: { parts: Record<string, number>; weights?: Record<string, number> | null }) {
  const w: Record<string, number> = weights && Object.keys(weights).length ? weights : { ...WEIGHTS };
  const keys = Array.from(new Set([...Object.keys(w), ...Object.keys(parts)]));
  return (
    <div className="space-y-2">
      {keys.map((k) => {
        const max = Number(w[k] ?? 0);
        const v = Number(parts[k] ?? 0);
        const frac = max > 0 ? Math.max(0, Math.min(1, v / max)) : 0;
        return (
          <div key={k} className="text-xs">
            <div className="mb-0.5 flex justify-between">
              <span className="text-gray-700">{partLabel(k)}</span>
              <span className="tabular-nums text-gray-500">
                {v.toFixed(1).replace(/\.0$/, "")} / {max}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${frac * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ScoreCell({ total, breakdown }: { total: number | null; breakdown: Record<string, number> | null }) {
  if (total == null) return <span className="text-gray-400">—</span>;
  // score_breakdown may be the parts map itself or { parts, weights }.
  const raw = breakdown as unknown as { parts?: Record<string, number>; weights?: Record<string, number> } | null;
  const parts = raw && typeof raw.parts === "object" ? raw.parts! : (breakdown ?? {});
  const weights = raw && typeof raw.weights === "object" ? raw.weights : null;
  const title = Object.entries(parts)
    .map(([k, v]) => `${partLabel(k)}: ${v}`)
    .join("\n");
  return (
    <span className="group relative inline-block" title={title}>
      <span className="cursor-help rounded bg-indigo-50 px-2 py-0.5 text-sm font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">{total}</span>
      {Object.keys(parts).length > 0 && (
        <span className="pointer-events-none absolute right-0 top-full z-30 mt-1 hidden w-60 rounded-md border border-gray-200 bg-white p-3 text-left shadow-lg group-hover:block">
          <span className="mb-2 block text-xs font-semibold text-gray-800">Score breakdown ({total}/100)</span>
          <ScoreBars parts={parts} weights={weights} />
        </span>
      )}
    </span>
  );
}
