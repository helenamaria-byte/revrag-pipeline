"use client";

import { useLoad } from "@/components/useLoad";
import { useCallback, useState } from "react";
import { DEFAULT_ICP, SEGMENTS, type Icp } from "@/lib/constants";
import { fmt } from "@/lib/qualify";
import { WEIGHTS } from "@/lib/scoring";
import { api, errMsg } from "@/components/api";
import { WEIGHT_INFO } from "@/components/score";
import { Card, Chip, ErrorBox, Loading, Notice, PageHeader, btnPrimary, btnSecondary, input } from "@/components/ui";

export default function IcpPage() {
  const [icp, setIcp] = useState<Icp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<Partial<Icp>>("/api/icp");
      setIcp({ ...DEFAULT_ICP, ...r });
    } catch (e) {
      setError(`${errMsg(e)} — showing defaults.`);
      setIcp((c) => c ?? { ...DEFAULT_ICP });
    }
  }, []);

  useLoad(load);

  async function save() {
    if (!icp) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const r = await api<Partial<Icp>>("/api/icp", { method: "POST", body: icp });
      setIcp({ ...DEFAULT_ICP, ...icp, ...r });
      setSaved(true);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  }

  const total = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Ideal customer profile" subtitle="Who the pipeline looks for, and how every fit score is computed." />
      <ErrorBox error={error} onRetry={load} />
      {!icp ? (
        <Loading />
      ) : (
        <Card title="Targeting">
          <div className="space-y-5">
            <div>
              <div className="mb-1 text-sm font-medium text-gray-700">Geography</div>
              <div className="text-sm text-gray-600">{icp.geography}</div>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">Segments</span>
                <span className="space-x-3 text-xs">
                  <button className="text-indigo-600 hover:underline" onClick={() => setIcp({ ...icp, segments: SEGMENTS.map((s) => s.key) })}>
                    All
                  </button>
                  <button className="text-indigo-600 hover:underline" onClick={() => setIcp({ ...icp, segments: [] })}>
                    None
                  </button>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {SEGMENTS.map((s) => (
                  <Chip
                    key={s.key}
                    active={icp.segments.includes(s.key)}
                    onClick={() =>
                      setIcp({ ...icp, segments: icp.segments.includes(s.key) ? icp.segments.filter((x) => x !== s.key) : [...icp.segments, s.key] })
                    }
                  >
                    {s.label}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">MAU bar</span>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  className={`${input} w-44`}
                  value={icp.mau_bar}
                  onChange={(e) => setIcp({ ...icp, mau_bar: Number(e.target.value) })}
                />
                <span className="mt-1 block text-xs text-gray-500">{fmt(icp.mau_bar)} monthly active users to pass.</span>
              </label>
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">Rank boost: top N</span>
                <input
                  type="number"
                  min={0}
                  className={`${input} w-32`}
                  value={icp.rank_boost_top_n}
                  onChange={(e) => setIcp({ ...icp, rank_boost_top_n: Number(e.target.value) })}
                />
                <span className="mt-1 block max-w-xs text-xs text-gray-500">
                  A top-N India Finance chart rank raises confidence one level. It never qualifies a company on its own.
                </span>
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button className={btnPrimary} onClick={save} disabled={saving || icp.segments.length === 0 || !(icp.mau_bar > 0)}>
                {saving ? "Saving…" : "Save ICP"}
              </button>
              <button className={btnSecondary} onClick={() => setIcp({ ...DEFAULT_ICP })}>
                Reset to defaults
              </button>
            </div>
            {saved && <Notice tone="success">Saved. New runs use these settings; rerun companies to re-qualify them.</Notice>}
          </div>
        </Card>
      )}

      <Card title={`Fit score weights (total ${total})`} actions={<span className="text-xs text-gray-500">Read-only; defined in src/lib/scoring.ts</span>}>
        <div className="divide-y divide-gray-100">
          {(Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).map((k) => (
            <div key={k} className="flex gap-4 py-3">
              <div className="w-40 shrink-0">
                <div className="text-sm font-medium text-gray-800">{WEIGHT_INFO[k]?.label ?? k}</div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-indigo-500" style={{ width: `${(WEIGHTS[k] / Math.max(...Object.values(WEIGHTS))) * 100}%` }} />
                </div>
              </div>
              <div className="w-12 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">{WEIGHTS[k]}</div>
              <p className="text-sm text-gray-600">{WEIGHT_INFO[k]?.explain}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
