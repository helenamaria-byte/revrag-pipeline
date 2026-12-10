"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { SEGMENTS, segmentLabel } from "@/lib/constants";
import { QUAL_INFO, QUAL_STATUSES, isQualStatus, qualStatus, type QualStatus } from "@/lib/labels";
import { EVIDENCE_QUALITY_LABEL } from "@/lib/card-fields";
import { api, errMsg } from "@/components/api";
import type { CompanyRow, EvidenceQuality } from "@/components/types";
import { useLoad } from "@/components/useLoad";
import { ActivityCell, ActivitySlot, EvidenceQualityTag, ScoreButton, SupportingEvidence, VerifyFlag, WhyNowLine } from "@/components/fields";
import { Chip, Empty, ErrorBox, Loading, PageHeader, ScoreRing, Tabs, VerdictBadge, input, pct } from "@/components/ui";

type StatusTab = "all" | QualStatus;
type SortKey = "score" | "mau" | "dau" | "why_now" | "name";
type View = "table" | "cards";

const STATUS_TABS: { key: StatusTab; label: string }[] = [{ key: "all", label: "All" }, ...QUAL_STATUSES.map((s) => ({ key: s, label: QUAL_INFO[s].label }))];
const QUALITIES: EvidenceQuality[] = ["reported", "product_proxy", "modeled", "none"];
const SORTS: { key: SortKey; label: string }[] = [
  { key: "score", label: "Score" },
  { key: "mau", label: "MAU" },
  { key: "dau", label: "DAU" },
  { key: "why_now", label: "Why-now points" },
  { key: "name", label: "Name" },
];

// ---- view preference (table default), persisted in localStorage
const VIEW_KEY = "companies.view";
const viewListeners = new Set<() => void>();
function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "cards" ? "cards" : "table";
  } catch {
    return "table";
  }
}
function writeView(v: View) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* private mode: keep in memory only */
  }
  viewListeners.forEach((l) => l());
}
function subscribeView(l: () => void) {
  viewListeners.add(l);
  return () => viewListeners.delete(l);
}

function sortValue(c: CompanyRow, k: SortKey): number | string {
  switch (k) {
    case "name":
      return c.name.toLowerCase();
    case "mau":
      return c.mau_field?.value ?? -1;
    case "dau":
      return c.dau_field?.value ?? -1;
    case "why_now":
      return c.score_detail?.parts.why_now ?? -1;
    default:
      return c.score_total ?? -1;
  }
}

