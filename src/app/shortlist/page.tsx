"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { SEGMENTS, segmentLabel } from "@/lib/constants";
import { fmt } from "@/lib/qualify";
import { api, errMsg } from "@/components/api";
import { ScoreCell } from "@/components/score";
import type { CompanyRow } from "@/components/types";
import {
  Chip,
  ConfBadge,
  DraftBadge,
  Empty,
  ErrorBox,
  ExtLink,
  Loading,
  PageHeader,
  VerdictBadge,
  btnSecondary,
  pct,
} from "@/components/ui";

type SortKey = "score" | "scale" | "name" | "rank" | "cagr" | "articles";

/** Effective scale: sourced MAU, else precise Play installs (or min installs from the band) ÷ 10 (cumulative downloads → rough actives). */
function scaleOf(c: CompanyRow): number {
  if (c.mau_value != null) return Number(c.mau_value);
  if (c.play_installs_exact != null) return Number(c.play_installs_exact) / 10;
  const m = c.play_installs?.replace(/[,+\s]/g, "").match(/^(\d+(?:\.\d+)?)([KMB])?/i);
  if (m) {
    const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
    return (Number(m[1]) * mult) / 10;
  }
  return -1;
}

const PROXY_LABEL: Record<string, string> = {
  company_reported: "Company reported",
  analytics: "Analytics firm",
  press: "Press",
  install_band: "Install band",
  ratings: "Ratings",
  regulatory: "Regulatory filing",
};
const proxyLabel = (p: string | null) => (p ? (PROXY_LABEL[p] ?? p.replace(/_/g, " ")) : "");

const DOWNLOADS_TIP =
  "Android only (Google Play). Measured from daily snapshots of Play's precise cumulative install count, scaled to 30 days. New downloads, not active users. Needs at least 7 days of snapshots.";

/** "1.2M" · "1.2M (over 12 days)" · "collecting… (day 3 of 7)" */
function downloadsLabel(c: CompanyRow): string {
  const days = c.downloads_days != null ? Number(c.downloads_days) : 0;
  if (c.downloads_per_month == null) return `collecting… (day ${Math.min(days + 1, 7)} of 7)`;
  const v = fmt(Number(c.downloads_per_month));
  return days > 0 && days < 30 ? `${v} (over ${days} days)` : v;
}

