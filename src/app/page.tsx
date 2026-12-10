"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DEFAULT_ICP, SEGMENTS, segmentLabel } from "@/lib/constants";
import { ActivityCell, ScoreButton, VerifyFlag, WhyNowLine } from "@/components/fields";
import { fmt } from "@/lib/qualify";
import { api, errMsg } from "@/components/api";
import { TickProgress } from "@/components/TickProgress";
import { useTickLoop } from "@/components/useTickLoop";
import type { CompanyRow } from "@/components/types";
import {
  ArrowDot,
  Card,
  Chip,
  Empty,
  ErrorBox,
  JobStatusBadge,
  Loading,
  Notice,
  PageHeader,
  ScoreRing,
  VerdictBadge,
  btnPrimary,
  btnSecondary,
  fmtDateTime,
  input,
} from "@/components/ui";

type Counts = { companies: number; pass: number; needs_review: number; fail_below_bar: number; fail_no_data: number; drafts_pending: number };
type Status = {
  db: boolean;
  gemini: boolean;
  gmail: boolean;
  auth: boolean;
  counts?: Counts | null;
  jobs?: { pending: number; running: number; done: number; error: number } | null;
};
type PipelineStatus = {
  counts: { pending: number; running: number; done: number; error: number };
  recent: { id: number; company: string; step: string; status: string; error: string | null; updated_at: string | null }[];
};

