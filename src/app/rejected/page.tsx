"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { SEGMENTS, segmentLabel } from "@/lib/constants";
import { api, errMsg } from "@/components/api";
import type { CompanyRow } from "@/components/types";
import { Chip, Empty, ErrorBox, ExtLink, Loading, PageHeader, VerdictBadge, btnSecondary } from "@/components/ui";

export default function RejectedPage() {
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segs, setSegs] = useState<string[]>([]);
  const [verdict, setVerdict] = useState<"all" | "fail_below_bar" | "fail_no_data">("all");

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ companies: CompanyRow[] }>("/api/companies?verdict=fail_below_bar,fail_no_data");
      setRows(r.companies ?? []);
    } catch (e) {
      setError(errMsg(e));
      setRows((r) => r ?? []);
    }
  }, []);

  useLoad(load);

  const present = useMemo(() => new Set((rows ?? []).map((r) => r.segment)), [rows]);
  const view = useMemo(
    () =>
      (rows ?? [])
        .filter((c) => (segs.length === 0 || segs.includes(c.segment)) && (verdict === "all" || c.verdict === verdict))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [rows, segs, verdict],
  );

  return (
    <div>
      <PageHeader
        title="Rejected"
        subtitle="Companies below the MAU bar, or with no public scale data. Each verdict carries its reason and evidence."
        actions={
          <button className={btnSecondary} onClick={load}>
            Refresh
          </button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-3">
        <Chip active={segs.length === 0} onClick={() => setSegs([])}>
          All segments
        </Chip>
        {SEGMENTS.filter((s) => present.has(s.key) || segs.includes(s.key)).map((s) => (
          <Chip key={s.key} active={segs.includes(s.key)} onClick={() => setSegs((x) => (x.includes(s.key) ? x.filter((y) => y !== s.key) : [...x, s.key]))}>
            {s.label}
          </Chip>
        ))}
        <select className="ml-auto rounded-md border border-gray-300 px-2 py-1 text-sm" value={verdict} onChange={(e) => setVerdict(e.target.value as typeof verdict)}>
          <option value="all">All reasons</option>
          <option value="fail_below_bar">Below bar</option>
          <option value="fail_no_data">No public data found</option>
        </select>
      </div>

      <ErrorBox error={error} onRetry={load} />
      {rows == null ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty title="Nothing rejected yet">
          Run the pipeline from the <Link className="text-indigo-600 hover:underline" href="/">Dashboard</Link>. Companies that fail the bar or have no public data will be listed here with the reason.
        </Empty>
      ) : view.length === 0 ? (
        <Empty title="No companies match these filters" />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2 font-medium">Company</th>
                <th className="px-3 py-2 font-medium">Segment</th>
                <th className="px-3 py-2 font-medium">Verdict</th>
                <th className="px-3 py-2 font-medium">Reason</th>
                <th className="px-3 py-2 font-medium">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {view.map((c) => (
                <tr key={c.id} className="border-b border-gray-100 align-top last:border-0">
                  <td className="px-3 py-2.5">
                    <Link href={`/company/${c.id}`} className="font-medium text-gray-900 hover:text-indigo-700 hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-gray-600">{segmentLabel(c.segment)}</td>
                  <td className="px-3 py-2.5">
                    <VerdictBadge verdict={c.verdict} />
                  </td>
                  <td className="max-w-xl px-3 py-2.5 text-gray-700">{c.reason ?? "—"}</td>
                  <td className="px-3 py-2.5 text-xs">
                    {c.mau_source_url ? <ExtLink href={c.mau_source_url} /> : <span className="text-gray-400">none</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
