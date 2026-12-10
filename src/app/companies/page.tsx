"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { SEGMENTS, segmentLabel } from "@/lib/constants";
import { fmt } from "@/lib/qualify";
import { api, errMsg } from "@/components/api";
import type { CompanyRow } from "@/components/types";
import { useLoad } from "@/components/useLoad";
import { Chip, Empty, ErrorBox, KindLabel, Loading, PageHeader, ScoreRing, Tabs, VerdictBadge, input, pct, proxyKind } from "@/components/ui";

type VerdictTab = "all" | "pass" | "needs_review" | "fail" | "not_run";
type SortKey = "score" | "scale" | "name";

const VERDICT_TABS: { key: VerdictTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "pass", label: "Pass" },
  { key: "needs_review", label: "Needs review" },
  { key: "fail", label: "Fail" },
  { key: "not_run", label: "Not run" },
];

function matchVerdict(c: CompanyRow, t: VerdictTab) {
  if (t === "all") return true;
  if (t === "fail") return c.verdict === "fail_below_bar" || c.verdict === "fail_no_data";
  if (t === "not_run") return !c.verdict;
  return c.verdict === t;
}

function CompaniesInner() {
  const params = useSearchParams();
  const q = (params?.get("q") ?? "").trim().toLowerCase();
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seg, setSeg] = useState<string[]>([]);
  const [verdict, setVerdict] = useState<VerdictTab>("all");
  const [sort, setSort] = useState<SortKey>("score");
  const [localQ, setLocalQ] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await api<{ companies: CompanyRow[] }>("/api/companies");
      setRows(r.companies ?? []);
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);
  useLoad(load);

  const shown = useMemo(() => {
    if (!rows) return [];
    const needle = [q, localQ.trim().toLowerCase()].filter(Boolean);
    const out = rows.filter(
      (c) =>
        (seg.length === 0 || seg.includes(c.segment)) &&
        matchVerdict(c, verdict) &&
        needle.every((n) => c.name.toLowerCase().includes(n) || segmentLabel(c.segment).toLowerCase().includes(n)),
    );
    out.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "scale") return (b.mau_value ?? -1) - (a.mau_value ?? -1);
      return (b.score_total ?? -1) - (a.score_total ?? -1);
    });
    return out;
  }, [rows, seg, verdict, sort, q, localQ]);

  const toggleSeg = (k: string) => setSeg((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const presentSegs = rows ? SEGMENTS.filter((s) => rows.some((r) => r.segment === s.key)) : [];

  return (
    <div className="space-y-6">
      <PageHeader title="Companies" subtitle={rows ? `${shown.length} of ${rows.length} companies` : "Every company in the pipeline, as tiles."} />

      <div className="space-y-4 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs tabs={VERDICT_TABS} value={verdict} onChange={setVerdict} />
          <div className="flex flex-wrap items-center gap-2">
            <input className={`${input} w-56`} placeholder="Filter by name…" value={localQ} onChange={(e) => setLocalQ(e.target.value)} />
            <select className={input} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
              <option value="score">Sort: score</option>
              <option value="scale">Sort: scale</option>
              <option value="name">Sort: name</option>
            </select>
          </div>
        </div>
        {presentSegs.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Chip active={seg.length === 0} onClick={() => setSeg([])}>
              All segments
            </Chip>
            {presentSegs.map((s) => (
              <Chip key={s.key} active={seg.includes(s.key)} onClick={() => toggleSeg(s.key)}>
                {s.label}
              </Chip>
            ))}
          </div>
        )}
        {q && (
          <p className="text-xs text-gray-500">
            Search from the top bar: <span className="font-medium text-gray-800">“{q}”</span>
          </p>
        )}
      </div>

      <ErrorBox error={error} onRetry={load} />
      {!rows && !error ? (
        <Loading />
      ) : rows && shown.length === 0 ? (
        <Empty title={rows.length === 0 ? "No companies yet" : "No companies match these filters"}>
          {rows.length === 0 ? (
            <>
              Add or discover companies from the{" "}
              <Link href="/" className="text-brand-700 hover:underline">
                Dashboard
              </Link>
              .
            </>
          ) : (
            "Clear a filter or the search box."
          )}
        </Empty>
      ) : (
        <div data-tour="companies-grid" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <CompanyTile key={c.id} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}

function CompanyTile({ c }: { c: CompanyRow }) {
  const scaleLabel = c.mau_metric ? c.mau_metric.toUpperCase() : "Scale";
  const scaleValue = c.mau_value != null ? fmt(c.mau_value) : c.mau_band;
  const dau = c.stickiness != null && c.mau_value != null && /mau/i.test(c.mau_metric ?? "") ? c.stickiness * c.mau_value : null;
  return (
    <Link
      href={`/company/${c.id}`}
      className="group flex flex-col gap-4 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-gray-900 group-hover:text-brand-800">{c.name}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{segmentLabel(c.segment)}</span>
            <VerdictBadge verdict={c.verdict} />
          </div>
        </div>
        <ScoreRing value={c.score_total} size={48} />
      </div>

      <div data-tour="company-scale" className="grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-2xl bg-gray-50 p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
            {scaleLabel}
            {scaleValue && <KindLabel kind={proxyKind(c.mau_proxy)} />}
          </div>
          <div className="mt-1 text-lg font-semibold text-gray-900">{scaleValue ?? <span className="text-sm font-normal text-gray-400">no public data</span>}</div>
          {c.modeled_mau && (
            <div className="unverified text-[11px] text-violet-700" title={`Range ${fmt(c.modeled_mau.low)} – ${fmt(c.modeled_mau.high)}, ${c.modeled_conf ?? "low"} confidence`}>
              ~{fmt(c.modeled_mau.value)} MAU modeled
            </div>
          )}
        </div>
        <div className="rounded-2xl bg-gray-50 p-3">
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
            DAU
            {dau != null ? <KindLabel kind="reported" /> : c.modeled_dau ? <span className="unverified rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700">modeled</span> : null}
          </div>
          <div className="mt-1 text-lg font-semibold text-gray-900">
            {dau != null ? fmt(Math.round(dau)) : c.modeled_dau ? (<><span className="unverified">~{fmt(c.modeled_dau.value)}</span><span className="verified-alt text-sm font-normal text-gray-400">DAU not published</span></>) : <span className="text-sm font-normal text-gray-400">DAU not published</span>}
          </div>
          {dau != null && <div className="text-[11px] text-gray-500">published · DAU/MAU {pct(c.stickiness)}</div>}
          {dau == null && c.modeled_dau && (
            <div className="unverified text-[11px] text-gray-500">
              range {fmt(c.modeled_dau.low)} – {fmt(c.modeled_dau.high)} · {c.modeled_conf ?? "low"}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
        <span>
          Reviews/day: <span className="font-medium text-gray-800">{c.review_per_day != null ? Number(c.review_per_day).toFixed(1) : "—"}</span>
        </span>
        <span>
          Contacts: <span className="font-medium text-gray-800">{c.contacts_count ?? (c.contact ? "1+" : 0)}</span>
        </span>
        {c.avg_stars != null && (
          <span>
            ★ <span className="font-medium text-gray-800">{Number(c.avg_stars).toFixed(1)}</span>
          </span>
        )}
      </div>

      {c.top_pain && (
        <div className="mt-auto flex items-center gap-2 text-xs">
          <span className="text-gray-500">Top pain</span>
          <span className="rounded-full bg-red-50 px-2.5 py-0.5 font-medium text-red-700 ring-1 ring-inset ring-red-100">
            {c.top_pain.label} · {pct(c.top_pain.share)}
          </span>
        </div>
      )}
    </Link>
  );
}

export default function CompaniesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CompaniesInner />
    </Suspense>
  );
}