export default function Dashboard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [jobs, setJobs] = useState<PipelineStatus | null>(null);
  const [jobsErr, setJobsErr] = useState<string | null>(null);

  const [segments, setSegments] = useState<string[]>(DEFAULT_ICP.segments);
  const [bar, setBar] = useState<number>(DEFAULT_ICP.mau_bar);

  const [setupBusy, setSetupBusy] = useState(false);
  const [setupMsg, setSetupMsg] = useState<string | null>(null);
  const [setupErr, setSetupErr] = useState<string | null>(null);

  const [runBusy, setRunBusy] = useState(false);
  const [runMsg, setRunMsg] = useState<string | null>(null);
  const [runErr, setRunErr] = useState<string | null>(null);

  const [discBusy, setDiscBusy] = useState(false);
  const [discRes, setDiscRes] = useState<{ added: { id: number; name: string; segment: string }[]; skipped: unknown } | null>(null);
  const [discErr, setDiscErr] = useState<string | null>(null);

  const [newName, setNewName] = useState("");
  const [newSeg, setNewSeg] = useState<string>(SEGMENTS[0].key);
  const [addBusy, setAddBusy] = useState(false);
  const [addMsg, setAddMsg] = useState<{ id: number; name: string } | null>(null);
  const [addErr, setAddErr] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const s = await api<Status>("/api/status");
      setStatus(s);
      setStatusErr(null);
    } catch (e) {
      setStatusErr(errMsg(e));
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const [top, setTop] = useState<CompanyRow[] | null>(null);
  const loadTop = useCallback(async () => {
    try {
      const r = await api<{ companies: CompanyRow[] }>("/api/companies");
      setTop(
        (r.companies ?? [])
          .filter((c) => c.score_total != null)
          .sort((a, b) => (b.score_total ?? 0) - (a.score_total ?? 0))
          .slice(0, 5),
      );
    } catch {
      setTop([]);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      setJobs(await api<PipelineStatus>("/api/pipeline/status"));
      setJobsErr(null);
    } catch (e) {
      setJobsErr(errMsg(e));
    }
  }, []);

  const refresh = useCallback(() => {
    void loadStatus();
    void loadJobs();
    void loadTop();
  }, [loadStatus, loadJobs, loadTop]);

  const loop = useTickLoop(refresh);

  useLoad(refresh);
  useEffect(() => {
    api<{ segments?: string[]; mau_bar?: number }>("/api/icp")
      .then((icp) => {
        if (Array.isArray(icp.segments) && icp.segments.length) setSegments(icp.segments);
        if (typeof icp.mau_bar === "number" && icp.mau_bar > 0) setBar(icp.mau_bar);
      })
      .catch(() => {
        /* fall back to defaults */
      });
  }, [refresh]);

  // Refresh counts and job list while the loop runs.
  useEffect(() => {
    if (!loop.running) return;
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [loop.running, refresh]);

  async function setup() {
    setSetupBusy(true);
    setSetupErr(null);
    setSetupMsg(null);
    try {
      const r = await api<{ applied: string[]; seeded: number }>("/api/setup", { method: "POST" });
      setSetupMsg(`Database ready. Migrations applied: ${r.applied?.length ? r.applied.join(", ") : "none needed"}. Seed companies added: ${r.seeded ?? 0}.`);
      refresh();
    } catch (e) {
      setSetupErr(errMsg(e));
    } finally {
      setSetupBusy(false);
    }
  }

  async function run(body: Record<string, unknown>) {
    setRunBusy(true);
    setRunErr(null);
    setRunMsg(null);
    try {
      const r = await api<{ run_id: number | string; enqueued: number }>("/api/run", { method: "POST", body });
      setRunMsg(`Run ${r.run_id} started: ${r.enqueued} job${r.enqueued === 1 ? "" : "s"} enqueued.`);
      void loop.start();
    } catch (e) {
      setRunErr(errMsg(e));
    } finally {
      setRunBusy(false);
    }
  }

  async function discover() {
    setDiscBusy(true);
    setDiscErr(null);
    setDiscRes(null);
    try {
      setDiscRes(await api("/api/discover", { method: "POST" }));
      refresh();
    } catch (e) {
      setDiscErr(errMsg(e));
    } finally {
      setDiscBusy(false);
    }
  }

  async function addCompany(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setAddBusy(true);
    setAddErr(null);
    setAddMsg(null);
    try {
      const { id } = await api<{ id: number }>("/api/companies", { method: "POST", body: { name, segment: newSeg } });
      setAddMsg({ id, name });
      setNewName("");
      await run({ company_ids: [id], mau_bar: bar });
    } catch (err) {
      setAddErr(errMsg(err));
    } finally {
      setAddBusy(false);
    }
  }

  const counts = status?.counts ?? null;
  const dbNotReady = !!statusErr || (status != null && (!status.db || !counts));

  const toggleSeg = (k: string) => setSegments((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Qualify Indian BFSI companies by real user scale, then find contacts, score and draft outreach for review."
        actions={
          <button className={btnSecondary} onClick={refresh}>
            Refresh
          </button>
        }
      />

      {/* KPIs */}
      <div data-tour="kpis" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi hero label="Passed" value={counts?.pass} hint={counts ? `of ${counts.companies.toLocaleString("en-IN")} companies` : undefined} href="/shortlist" />
        <Kpi label="Needs review" value={counts?.needs_review} hint="Borderline or low-confidence evidence" href="/shortlist" />
        <Kpi
          label="Below threshold · Insufficient evidence"
          value={counts ? counts.fail_below_bar : undefined}
          valueText={counts ? `${counts.fail_below_bar.toLocaleString("en-IN")} · ${counts.fail_no_data.toLocaleString("en-IN")}` : undefined}
          hint={
            counts
              ? `${counts.fail_below_bar} below the bar (rejected) · ${counts.fail_no_data} insufficient evidence (not a rejection: scale unknown)`
              : undefined
          }
          href="/rejected"
        />
        <Kpi label="Drafts awaiting review" value={counts?.drafts_pending} hint="Nothing is sent automatically" href="/shortlist" />
      </div>

      <Card
        title="Top accounts"
        actions={
          <Link href="/companies" className="text-xs font-medium text-brand-700 hover:underline">
            View all companies →
          </Link>
        }
      >
        {!top ? (
          <Loading />
        ) : top.length === 0 ? (
          <Empty title="No scored companies yet">Run the pipeline; scored companies show up here.</Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {top.map((c, i) => (
              <li key={c.id}>
                <div className="group flex flex-wrap items-start gap-4 rounded-2xl px-2 py-3 transition hover:bg-gray-50 lg:flex-nowrap">
                  <span className="w-5 pt-2 text-sm font-semibold text-gray-400">{i + 1}</span>
                  <ScoreRing value={c.score_total} size={40} stroke={4} />
                  <div className="min-w-0 flex-1 basis-40">
                    <Link href={`/company/${c.id}`} className="block truncate font-medium text-gray-900 hover:text-brand-800 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-gray-500">{segmentLabel(c.segment)}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      <VerdictBadge verdict={c.verdict} />
                      <VerifyFlag show={c.needs_verification} />
                    </div>
                  </div>
                  <div className="w-36 shrink-0">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-gray-400">MAU</div>
                    <ActivityCell f={c.mau_field} />
                  </div>
                  <div className="w-36 shrink-0">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-gray-400">DAU</div>
                    <ActivityCell f={c.dau_field} />
                  </div>
                  <div className="min-w-0 flex-[2] basis-64">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-gray-400">Why now</div>
                    <WhyNowLine detail={c.score_detail} compact />
                  </div>
                  <ScoreButton total={c.score_total} detail={c.score_detail} />
                  <Link href={`/company/${c.id}`} aria-label={`Open ${c.name}`}>
                    <ArrowDot />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Health */}
      <Card title="System status">
        {statusLoading && !status && !statusErr ? (
          <Loading />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {(["db", "gemini", "gmail", "auth"] as const).map((k) => {
                const ok = status?.[k] ?? false;
                const label = { db: "Database", gemini: "Gemini", gmail: "Gmail (Alerts)", auth: "Login" }[k];
                return (
                  <span
                    key={k}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                      ok ? "border-brand-200 bg-brand-50 text-brand-800" : "border-gray-200 bg-gray-50 text-gray-600"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-brand-600" : "bg-gray-400"}`} />
                    {label}: {ok ? "configured" : "not configured"}
                  </span>
                );
              })}
              {status?.jobs && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1 text-xs text-gray-600">
                  Jobs: {status.jobs.pending} pending · {status.jobs.running} running · {status.jobs.done} done · {status.jobs.error} error
                </span>
              )}
            </div>
            <ErrorBox error={statusErr} onRetry={loadStatus} />
            {dbNotReady && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <p className="text-sm text-gray-600">
                  {status && !status.db
                    ? "DATABASE_URL is not configured. Set it in .env.local, then initialize."
                    : "The database is not set up yet (or counts could not be loaded)."}
                </p>
                <button className={btnPrimary} onClick={setup} disabled={setupBusy}>
                  {setupBusy ? "Initializing…" : "Initialize database"}
                </button>
              </div>
            )}
            {setupMsg && <Notice tone="success">{setupMsg}</Notice>}
            <ErrorBox error={setupErr} />
          </>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Run the pipeline" className="lg:col-span-2">
          <div className="space-y-4">
            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700">Segments</span>
                <span className="space-x-3 text-xs">
                  <button className="text-indigo-600 hover:underline" onClick={() => setSegments(SEGMENTS.map((s) => s.key))}>
                    All
                  </button>
                  <button className="text-indigo-600 hover:underline" onClick={() => setSegments([])}>
                    None
                  </button>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {SEGMENTS.map((s) => (
                  <Chip key={s.key} active={segments.includes(s.key)} onClick={() => toggleSeg(s.key)}>
                    {s.label}
                  </Chip>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <label className="text-sm">
                <span className="mb-1 block font-medium text-gray-700">MAU bar</span>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  className={`${input} w-40`}
                  value={Number.isFinite(bar) ? bar : ""}
                  onChange={(e) => setBar(Number(e.target.value))}
                />
                <span className="ml-2 text-xs text-gray-500">= {fmt(bar)} monthly active users</span>
              </label>
              <div className="flex gap-2">
                <button
                  className={btnPrimary}
                  disabled={runBusy || loop.running || segments.length === 0 || !(bar > 0)}
                  onClick={() => run({ segments, mau_bar: bar })}
                >
                  {runBusy ? "Starting…" : loop.running ? "Running…" : "Run pipeline"}
                </button>
                {!loop.running && (jobs?.counts.pending ?? 0) > 0 && (
                  <button className={btnSecondary} onClick={() => void loop.start()} title="Process jobs already in the queue">
                    Resume queue ({jobs?.counts.pending})
                  </button>
                )}
              </div>
            </div>
            {segments.length === 0 && <p className="text-xs text-amber-700">Pick at least one segment.</p>}
            {runMsg && <Notice>{runMsg}</Notice>}
            <ErrorBox error={runErr} />
            <TickProgress loop={loop} />
            {!loop.running && loop.log.length > 0 && (
              <p className="text-sm text-gray-600">
                Results are on the <Link className="text-indigo-600 hover:underline" href="/shortlist">Shortlist</Link> and{" "}
                <Link className="text-indigo-600 hover:underline" href="/rejected">Below threshold</Link> pages.
              </p>
            )}
          </div>
        </Card>

        <div className="space-y-6">
          <Card title="Add a company">
            <form onSubmit={addCompany} className="space-y-3">
              <input className={`${input} w-full`} placeholder="Company name, e.g. Slice" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <select className={`${input} w-full`} value={newSeg} onChange={(e) => setNewSeg(e.target.value)}>
                {SEGMENTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button className={`${btnPrimary} w-full`} disabled={addBusy || loop.running || !newName.trim()}>
                {addBusy ? "Adding…" : "Add and run"}
              </button>
              <p className="text-xs text-gray-500">Adds the company and runs the full pipeline on it alone with the current MAU bar.</p>
            </form>
            {addMsg && (
              <Notice tone="success">
                Added <Link className="font-medium underline" href={`/company/${addMsg.id}`}>{addMsg.name}</Link>; pipeline started.
              </Notice>
            )}
            <ErrorBox error={addErr} />
          </Card>

          <Card title="Discover from charts">
            <p className="mb-3 text-sm text-gray-600">Pull the top India Finance apps from both stores, group them by developer and add new candidates.</p>
            <button className={btnSecondary} onClick={discover} disabled={discBusy}>
              {discBusy ? "Discovering… (can take a minute)" : "Discover from charts"}
            </button>
            <ErrorBox error={discErr} />
            {discRes && (
              <div className="mt-3 text-sm">
                <p className="text-gray-700">
                  Added {discRes.added?.length ?? 0} new compan{(discRes.added?.length ?? 0) === 1 ? "y" : "ies"}
                  {discRes.skipped != null && <>, skipped {Array.isArray(discRes.skipped) ? discRes.skipped.length : String(discRes.skipped)}</>}.
                </p>
                {discRes.added?.length > 0 && (
                  <>
                    <ul className="mt-2 max-h-48 space-y-1 overflow-auto">
                      {discRes.added.map((c) => (
                        <li key={c.id} className="flex items-center justify-between gap-2">
                          <Link className="text-indigo-600 hover:underline" href={`/company/${c.id}`}>
                            {c.name}
                          </Link>
                          <span className="text-xs text-gray-500">{segmentLabel(c.segment)}</span>
                        </li>
                      ))}
                    </ul>
                    <button
                      className={`${btnSecondary} mt-3`}
                      disabled={loop.running}
                      onClick={() => run({ company_ids: discRes.added.map((c) => c.id), mau_bar: bar })}
                    >
                      Run pipeline on these
                    </button>
                  </>
                )}
              </div>
            )}
          </Card>
        </div>
      </div>

      <Card
        title="Recent jobs"
        actions={
          jobs && (
            <span className="text-xs text-gray-500">
              {jobs.counts.pending} pending · {jobs.counts.running} running · {jobs.counts.done} done · {jobs.counts.error} error
            </span>
          )
        }
      >
        <ErrorBox error={jobsErr} onRetry={loadJobs} />
        {!jobs && !jobsErr ? (
          <Loading />
        ) : jobs && jobs.recent.length === 0 ? (
          <Empty title="No jobs yet">Pick segments and press “Run pipeline” to qualify companies.</Empty>
        ) : jobs ? (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="py-2 pr-3">Company</th>
                  <th className="py-2 pr-3">Step</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Updated</th>
                  <th className="py-2">Error</th>
                </tr>
              </thead>
              <tbody>
                {jobs.recent.map((j) => (
                  <tr key={j.id} className="border-t border-gray-100">
                    <td className="py-1.5 pr-3 font-medium text-gray-800">{j.company}</td>
                    <td className="py-1.5 pr-3 text-gray-600">{j.step}</td>
                    <td className="py-1.5 pr-3">
                      <JobStatusBadge status={j.status} />
                    </td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-gray-500">{fmtDateTime(j.updated_at)}</td>
                    <td className="py-1.5 text-xs text-red-600">{j.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>
    </div>
  );
}

function Kpi({
  label,
  value,
  valueText,
  hint,
  href,
  hero = false,
}: {
  label: string;
  value: number | undefined;
  /** Overrides the formatted value, e.g. two counts "3 · 2". */
  valueText?: string;
  hint?: string;
  href: string;
  hero?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group flex h-full flex-col justify-between gap-6 rounded-3xl p-5 transition hover:-translate-y-0.5 hover:shadow-md ${
        hero ? "hero-tile text-white shadow-md" : "border border-gray-200/70 bg-white shadow-xs"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <span className={`text-sm font-medium ${hero ? "text-white/90" : "text-gray-700"}`}>{label}</span>
        <ArrowDot dark={hero} />
      </div>
      <div>
        <div className={`text-4xl font-semibold tracking-tight ${hero ? "text-white" : "text-gray-900"}`}>{valueText ?? (value == null ? "—" : value.toLocaleString("en-IN"))}</div>
        {hint && <div className={`mt-2 text-xs ${hero ? "text-brand-100" : "text-gray-500"}`}>{hint}</div>}
      </div>
    </Link>
  );
}