function CompaniesInner() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? "/companies";
  const q = (params?.get("q") ?? "").trim().toLowerCase();
  const statusParam = params?.get("status") ?? "all";
  const status: StatusTab = isQualStatus(statusParam) ? statusParam : "all";
  const [rows, setRows] = useState<CompanyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seg, setSeg] = useState<string[]>([]);
  const [quality, setQuality] = useState<"all" | EvidenceQuality>("all");
  const [verifyOnly, setVerifyOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "score", dir: -1 });
  const view = useSyncExternalStore(subscribeView, readView, () => "table" as View);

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

  // Status lives in the URL so other pages can link to a filter (e.g. /companies?status=insufficient_evidence).
  const setStatus = (s: StatusTab) => {
    const sp = new URLSearchParams(params?.toString() ?? "");
    if (s === "all") sp.delete("status");
    else sp.set("status", s);
    router.replace(`${pathname}${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
  };

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: rows?.length ?? 0 };
    for (const r of rows ?? []) m[qualStatus(r.verdict)] = (m[qualStatus(r.verdict)] ?? 0) + 1;
    return m;
  }, [rows]);
  const verifyCount = useMemo(() => (rows ?? []).filter((r) => r.needs_verification).length, [rows]);

  const shown = useMemo(() => {
    if (!rows) return [];
    const out = rows.filter(
      (c) =>
        (seg.length === 0 || seg.includes(c.segment)) &&
        (status === "all" || qualStatus(c.verdict) === status) &&
        (quality === "all" || c.evidence_quality === quality) &&
        (!verifyOnly || c.needs_verification) &&
        (!q || c.name.toLowerCase().includes(q) || segmentLabel(c.segment).toLowerCase().includes(q)),
    );
    return out.sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      if (x < y) return -sort.dir;
      if (x > y) return sort.dir;
      return (b.score_total ?? -1) - (a.score_total ?? -1);
    });
  }, [rows, seg, status, quality, verifyOnly, sort, q]);

  const setKey = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }));
  const toggleSeg = (k: string) => setSeg((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));
  const presentSegs = rows ? SEGMENTS.filter((s) => rows.some((r) => r.segment === s.key)) : [];

  const th = (label: ReactNode, k?: SortKey, className = "") => (
    <th className={`whitespace-nowrap px-3 py-2 font-medium ${className}`}>
      {k ? (
        <button className="inline-flex items-center gap-1 hover:text-gray-900" onClick={() => setKey(k)}>
          {label}
          <span className="text-[10px] text-gray-400">{sort.key === k ? (sort.dir === -1 ? "▼" : "▲") : "↕"}</span>
        </button>
      ) : (
        label
      )}
    </th>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Companies"
        subtitle={rows ? `${shown.length} of ${rows.length} companies${q ? ` matching “${q}” (top-bar search)` : ""}` : "Every company in the pipeline."}
        actions={
          <div className="flex rounded-full border border-gray-200 bg-white p-1 text-sm shadow-xs" role="group" aria-label="View">
            {(["table", "cards"] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => writeView(v)}
                aria-pressed={view === v}
                className={`rounded-full px-3 py-1 font-medium capitalize transition ${view === v ? "bg-brand-800 text-white" : "text-gray-600 hover:text-gray-900"}`}
              >
                {v}
              </button>
            ))}
          </div>
        }
      />

      <div className="space-y-3 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
        <Tabs
          tabs={STATUS_TABS.map((t) => ({
            key: t.key,
            label: (
              <span title={t.key === "all" ? undefined : QUAL_INFO[t.key].explain}>
                {t.label}
                {rows && <span className="ml-1 text-xs opacity-70">{counts[t.key] ?? 0}</span>}
              </span>
            ),
          }))}
          value={status}
          onChange={setStatus}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select className={input} value={quality} onChange={(e) => setQuality(e.target.value as typeof quality)} aria-label="Evidence quality">
            <option value="all">Evidence: any</option>
            {QUALITIES.map((k) => (
              <option key={k} value={k}>
                Evidence: {EVIDENCE_QUALITY_LABEL[k]}
              </option>
            ))}
          </select>
          <select
            className={input}
            value={`${sort.key}:${sort.dir}`}
            onChange={(e) => {
              const [k, d] = e.target.value.split(":");
              setSort({ key: k as SortKey, dir: Number(d) as 1 | -1 });
            }}
            aria-label="Sort"
          >
            {SORTS.flatMap((s) =>
              s.key === "name"
                ? [{ v: "name:1", l: "Sort: name A–Z" }, { v: "name:-1", l: "Sort: name Z–A" }]
                : [{ v: `${s.key}:-1`, l: `Sort: ${s.label} (high first)` }, { v: `${s.key}:1`, l: `Sort: ${s.label} (low first)` }],
            ).map((o) => (
              <option key={o.v} value={o.v}>
                {o.l}
              </option>
            ))}
          </select>
          <Chip active={verifyOnly} onClick={() => setVerifyOnly((v) => !v)}>
            Needs verification{rows ? ` · ${verifyCount}` : ""}
          </Chip>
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
            "Clear a filter or the top-bar search."
          )}
        </Empty>
      ) : view === "cards" ? (
        <div data-tour="companies-grid" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <CompanyTile key={c.id} c={c} />
          ))}
        </div>
      ) : (
        <div data-tour="companies-grid" className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                {th("Company", "name")}
                {th("Qualification")}
                {th("MAU", "mau")}
                {th("DAU", "dau")}
                {th("Why now", "why_now")}
                {th("Score", "score", "text-right")}
                {th("Next action")}
              </tr>
            </thead>
            <tbody>
              {shown.map((c, i) => (
                <tr key={c.id} className="border-b border-gray-100 align-top last:border-0 hover:bg-gray-50/60">
                  <td className="px-3 py-2.5">
                    <Link href={`/company/${c.id}`} className="font-medium text-gray-900 hover:text-indigo-700 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-gray-500">{segmentLabel(c.segment)}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <VerdictBadge verdict={c.verdict} />
                      <VerifyFlag show={c.needs_verification} />
                      <EvidenceQualityTag q={c.evidence_quality} />
                    </div>
                  </td>
                  <td className="max-w-52 px-3 py-2.5" {...(i === 0 ? { "data-tour": "company-scale" } : {})}>
                    <ActivityCell f={c.mau_field} />
                  </td>
                  <td className="max-w-52 px-3 py-2.5">
                    <ActivityCell f={c.dau_field} />
                  </td>
                  <td className="min-w-64 max-w-sm px-3 py-2.5">
                    <WhyNowLine detail={c.score_detail} compact />
                    {c.top_pain && (
                      <div className="mt-0.5 text-[11px] text-gray-500" title="Share of classified 1–2★ Play reviews mentioning this theme">
                        Top pain: <span className="font-medium text-gray-700">{c.top_pain.label}</span> · {pct(c.top_pain.share)} of low-star reviews
                        {c.top_pain.count != null && c.top_pain.total ? ` (${c.top_pain.count} of ${c.top_pain.total})` : ""}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <ScoreButton total={c.score_total} detail={c.score_detail} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-gray-700">{c.next_action ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CompanyTile({ c }: { c: CompanyRow }) {
  return (
    <div className="group flex flex-col gap-4 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs transition hover:border-brand-200 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href={`/company/${c.id}`} className="block truncate text-base font-semibold text-gray-900 hover:text-brand-800 hover:underline">
            {c.name}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">{segmentLabel(c.segment)}</span>
            <VerdictBadge verdict={c.verdict} />
            <VerifyFlag show={c.needs_verification} />
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
          <ScoreRing value={c.score_total} size={44} />
          <ScoreButton total={c.score_total} detail={c.score_detail} />
        </div>
      </div>

      <div data-tour="company-scale" className="grid grid-cols-2 gap-3 text-sm">
        <ActivitySlot f={c.mau_field} metric="MAU" />
        <ActivitySlot f={c.dau_field} metric="DAU" />
      </div>
      <SupportingEvidence items={c.supporting} />

      <div className="rounded-2xl border border-gray-100 px-3 py-2">
        <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-gray-500">Why now</div>
        <WhyNowLine detail={c.score_detail} compact />
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
        <span>
          Next: <span className="font-medium text-gray-800">{c.next_action ?? "—"}</span>
        </span>
        <span>
          Contacts: <span className="font-medium text-gray-800">{c.contacts_count ?? (c.contact ? "1+" : 0)}</span>
        </span>
        {c.top_pain && (
          <span title="Share of classified 1–2★ Play reviews mentioning this theme">
            Top pain: <span className="font-medium text-gray-800">{c.top_pain.label}</span>{" "}
            · {pct(c.top_pain.share)} of low-star reviews{c.top_pain.count != null && c.top_pain.total ? ` (${c.top_pain.count} of ${c.top_pain.total})` : ""}
          </span>
        )}
      </div>
    </div>
  );
}

export default function CompaniesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <CompaniesInner />
    </Suspense>
  );
}