export default function ShortlistPage() {
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segs, setSegs] = useState<string[]>([]);
  const [verdict, setVerdict] = useState<"all" | "pass" | "needs_review">("all");
  const [conf, setConf] = useState<"all" | "high" | "medium" | "low">("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: -1 });

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ companies: CompanyRow[] }>("/api/companies?verdict=pass,needs_review");
      setRows(r.companies ?? []);
    } catch (e) {
      setError(errMsg(e));
      setRows((r) => r ?? []);
    }
  }, []);

  useLoad(load);

  const view = useMemo(() => {
    if (!rows) return [];
    const f = rows.filter(
      (c) =>
        (segs.length === 0 || segs.includes(c.segment)) &&
        (verdict === "all" || c.verdict === verdict) &&
        (conf === "all" || c.confidence === conf),
    );
    const val = (c: CompanyRow): number | string => {
      switch (sort.key) {
        case "score":
          return c.score_total ?? -1;
        case "scale":
          return scaleOf(c);
        case "name":
          return c.name.toLowerCase();
        case "rank":
          return c.best_rank == null ? Number.POSITIVE_INFINITY : -c.best_rank; // higher = better
        case "cagr":
          return c.cagr ?? -Infinity;
        case "articles":
          return c.articles_count ?? 0;
      }
    };
    return [...f].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x < y) return -1 * sort.dir;
      if (x > y) return 1 * sort.dir;
      return (b.score_total ?? -1) - (a.score_total ?? -1);
    });
  }, [rows, segs, verdict, conf, sort]);

  const setKey = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }));

  const presentSegs = useMemo(() => new Set((rows ?? []).map((r) => r.segment)), [rows]);

  const th = (children: ReactNode, k?: SortKey, className = "") => (
    <th key={String(children)} className={`whitespace-nowrap px-3 py-2 font-medium ${className}`}>
      {k ? (
        <button className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => setKey(k)}>
          {children}
          <span className="text-[10px] text-gray-400">{sort.key === k ? (sort.dir === -1 ? "▼" : "▲") : "↕"}</span>
        </button>
      ) : (
        children
      )}
    </th>
  );

  return (
    <div>
      <PageHeader
        title="Shortlist"
        subtitle="Companies that pass the MAU bar or need a human check. Every number links to its public source."
        actions={
          <>
            <button
              className={sort.key === "scale" ? `${btnSecondary} border-indigo-400 text-indigo-700` : btnSecondary}
              onClick={() => setSort(sort.key === "scale" ? { key: "score", dir: -1 } : { key: "scale", dir: -1 })}
            >
              {sort.key === "scale" ? "Ranking by scale" : "Rank by scale"}
            </button>
            <button className={btnSecondary} onClick={load}>
              Refresh
            </button>
          </>
        }
      />

      <div className="mb-4 space-y-3 rounded-lg border border-gray-200 bg-white p-3">
        <div className="flex flex-wrap gap-2">
          <Chip active={segs.length === 0} onClick={() => setSegs([])}>
            All segments
          </Chip>
          {SEGMENTS.filter((s) => presentSegs.has(s.key) || segs.includes(s.key)).map((s) => (
            <Chip key={s.key} active={segs.includes(s.key)} onClick={() => setSegs((x) => (x.includes(s.key) ? x.filter((y) => y !== s.key) : [...x, s.key]))}>
              {s.label}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-gray-600">Verdict</span>
            <select className="rounded-md border border-gray-300 px-2 py-1 text-sm" value={verdict} onChange={(e) => setVerdict(e.target.value as typeof verdict)}>
              <option value="all">All</option>
              <option value="pass">Pass</option>
              <option value="needs_review">Needs review</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-gray-600">Confidence</span>
            <select className="rounded-md border border-gray-300 px-2 py-1 text-sm" value={conf} onChange={(e) => setConf(e.target.value as typeof conf)}>
              <option value="all">All</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
          <span className="ml-auto self-center text-xs text-gray-500">
            {rows ? `${view.length} of ${rows.length} shown` : ""}
          </span>
        </div>
      </div>

      <ErrorBox error={error} onRetry={load} />
      {rows == null ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty title="No qualified companies yet">
          Go to the <Link className="text-indigo-600 hover:underline" href="/">Dashboard</Link> and press “Run pipeline”. Companies that clear the MAU bar will appear here.
        </Empty>
      ) : view.length === 0 ? (
        <Empty title="No companies match these filters">Clear a filter to see more.</Empty>
      ) : (
        <div data-tour="shortlist-table" className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                {th("Company", "name")}
                {th("MAU estimate", "scale")}
                {th("Play / iOS")}
                {th("Store rank", "rank")}
                {th("Verdict")}
                {th("CAGR", "cagr")}
                {th("Articles", "articles")}
                {th("Top signal")}
                {th("Contact")}
                {th("Score", "score", "text-right")}
                {th("Draft")}
              </tr>
            </thead>
            <tbody>
              {view.map((c) => (
                <tr key={c.id} className="border-b border-gray-100 align-top last:border-0 hover:bg-gray-50/60">
                  <td className="px-3 py-2.5">
                    <Link data-tour="shortlist-company-link" href={`/company/${c.id}`} className="font-medium text-gray-900 hover:text-indigo-700 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-gray-500">{segmentLabel(c.segment)}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-semibold text-gray-900">{c.mau_value != null ? fmt(Number(c.mau_value)) : (c.mau_band ?? "—")}</span>
                      {c.mau_metric && <span className="text-xs text-gray-500">{c.mau_metric}</span>}
                      <ConfBadge confidence={c.confidence} />
                    </div>
                    {c.modeled_mau && (
                      <div className="unverified mt-0.5 text-xs text-violet-700" title={`Modeled from store and engagement signals: ${fmt(c.modeled_mau.low)} – ${fmt(c.modeled_mau.high)} (${c.modeled_conf ?? "low"} confidence). Not a published figure.`}>
                        ~{fmt(c.modeled_mau.value)} MAU modeled{c.modeled_dau ? ` · ~${fmt(c.modeled_dau.value)} DAU` : ""}
                      </div>
                    )}
                    <div className="text-xs text-gray-500">
                      {proxyLabel(c.mau_proxy)}
                      {c.mau_as_of && <> · {c.mau_as_of}</>}
                      {c.mau_source_url && (
                        <>
                          {" · "}
                          <ExtLink href={c.mau_source_url}>source</ExtLink>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-gray-700">
                    {c.play_installs_exact != null ? (
                      <div title={`Precise Google Play count; page label ${c.play_installs ?? "—"}`}>
                        Play: {fmt(Number(c.play_installs_exact))} installs
                      </div>
                    ) : (
                      <div>Play: {c.play_installs ?? "—"}</div>
                    )}
                    <div title={DOWNLOADS_TIP}>
                      Downloads/mo:{" "}
                      <span className={c.downloads_per_month == null ? "text-gray-400" : ""}>{downloadsLabel(c)}</span>
                    </div>
                    <div>iOS: {c.ios_ratings != null ? `${fmt(Number(c.ios_ratings))} ratings` : "—"}</div>
                    <div title="Engagement / DAU proxy: English Play reviews per day, last 30 days. Not a user count.">
                      Reviews/day: {c.review_per_day != null ? Number(c.review_per_day).toLocaleString("en-IN") : "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs">
                    {c.best_rank != null ? (
                      <>
                        <span className="font-semibold text-gray-900">#{c.best_rank}</span>
                        {c.best_rank_chart && <div className="text-gray-500">{c.best_rank_chart}</div>}
                      </>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <VerdictBadge verdict={c.verdict} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-gray-700">{c.cagr != null ? pct(Number(c.cagr)) : "—"}</td>
                  <td className="px-3 py-2.5 text-gray-700">{c.articles_count ?? 0}</td>
                  <td className="max-w-56 px-3 py-2.5 text-xs">
                    {c.top_signal ? (
                      <>
                        <span className="font-medium text-gray-600">{c.top_signal.type.replace(/_/g, " ")}: </span>
                        <ExtLink href={c.top_signal.url}>{c.top_signal.summary}</ExtLink>
                      </>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="max-w-48 px-3 py-2.5 text-xs">
                    {c.contact ? (
                      <>
                        <ExtLink href={c.contact.source_url} className="font-medium">
                          {c.contact.full_name}
                        </ExtLink>
                        <div className="text-gray-500">{c.contact.title}</div>
                      </>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <ScoreCell total={c.score_total} breakdown={c.score_breakdown} />
                  </td>
                  <td className="px-3 py-2.5">
                    <DraftBadge status={c.draft_status} />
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
