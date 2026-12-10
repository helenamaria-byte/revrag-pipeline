"use client";

import { useLoad } from "./useLoad";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PIPELINE_STAGES, segmentLabel } from "@/lib/constants";
import { fmt } from "@/lib/qualify";
import { WEIGHTS } from "@/lib/scoring";
import { api, errMsg } from "./api";
import { DraftEditor } from "./DraftEditor";
import { GrowthSection } from "./GrowthChart";
import { ScoreBars } from "./score";
import { TickProgress } from "./TickProgress";
import type { CompanyDetail, Draft } from "./types";
import { num } from "./types";
import { useTickLoop } from "./useTickLoop";
import {
  Badge,
  Card,
  ConfBadge,
  Empty,
  ErrorBox,
  ExtLink,
  JobStatusBadge,
  Loading,
  Notice,
  VerdictBadge,
  btnPrimary,
  btnSecondary,
  fmtDate,
  fmtDateTime,
  input,
  pct,
} from "./ui";

export function CompanyView() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [data, setData] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rerunErr, setRerunErr] = useState<string | null>(null);
  const [rerunMsg, setRerunMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setData(await api<CompanyDetail>(`/api/company/${encodeURIComponent(id)}`));
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [id]);

  const loop = useTickLoop(load);

  useLoad(load);

  useEffect(() => {
    if (!loop.running) return;
    const t = setInterval(() => void load(), 6000);
    return () => clearInterval(t);
  }, [loop.running, load]);

  async function rerun() {
    setRerunErr(null);
    setRerunMsg(null);
    try {
      const r = await api<{ enqueued: number }>(`/api/company/${encodeURIComponent(id!)}/rerun`, { method: "POST" });
      setRerunMsg(`${r.enqueued} job${r.enqueued === 1 ? "" : "s"} enqueued.`);
      void loop.start();
    } catch (e) {
      setRerunErr(errMsg(e));
    }
  }

  if (!data) {
    return error ? (
      <div>
        <Link href="/shortlist" className="text-sm text-indigo-600 hover:underline">
          ← Back to shortlist
        </Link>
        <ErrorBox error={error} onRetry={load} />
      </div>
    ) : (
      <Loading />
    );
  }

  const { company, qualification: q } = data;
  const contactsById = new Map(data.contacts.map((c) => [c.id, c]));
  const stick = num(q?.stickiness_dau_mau);
  const cagr = num(data.cagr);
  const setDraft = (d: Draft) => setData((cur) => (cur ? { ...cur, drafts: cur.drafts.map((x) => (x.id === d.id ? d : x)) } : cur));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-lg border border-gray-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-gray-500">
              <Link href="/shortlist" className="hover:underline">
                Shortlist
              </Link>{" "}
              / {segmentLabel(company.segment)}
              {company.origin && <> · added via {company.origin}</>}
            </div>
            <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight text-gray-900">
              {company.name}
              <VerdictBadge verdict={q?.verdict} />
              <ConfBadge confidence={q?.confidence} />
              {data.score && <Badge tone="indigo">Score {data.score.total}/100</Badge>}
            </h1>
            {company.website && <ExtLink href={company.website} className="text-sm" />}
            {q?.reason && <p className="mt-2 text-sm text-gray-700">{q.reason}</p>}
            {!q && <p className="mt-2 text-sm text-gray-500">Not qualified yet. Press Rerun to run the pipeline on this company.</p>}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
              {num(q?.mau_bar) != null && <span>MAU bar: {fmt(num(q?.mau_bar))}</span>}
              {stick != null && <span>DAU/MAU stickiness: {pct(stick)}</span>}
              {company.aliases && company.aliases.length > 0 && <span>Aliases: {company.aliases.join(", ")}</span>}
            </div>
            {company.description && <p className="mt-2 text-sm text-gray-600">{company.description}</p>}
          </div>
          <button className={btnPrimary} onClick={rerun} disabled={loop.running}>
            {loop.running ? "Running…" : "Rerun"}
          </button>
        </div>
        {rerunMsg && <Notice>{rerunMsg}</Notice>}
        <ErrorBox error={rerunErr} />
        <ErrorBox error={error} onRetry={load} />
        {(loop.running || loop.log.length > 0) && (
          <div className="mt-4">
            <TickProgress loop={loop} />
          </div>
        )}
      </div>

      {/* Scale evidence */}
      <Card title="Scale evidence">
        {data.estimates.length === 0 ? (
          <Empty title="No scale estimates yet">Run the pipeline to search public sources for MAU, users and install data.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Metric</th>
                  <th className="py-1.5 pr-3 font-medium">Value</th>
                  <th className="py-1.5 pr-3 font-medium">Proxy</th>
                  <th className="py-1.5 pr-3 font-medium">As of</th>
                  <th className="py-1.5 pr-3 font-medium">Confidence</th>
                  <th className="py-1.5 pr-3 font-medium">Method</th>
                  <th className="py-1.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody>
                {data.estimates.map((e) => (
                  <tr key={e.id} className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3 font-medium text-gray-800">{e.metric}</td>
                    <td className="py-2 pr-3 font-semibold">{num(e.value_numeric) != null ? fmt(num(e.value_numeric)) : (e.value_band ?? "—")}</td>
                    <td className="py-2 pr-3 text-gray-600">{e.proxy_type?.replace(/_/g, " ")}</td>
                    <td className="whitespace-nowrap py-2 pr-3 text-gray-600">{e.as_of ?? "—"}</td>
                    <td className="py-2 pr-3">
                      <ConfBadge confidence={e.confidence} />
                    </td>
                    <td className="max-w-sm py-2 pr-3 text-xs text-gray-600">{e.method_note ?? ""}</td>
                    <td className="max-w-xs py-2 text-xs">
                      <ExtLink href={e.source_url}>{e.source_title || undefined}</ExtLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h3 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-gray-500">Apps (live store snapshot)</h3>
        {data.apps.length === 0 ? (
          <p className="text-sm text-gray-500">No store apps matched yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">App</th>
                  <th className="py-1.5 pr-3 font-medium">Store</th>
                  <th className="py-1.5 pr-3 font-medium">Installs</th>
                  <th className="py-1.5 pr-3 font-medium">Ratings</th>
                  <th className="py-1.5 pr-3 font-medium">Chart rank</th>
                  <th className="py-1.5 pr-3 font-medium">Captured</th>
                  <th className="py-1.5 font-medium">Match</th>
                </tr>
              </thead>
              <tbody>
                {data.apps.map((a) => (
                  <tr key={a.id} className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3">
                      <ExtLink href={a.url ?? a.snapshot?.source_url}>{a.title}</ExtLink>
                      {!a.url && !a.snapshot?.source_url && a.title}
                      <div className="text-xs text-gray-500">{a.developer}</div>
                    </td>
                    <td className="py-2 pr-3 text-gray-600">{a.store}</td>
                    <td className="py-2 pr-3">
                      {a.snapshot?.installs_band ?? "—"}
                      {a.store === "play" && a.snapshot?.max_installs != null && (
                        <div className="text-xs text-gray-500" title="Precise cumulative Google Play install count (the page shows only the band)">
                          precise: {Number(a.snapshot.max_installs).toLocaleString("en-IN")}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {a.snapshot?.ratings_count != null ? fmt(Number(a.snapshot.ratings_count)) : "—"}
                      {a.snapshot?.score != null && <span className="text-xs text-gray-500"> · ★ {Number(a.snapshot.score).toFixed(1)}</span>}
                    </td>
                    <td className="py-2 pr-3">
                      {a.snapshot?.chart_rank != null ? (
                        <>
                          #{a.snapshot.chart_rank} <span className="text-xs text-gray-500">{a.snapshot.chart_name}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-xs text-gray-500">{fmtDate(a.snapshot?.captured_at)}</td>
                    <td className="py-2 text-xs">
                      {a.verified_match ? <Badge tone="green">verified</Badge> : <Badge tone="amber">unverified</Badge>}
                      {a.match_note && <div className="mt-0.5 text-gray-500">{a.match_note}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DownloadsBlock downloads={data.downloads} />
        {stick != null && (
          <p className="mt-4 text-sm text-gray-700">
            DAU/MAU stickiness: <span className="font-semibold">{pct(stick)}</span> <span className="text-xs text-gray-500">(from sourced DAU and MAU figures)</span>
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Growth" className="lg:col-span-2">
          <GrowthSection growth={data.growth} cagr={cagr} />
        </Card>
        <Card title={data.score ? `Score breakdown · ${data.score.total}/100` : "Score breakdown"}>
          {data.score?.breakdown ? (
            <ScoreBars parts={data.score.breakdown.parts ?? {}} weights={data.score.breakdown.weights ?? { ...WEIGHTS }} />
          ) : (
            <p className="text-sm text-gray-500">Not scored yet. Scoring runs after qualification, growth, news and contacts.</p>
          )}
          <Link href="/icp" className="mt-3 inline-block text-xs text-indigo-600 hover:underline">
            How the score works →
          </Link>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={`Articles (${data.articles.length})`}>
          {data.articles.length === 0 ? (
            <p className="text-sm text-gray-500">No articles found yet.</p>
          ) : (
            <ul className="max-h-96 space-y-2.5 overflow-auto">
              {data.articles.map((a) => (
                <li key={a.id} className="text-sm">
                  <ExtLink href={a.url}>{a.title}</ExtLink>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    {a.topic && <Badge tone={a.topic === "digital" || a.topic === "product" ? "indigo" : "gray"}>{a.topic}</Badge>}
                    {a.publisher && <span>{a.publisher}</span>}
                    {a.published_at && <span>{fmtDate(a.published_at)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={`Signals (${data.signals.length})`}>
          {data.signals.length === 0 ? (
            <p className="text-sm text-gray-500">No buying signals detected yet.</p>
          ) : (
            <ul className="max-h-96 space-y-2.5 overflow-auto">
              {data.signals.map((s) => (
                <li key={s.id} className="text-sm">
                  <div className="flex items-start gap-2">
                    <Badge tone="amber">{s.type.replace(/_/g, " ")}</Badge>
                    <ExtLink href={s.url}>{s.summary}</ExtLink>
                  </div>
                  <div className="mt-0.5 text-xs text-gray-500">
                    {s.event_date ? `Event ${fmtDate(s.event_date)}` : `Detected ${fmtDate(s.detected_at)}`}
                    {s.origin && <> · via {s.origin}</>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title={`Contacts (${data.contacts.length})`}>
        {data.contacts.length === 0 ? (
          <p className="text-sm text-gray-500">No sourced contacts yet. Contacts are only kept when a public page names the person and their title.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Name</th>
                  <th className="py-1.5 pr-3 font-medium">Title</th>
                  <th className="py-1.5 pr-3 font-medium">Persona</th>
                  <th className="py-1.5 pr-3 font-medium">Confidence</th>
                  <th className="py-1.5 pr-3 font-medium">Links</th>
                  <th className="py-1.5 font-medium">Public activity</th>
                </tr>
              </thead>
              <tbody>
                {data.contacts.map((c) => (
                  <tr key={c.id} className="border-t border-gray-100 align-top">
                    <td className="py-2 pr-3 font-medium text-gray-800">{c.full_name}</td>
                    <td className="py-2 pr-3 text-gray-700">{c.title}</td>
                    <td className="py-2 pr-3 text-gray-600">{c.persona ?? "—"}</td>
                    <td className="py-2 pr-3">
                      <ConfBadge confidence={c.confidence} />
                    </td>
                    <td className="space-x-2 whitespace-nowrap py-2 pr-3 text-xs">
                      <ExtLink href={c.source_url}>source</ExtLink>
                      {c.source_date && <span className="text-gray-400">({fmtDate(c.source_date)})</span>}
                      <ExtLink href={c.linkedin_url}>LinkedIn</ExtLink>
                    </td>
                    <td className="max-w-sm py-2 text-xs text-gray-600">{c.public_activity_note || <span className="text-gray-400">not available</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Email drafts" actions={<span className="text-xs text-gray-500">Nothing is sent automatically. Review, edit, then send from your own mail client.</span>}>
        {data.drafts.length === 0 ? (
          <p className="text-sm text-gray-500">No draft yet. Drafts are written for passing companies once a sourced contact is found.</p>
        ) : (
          <div className="space-y-8">
            {data.drafts.map((d) => (
              <DraftEditor key={d.id} draft={d} contact={d.contact_id != null ? contactsById.get(d.contact_id) : undefined} onChanged={setDraft} />
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <PipelineEditor companyId={company.id} pipeline={data.pipeline} />
        <Card title="Job status">
          {data.jobs.length === 0 ? (
            <p className="text-sm text-gray-500">No jobs have run for this company.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {data.jobs.map((j, i) => (
                  <tr key={`${j.step}-${i}`} className="border-t border-gray-100 first:border-0">
                    <td className="py-1.5 pr-3 font-medium text-gray-700">{j.step}</td>
                    <td className="py-1.5 pr-3">
                      <JobStatusBadge status={j.status} />
                    </td>
                    <td className="whitespace-nowrap py-1.5 pr-3 text-xs text-gray-500">{fmtDateTime(j.updated_at)}</td>
                    <td className="py-1.5 text-xs text-red-600">{j.error ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  );
}

/** Android-only downloads per month, measured from daily snapshots of Play's precise install count. */
function DownloadsBlock({ downloads: d }: { downloads: CompanyDetail["downloads"] }) {
  const perMonth = num(d?.per_month);
  return (
    <div className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Android downloads per month</div>
      {perMonth != null ? (
        <>
          <div className="mt-1 text-lg font-semibold text-gray-900">{fmt(perMonth)}</div>
          <div className="text-xs text-gray-600">
            Measured {fmtDate(d?.from_date)} → {fmtDate(d?.to_date)}
            {num(d?.days) != null && <> ({num(d?.days)} days)</>}: Play count{" "}
            {num(d?.from_count) != null ? Number(d?.from_count).toLocaleString("en-IN") : "—"} →{" "}
            {num(d?.to_count) != null ? Number(d?.to_count).toLocaleString("en-IN") : "—"}, scaled to 30 days.
          </div>
        </>
      ) : (
        <div className="mt-1 text-xs text-gray-600">
          Collecting: needs at least 7 days of daily snapshots; the daily cron adds one per day
          {num(d?.days) ? ` (${num(d?.days)} so far)` : ""}.
        </div>
      )}
      <div className="mt-1 text-xs text-gray-500">
        Android only (Google Play). Measured from Play&apos;s precise cumulative install count, not an estimate of active users.
      </div>
    </div>
  );
}

function PipelineEditor({ companyId, pipeline }: { companyId: number; pipeline: CompanyDetail["pipeline"] }) {
  const [stage, setStage] = useState(pipeline?.stage ?? "new");
  const [owner, setOwner] = useState(pipeline?.owner ?? "");
  const [notes, setNotes] = useState(pipeline?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    setError(null);
    try {
      await api("/api/board", { method: "PATCH", body: { company_id: companyId, stage, owner, notes } });
      setMsg("Saved.");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Pipeline">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-gray-600">Stage</span>
            <select className={input} value={stage} onChange={(e) => setStage(e.target.value)}>
              {PIPELINE_STAGES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm">
            <span className="mb-1 block text-gray-600">Owner</span>
            <input className={`${input} w-full`} value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="e.g. Priya" />
          </label>
        </div>
        <label className="block text-sm">
          <span className="mb-1 block text-gray-600">Notes</span>
          <textarea className={`${input} min-h-20 w-full`} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button className={btnSecondary} onClick={save} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        {msg && <Notice tone="success">{msg}</Notice>}
        <ErrorBox error={error} />
      </div>
    </Card>
  );
}
