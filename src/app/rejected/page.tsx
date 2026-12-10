"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { SEGMENTS, segmentLabel } from "@/lib/constants";
import { api, errMsg } from "@/components/api";
import type { CompanyRow } from "@/components/types";
import { ActivityCell, VerifyFlag } from "@/components/fields";
import { QUAL_INFO } from "@/lib/labels";
import { Chip, Empty, ErrorBox, ExtLink, Loading, Notice, PageHeader, VerdictBadge, btnSecondary } from "@/components/ui";

export default function RejectedPage() {
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segs, setSegs] = useState<string[]>([]);
  const [insufficient, setInsufficient] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      // Only "Below threshold" is a rejection; insufficient evidence is counted here and listed on Companies.
      const r = await api<{ companies: CompanyRow[] }>("/api/companies?verdict=fail_below_bar,fail_no_data");
      const all = r.companies ?? [];
      setRows(all.filter((c) => c.verdict === "fail_below_bar"));
      setInsufficient(all.filter((c) => c.verdict === "fail_no_data").length);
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
        .filter((c) => segs.length === 0 || segs.includes(c.segment))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [rows, segs],
  );

  return (
    <div>
      <PageHeader
        title="Below threshold"
        subtitle="Companies whose current evidence shows scale under the ICP MAU bar. Each verdict carries its reason and evidence."
        actions={
          <button className={btnSecondary} onClick={load}>
            Refresh
          </button>
        }
      />
      {insufficient != null && insufficient > 0 && (
        <Notice>
          {insufficient} compan{insufficient === 1 ? "y has" : "ies have"} <span className="font-medium">{QUAL_INFO.insufficient_evidence.label.toLowerCase()}</span>: no usable public
          scale figure was found. That is not a rejection, so they are not listed here.{" "}
          <Link className="font-medium text-indigo-700 underline" href="/companies?status=insufficient_evidence">
            Review them on Companies →
          </Link>
        </Notice>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 bg-white p-3">
        <Chip active={segs.length === 0} onClick={() => setSegs([])}>
          All segments
        </Chip>
        {SEGMENTS.filter((s) => present.has(s.key) || segs.includes(s.key)).map((s) => (
          <Chip key={s.key} active={segs.includes(s.key)} onClick={() => setSegs((x) => (x.includes(s.key) ? x.filter((y) => y !== s.key) : [...x, s.key]))}>
            {s.label}
          </Chip>
        ))}
      </div>

      <ErrorBox error={error} onRetry={load} />
      {rows == null ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty title="No company is below the threshold">
          Run the pipeline from the <Link className="text-indigo-600 hover:underline" href="/">Dashboard</Link>. Companies whose evidence shows scale under the bar will be listed here with the reason.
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
                <th className="px-3 py-2 font-medium">Qualification</th>
                <th className="px-3 py-2 font-medium">MAU</th>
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
                    <div className="flex flex-col items-start gap-1">
                      <VerdictBadge verdict={c.verdict} />
                      <VerifyFlag show={c.needs_verification} />
                    </div>
                  </td>
                  <td className="max-w-52 px-3 py-2.5">
                    <ActivityCell f={c.mau_field} />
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
