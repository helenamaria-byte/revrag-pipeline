"use client";

import { useLoad } from "./useLoad";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { PIPELINE_STAGES, segmentLabel } from "@/lib/constants";
import { fmt } from "@/lib/qualify";
import { WEIGHTS } from "@/lib/scoring";
import { CONFIDENCE_LEGEND } from "@/lib/explain";
import { api, errMsg } from "./api";
import { DraftEditor } from "./DraftEditor";
import { GrowthSection } from "./GrowthChart";
import { ScoreBars } from "./score";
import { ActivitySlot, ScoreButton, SupportingEvidence, VerifyFlag, WhyNowLine } from "./fields";
import { ConfWhy, ModeledScaleCard, WhyList } from "./ScaleModel";
import { TickProgress } from "./TickProgress";
import type { CompanyDetail, Draft, Feedback } from "./types";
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
  KindLabel,
  Loading,
  Notice,
  ScoreRing,
  Tabs,
  VerdictBadge,
  btnPrimary,
  btnSecondary,
  fmtDate,
  fmtDateTime,
  input,
  pct,
  proxyKind,
} from "./ui";

type TabKey = "overview" | "feedback" | "pitch" | "contacts" | "growth" | "evidence";
type Estimate = CompanyDetail["estimates"][number];

export function CompanyView() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [data, setData] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rerunErr, setRerunErr] = useState<string | null>(null);
  const [rerunMsg, setRerunMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("overview");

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
        <Link href="/companies" className="text-sm text-brand-700 hover:underline">
          ← Back to companies
        </Link>
        <ErrorBox error={error} onRetry={load} />
      </div>
    ) : (
      <Loading />
    );
  }

  const { company, qualification: q } = data;
  const contactsById = new Map(data.contacts.map((c) => [c.id, c]));
  const setDraft = (d: Draft) => setData((cur) => (cur ? { ...cur, drafts: cur.drafts.map((x) => (x.id === d.id ? d : x)) } : cur));

  const tabs: { key: TabKey; label: ReactNode }[] = [
    { key: "overview", label: "Overview" },
    { key: "feedback", label: "Feedback" },
    { key: "pitch", label: "Pitch kit" },
    { key: "contacts", label: `Contacts (${data.contacts.length})` },
    { key: "growth", label: "Growth & news" },
    { key: "evidence", label: "Evidence" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-gray-200/70 bg-white p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div data-tour="company-verdict" className="min-w-0 flex-1">
            <div className="text-xs text-gray-500">
              <Link href="/companies" className="hover:underline">
                Companies
              </Link>{" "}
              / {segmentLabel(company.segment)}
              {company.origin && <> · added via {company.origin}</>}
            </div>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight text-gray-900">{company.name}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600">{segmentLabel(company.segment)}</span>
              <VerdictBadge verdict={q?.verdict} />
              <VerifyFlag show={data.needs_verification} />
              <ConfBadge confidence={q?.confidence} />
              {company.website && <ExtLink href={company.website} className="text-xs" />}
            </div>
            {q?.reason && <p className="mt-3 max-w-3xl text-sm text-gray-700">{q.reason}</p>}
            {!!data.verdict_why?.length && (
              <div data-tour="company-why" className="mt-3 max-w-3xl rounded-2xl bg-gray-50 px-4 py-3">
                <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Why {q?.confidence ?? ""} confidence</div>
                <WhyList bullets={data.verdict_why} className="text-sm" />
              </div>
            )}
            {!q && <p className="mt-3 text-sm text-gray-500">Not qualified yet. Press Rerun to run the pipeline on this company.</p>}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
              {num(q?.mau_bar) != null && <span>MAU bar: {fmt(num(q?.mau_bar))}</span>}
              {company.aliases && company.aliases.length > 0 && <span>Aliases: {company.aliases.join(", ")}</span>}
            </div>
            {company.description && <p className="mt-2 max-w-3xl text-sm text-gray-600">{company.description}</p>}
            {(data.mau_field || data.dau_field) && (
              <div className="mt-4 max-w-xl">
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <ActivitySlot f={data.mau_field} metric="MAU" />
                  <ActivitySlot f={data.dau_field} metric="DAU" />
                </div>
                <SupportingEvidence items={data.supporting} className="mt-2" />
              </div>
            )}
          </div>
          <div className="flex w-full max-w-sm flex-col gap-3 sm:w-auto">
            <div className="flex items-center gap-4">
              <div className="flex flex-col items-center gap-1">
                <ScoreRing value={data.score?.total} size={84} stroke={8} />
                <ScoreButton total={data.score?.total} detail={data.score_detail} />
              </div>
              <button className={btnPrimary} onClick={rerun} disabled={loop.running}>
                {loop.running ? "Running…" : "Rerun"}
              </button>
            </div>
            {data.score && (
              <div className="rounded-2xl bg-gray-50 px-3 py-2">
                <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-500">Why now</div>
                <WhyNowLine detail={data.score_detail} />
              </div>
            )}
            {data.next_action && (
              <div className="text-xs text-gray-500">
                Next action: <span className="font-medium text-gray-800">{data.next_action}</span>
              </div>
            )}
          </div>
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

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      {tab === "overview" && (
        <div data-tour="company-overview" className="space-y-6">
          <OverviewStats data={data} />
          <ModeledScaleCard model={data.modeled} />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title={data.score ? `Score breakdown · ${data.score.total}/100` : "Score breakdown"}>
              {data.score?.breakdown ? (
                <ScoreBars parts={data.score.breakdown.parts ?? {}} weights={data.score.breakdown.weights ?? { ...WEIGHTS }} />
              ) : (
                <p className="text-sm text-gray-500">Not scored yet. Scoring runs after qualification, growth, news and contacts.</p>
              )}
              <Link href="/icp" className="mt-3 inline-block text-xs text-brand-700 hover:underline">
                How the score works →
              </Link>
            </Card>
            <PipelineEditor companyId={company.id} pipeline={data.pipeline} />
          </div>
        </div>
      )}

      {tab === "feedback" && <FeedbackPanel feedback={data.feedback} />}

      {tab === "pitch" && (
        <div className="space-y-6">
          <WhyNow data={data} />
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
        </div>
      )}

      {tab === "contacts" && <ContactsPanel contacts={data.contacts} />}

      {tab === "growth" && (
        <div className="space-y-6">
          <Card title="Growth">
            <GrowthSection growth={data.growth} estimates={data.estimates} />
          </Card>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title={`Articles (${data.articles.length})`}>
              {data.articles.length === 0 ? (
                <p className="text-sm text-gray-500">No articles found yet.</p>
              ) : (
                <ul className="max-h-[32rem] space-y-3 overflow-auto">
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
                <ul className="max-h-[32rem] space-y-3 overflow-auto">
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
        </div>
      )}

      {tab === "evidence" && (
        <div className="space-y-6">
          <ConfidenceLegend />
          <EvidenceTables data={data} />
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
      )}
    </div>
  );
}

/* ---------- Overview ---------- */

function pickEstimate(estimates: Estimate[], metric: RegExp): Estimate | null {
  // API orders estimates company_reported → press_reported → analytics_estimate → proxies.
  return estimates.find((e) => metric.test(e.metric) && (num(e.value_numeric) != null || e.value_band)) ?? null;
}

function StatTile({
  label,
  value,
  kind,
  source,
  sourceLabel,
  note,
  modeled,
  plain,
}: {
  /** Internal: render as-is, without the "Verified data only" variants. */
  plain?: boolean;
  label: string;
  value: ReactNode;
  kind?: "reported" | "estimate" | "measured";
  source?: string | null;
  sourceLabel?: string | null;
  note?: ReactNode;
  /** Shown when there is no sourced value: a modeled figure, explained in the Modeled MAU / DAU card. */
  modeled?: { value: string; note: string } | null;
}) {
  // Never show a number without its source.
  const has = value != null && value !== "" && !!source;
  if (!has && modeled) {
    return (
      <>
      <div className="verified-alt">
        <StatTile label={label} value={null} note="Not published. A modeled figure exists; switch off “Verified data only” to see it." />
      </div>
      <div className="unverified flex flex-col justify-between gap-3 rounded-3xl border border-dashed border-violet-200 bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-gray-600">{label}</span>
          <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-violet-700">modeled</span>
        </div>
        <div className="text-3xl font-semibold tracking-tight text-gray-900">{modeled.value}</div>
        <div className="text-xs text-gray-500">{modeled.note}</div>
      </div>
      </>
    );
  }
  if (!plain && has && kind === "estimate" && !/install|download|review|rank/i.test(label)) {
    return (
      <>
        <div className="verified-alt">
          <StatTile label={label} value={null} note="Only a third-party estimate exists; hidden by “Verified data only”." />
        </div>
        <div className="unverified">
          <StatTile plain label={label} value={value} kind="estimate" source={source} sourceLabel={sourceLabel} note={note} />
        </div>
      </>
    );
  }
  return (
    <div className="flex flex-col justify-between gap-3 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-gray-600">{label}</span>
        {has && kind && <KindLabel kind={kind} />}
      </div>
      <div className="text-3xl font-semibold tracking-tight text-gray-900">{has ? value : <span className="text-base font-normal text-gray-400">Not published</span>}</div>
      <div className="space-y-1 text-xs text-gray-500">
        {note && <div>{note}</div>}
        {has && <ExtLink href={source} className="block truncate">{sourceLabel || undefined}</ExtLink>}
      </div>
    </div>
  );
}

function OverviewStats({ data }: { data: CompanyDetail }) {
  const mau = pickEstimate(data.estimates, /^mau$/i);
  const dau = pickEstimate(data.estimates, /^dau$/i);
  const reviews = pickEstimate(data.estimates, /^review_velocity$/i);
  const stick = num(data.qualification?.stickiness_dau_mau);
  const play = data.apps.find((a) => a.store === "play" && a.snapshot?.max_installs != null) ?? null;
  const playUrl = play ? (play.url ?? play.snapshot?.source_url ?? null) : null;
  const playAny = data.apps.find((a) => a.store === "play") ?? null;
  const perMonth = num(data.downloads?.per_month);
  const fromArchive = data.downloads?.from_origin === "archive";
  const m = data.modeled;
  const modeledOf = (r: { value: number; low: number; high: number } | null | undefined, reported: boolean | undefined, conf: string | null | undefined) =>
    r && !reported
      ? { value: `~${fmt(r.value)}`, note: `Not published · modeled range ${fmt(r.low)} – ${fmt(r.high)} · ${conf ?? "low"} confidence (see below)` }
      : null;
  const estVal = (e: Estimate | null) => (e ? (num(e.value_numeric) != null ? fmt(num(e.value_numeric)) : e.value_band) : null);

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <StatTile
        label="Monthly active users"
        value={estVal(mau)}
        kind={proxyKind(mau?.proxy_type)}
        source={mau?.source_url}
        sourceLabel={mau?.source_title}
        note={mau ? `${mau.proxy_type.replace(/_/g, " ")}${mau.as_of ? ` · as of ${mau.as_of}` : ""}` : null}
        modeled={modeledOf(m?.mau, m?.reported.mau, m?.mau_confidence ?? m?.confidence)}
      />
      <StatTile
        label="Daily active users"
        value={estVal(dau)}
        kind={proxyKind(dau?.proxy_type)}
        source={dau?.source_url}
        sourceLabel={dau?.source_title}
        note={dau ? `${dau.proxy_type.replace(/_/g, " ")}${dau.as_of ? ` · as of ${dau.as_of}` : ""}` : "DAU not published"}
        modeled={modeledOf(m?.dau, m?.reported.dau, m?.dau_confidence ?? m?.confidence)}
      />
      <StatTile
        label="DAU / MAU stickiness"
        value={stick != null ? pct(stick) : null}
        kind="estimate"
        source={stick != null ? (dau?.source_url ?? mau?.source_url) : null}
        sourceLabel={dau?.source_title ?? mau?.source_title}
        note="Computed from the sourced DAU and MAU figures"
      />
      <StatTile
        label="Play installs (precise)"
        value={play?.snapshot?.max_installs != null ? Number(play.snapshot.max_installs).toLocaleString("en-IN") : null}
        kind="measured"
        source={playUrl}
        sourceLabel={play ? `Google Play: ${play.title}` : null}
        note={play ? `Cumulative downloads (label ${play.snapshot?.installs_band ?? "—"}), not active users · ${fmtDate(play.snapshot?.captured_at)}` : null}
      />
      <StatTile
        label="Android downloads / month"
        value={perMonth != null ? fmt(perMonth) : null}
        kind="measured"
        source={perMonth != null ? (fromArchive ? (data.downloads?.from_source ?? null) : (playAny?.url ?? playAny?.snapshot?.source_url ?? null)) : null}
        sourceLabel={perMonth != null && fromArchive ? `Internet Archive copy of the Play page, ${fmtDate(data.downloads?.from_date)}` : playAny ? `Google Play: ${playAny.title}` : null}
        note={
          perMonth != null
            ? `Play install count change ${fmtDate(data.downloads?.from_date)} → ${fmtDate(data.downloads?.to_date)}${fromArchive ? " (start point from an archived copy of the Play page)" : ""}, scaled to 30 days`
            : `Needs two Play install counts 7+ days apart; daily snapshots started ${fmtDate(data.downloads?.from_date)}${readyOn(data.downloads?.from_date) ? `, first figure about ${readyOn(data.downloads?.from_date)}` : ""}`
        }
      />
      <StatTile
        label="Play reviews / day"
        value={reviews && num(reviews.value_numeric) != null ? Number(num(reviews.value_numeric)).toFixed(1) : null}
        kind="measured"
        source={reviews?.source_url}
        sourceLabel={reviews?.source_title}
        note="English reviews, last 30 days. Engagement proxy, not a user count."
      />
    </div>
  );
}

/* ---------- Feedback ---------- */

function FeedbackPanel({ feedback: f }: { feedback: Feedback | null | undefined }) {
  if (!f) {
    return (
      <Card>
        <Empty title="Feedback not collected yet">Google Play reviews are sampled during the pipeline run; rerun this company to collect them.</Empty>
      </Card>
    );
  }
  const dist = f.star_dist ?? {};
  const total = Object.values(dist).reduce((a, b) => a + Number(b || 0), 0) || f.sample || 0;
  const themes = (f.themes ?? []).slice().sort((a, b) => b.share - a.share);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="hero-tile rounded-3xl p-5 text-white shadow-md">
          <div className="text-sm text-white/80">Average rating</div>
          <div className="mt-2 text-4xl font-semibold">{f.avg_stars != null ? `${Number(f.avg_stars).toFixed(2)} ★` : "—"}</div>
          <div className="mt-2 text-xs text-brand-100">Sample of {f.sample} reviews</div>
        </div>
        <div className="rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
          <div className="text-sm text-gray-600">Share of 1–2★ reviews</div>
          <div className="mt-2 text-4xl font-semibold text-gray-900">{pct(f.low_star_share)}</div>
          <div className="mt-2 text-xs text-gray-500">Captured {fmtDate(f.captured_at)}</div>
        </div>
        <div className="rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
          <div className="mb-2 text-sm text-gray-600">Star distribution</div>
          <div className="space-y-1">
            {["5", "4", "3", "2", "1"].map((k) => {
              const n = Number(dist[k] ?? 0);
              const frac = total > 0 ? n / total : 0;
              return (
                <div key={k} className="flex items-center gap-2 text-xs">
                  <span className="w-5 text-gray-500">{k}★</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100">
                    <div className={`h-full rounded-full ${Number(k) <= 2 ? "bg-red-400" : "bg-brand-600"}`} style={{ width: `${frac * 100}%` }} />
                  </div>
                  <span className="w-8 text-right tabular-nums text-gray-500">{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <Card title="Pain themes" actions={f.source_url ? <ExtLink href={f.source_url} className="text-xs">Google Play reviews</ExtLink> : null}>
        {themes.length === 0 ? (
          <p className="text-sm text-gray-500">No recurring pain themes found in the sample.</p>
        ) : (
          <ul className="space-y-5">
            {themes.map((t) => (
              <li key={t.theme}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium text-gray-800">{t.label}</span>
                  <span className="tabular-nums text-gray-500">
                    {pct(t.share)} · {t.count} reviews
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-gray-100">
                  <div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.min(100, t.share * 100)}%` }} />
                </div>
                {(t.examples ?? []).slice(0, 2).length > 0 && (
                  <div className="mt-2 grid gap-2 md:grid-cols-2">
                    {(t.examples ?? []).slice(0, 2).map((ex, i) => (
                      <blockquote key={i} className="rounded-2xl bg-gray-50 px-3 py-2 text-xs text-gray-700">
                        “{ex.text}”
                        <span className="mt-1 block text-gray-400">
                          {ex.stars != null && <>{ex.stars}★ · </>}
                          {fmtDate(ex.date)}
                        </span>
                      </blockquote>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ---------- Pitch kit ---------- */

function WhyNow({ data }: { data: CompanyDetail }) {
  const bullets: ReactNode[] = [];
  const mau = pickEstimate(data.estimates, /^mau$/i) ?? pickEstimate(data.estimates, /^(dau|users|customers)$/i);
  if (mau && mau.source_url) {
    const v = num(mau.value_numeric) != null ? fmt(num(mau.value_numeric)) : mau.value_band;
    bullets.push(
      <>
        Scale: <b>{v}</b> {mau.metric} ({proxyKind(mau.proxy_type)}
        {mau.as_of ? `, ${mau.as_of}` : ""}) — <ExtLink href={mau.source_url}>{mau.source_title || undefined}</ExtLink>
      </>,
    );
  } else {
    const inst = pickEstimate(data.estimates, /^installs$/i);
    if (inst && inst.source_url)
      bullets.push(
        <>
          Scale proxy: <b>{num(inst.value_numeric) != null ? fmt(num(inst.value_numeric)) : inst.value_band}</b> Play installs (estimate) —{" "}
          <ExtLink href={inst.source_url}>Google Play</ExtLink>
        </>,
      );
  }
  for (const s of data.signals.slice(0, 2)) {
    bullets.push(
      <>
        Buying signal ({s.type.replace(/_/g, " ")}{s.event_date ? `, ${fmtDate(s.event_date)}` : ""}): <ExtLink href={s.url}>{s.summary}</ExtLink>
      </>,
    );
  }
  const theme = (data.feedback?.themes ?? []).slice().sort((a, b) => b.share - a.share)[0];
  if (theme) {
    bullets.push(
      <>
        Top user pain: <b>{theme.label}</b> in {pct(theme.share)} of sampled Play reviews
        {data.feedback?.source_url && (
          <>
            {" "}— <ExtLink href={data.feedback.source_url}>Google Play</ExtLink>
          </>
        )}
      </>,
    );
  }
  const cagr = num(data.cagr);
  if (cagr != null) bullets.push(<>Growth: {pct(cagr, 1)} CAGR from sourced data points (see Growth &amp; news)</>);

  return (
    <Card title="Why RevRag, why now">
      {bullets.length === 0 ? (
        <p className="text-sm text-gray-500">Not enough sourced data yet to build talking points. Rerun the pipeline to collect scale, signals and feedback.</p>
      ) : (
        <ul className="space-y-2.5">
          {bullets.map((b, i) => (
            <li key={i} className="flex gap-3 text-sm text-gray-800">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
              <span>{b}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-gray-500">Built only from the sourced data on this page. Check each link before using it in outreach.</p>
    </Card>
  );
}

/* ---------- Contacts ---------- */

function ContactsPanel({ contacts }: { contacts: CompanyDetail["contacts"] }) {
  if (contacts.length === 0) {
    return (
      <Card>
        <Empty title="No sourced contact found">Contacts are only kept when a public page names the person and their title.</Empty>
      </Card>
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {contacts.map((c) => (
        <div key={c.id} className="flex flex-col gap-3 rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-sm font-semibold text-brand-800">
              {c.full_name
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0])
                .join("")
                .toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="font-semibold text-gray-900">{c.full_name}</div>
              <div className="text-sm text-gray-600">{c.title}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {c.persona && <Badge tone="indigo">{c.persona}</Badge>}
            {c.source_type === "article" && <Badge tone="amber">from article</Badge>}
          </div>
          <ConfWhy confidence={c.confidence} why={c.why} />
          {c.evidence && <blockquote className="rounded-2xl bg-gray-50 px-3 py-2 text-xs italic text-gray-700">“{c.evidence}”</blockquote>}
          {c.public_activity_note && <p className="text-xs text-gray-600">{c.public_activity_note}</p>}
          <div className="mt-auto flex flex-wrap items-center gap-3 text-xs">
            <ExtLink href={c.source_url}>source</ExtLink>
            {c.source_date && <span className="text-gray-400">{fmtDate(c.source_date)}</span>}
            <ExtLink href={c.linkedin_url}>LinkedIn</ExtLink>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Evidence ---------- */

function ConfidenceLegend() {
  return (
    <Card title="What high, medium and low mean">
      <div className="grid gap-4 md:grid-cols-3">
        {(["high", "medium", "low"] as const).map((lvl) => (
          <div key={lvl} className="rounded-2xl bg-gray-50 p-4">
            <ConfBadge confidence={lvl} />
            <WhyList bullets={CONFIDENCE_LEGEND[lvl]} className="mt-2" />
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-gray-500">Click “why?” next to any confidence label to see the reasons for that specific figure.</p>
    </Card>
  );
}

function EvidenceTables({ data }: { data: CompanyDetail }) {
  return (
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
                    <td className="min-w-[9rem] py-2 pr-3">
                      <ConfWhy confidence={e.confidence} why={e.why} />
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
      </Card>
  );
}

/** Date the first downloads figure is due: 7 days after the first daily snapshot (null if unknown or already past). */
function readyOn(firstSnapshot: string | null | undefined): string | null {
  if (!firstSnapshot) return null;
  const t = new Date(firstSnapshot).getTime() + 7 * 864e5;
  if (!Number.isFinite(t) || t < Date.now()) return null;
  return fmtDate(new Date(t).toISOString());
}

/** Android-only downloads per month, measured from Play's precise install count (daily snapshots or an archived start point). */
function DownloadsBlock({ downloads: d }: { downloads: CompanyDetail["downloads"] }) {
  const perMonth = num(d?.per_month);
  return (
    <div className="mt-4 rounded-2xl border border-gray-200 bg-gray-50 p-4 text-sm">
      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Android downloads per month</div>
      {perMonth != null ? (
        <>
          <div className="mt-1 text-lg font-semibold text-gray-900">{fmt(perMonth)}</div>
          <div className="text-xs text-gray-600">
            Measured {fmtDate(d?.from_date)} → {fmtDate(d?.to_date)}
            {num(d?.days) != null && <> ({num(d?.days)} days)</>}: Play count{" "}
            {num(d?.from_count) != null ? Number(d?.from_count).toLocaleString("en-IN") : "—"} →{" "}
            {num(d?.to_count) != null ? Number(d?.to_count).toLocaleString("en-IN") : "—"}, scaled to 30 days.
            {d?.from_origin === "archive" && (
              <>
                {" "}Start point: Google Play&apos;s count on an{" "}
                {d.from_source ? (
                  <a href={d.from_source} target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">
                    Internet Archive copy of the Play page
                  </a>
                ) : (
                  "Internet Archive copy of the Play page"
                )}
                ; it switches to our own daily snapshots once they cover 7 days.
              </>
            )}
          </div>
        </>
      ) : (
        <div className="mt-1 text-xs text-gray-600">
          Collecting: needs two Play install counts at least 7 days apart. A daily job records the count
          {d?.from_date ? ` (first on ${fmtDate(d.from_date)}${readyOn(d.from_date) ? `, so the first figure is due about ${readyOn(d.from_date)}` : ""})` : ""}. An
          archived copy of the Play page is used as an earlier start point when the Internet Archive serves one.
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
