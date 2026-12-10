"use client";

import { useEffect, useRef, useState } from "react";
import { fmt } from "@/lib/qualify";
import { NEEDS_VERIFICATION_TIP } from "@/lib/labels";
import { EVIDENCE_QUALITY_LABEL } from "@/lib/card-fields";
import { partLabel, WEIGHT_INFO } from "./score";
import type { ActivityField, EvidenceQuality, ScoreDetail, ScoreItem, SupportingItem } from "./types";
import { fmtDate } from "./ui";

const KIND_STYLE: Record<ActivityField["kind"], string> = {
  reported: "bg-brand-50 text-brand-700",
  modeled: "bg-violet-50 text-violet-700",
  unavailable: "bg-gray-100 text-gray-500",
};
const KIND_LABEL: Record<ActivityField["kind"], string> = { reported: "Reported", modeled: "Modeled", unavailable: "Unavailable" };

export function KindPill({ kind }: { kind: ActivityField["kind"] }) {
  return <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${KIND_STYLE[kind]}`}>{KIND_LABEL[kind]}</span>;
}

/** "Q2 FY 2027" stays as written; ISO dates become "10 Dec 2026". */
function asOfLabel(d: string | null | undefined) {
  if (!d) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? fmtDate(d) : d;
}

function SourceLink({ url, label }: { url: string | null; label: string | null }) {
  if (!url && !label) return null;
  const text = label ?? "source";
  if (!url) return <span>{text}</span>;
  const internal = url.startsWith("/");
  return (
    <a
      href={url}
      {...(internal ? {} : { target: "_blank", rel: "noopener noreferrer" })}
      className="text-indigo-600 hover:underline"
      title={text}
      onClick={(e) => e.stopPropagation()}
    >
      {text.length > 38 ? `${text.slice(0, 37)}…` : text}
    </a>
  );
}

const scopeText = (f: ActivityField) => (f.scope ? `${f.scope} only` : "Company-wide");

/** Tooltip text for a slot: everything a rep needs to judge the number. */
function fieldTitle(f: ActivityField) {
  if (f.kind === "unavailable") return `${f.metric}: no reported figure and no modeled estimate.`;
  const parts = [
    `${f.metric} ${KIND_LABEL[f.kind].toLowerCase()}: ${f.value != null ? fmt(f.value) : "—"}`,
    f.kind === "modeled" && f.low != null && f.high != null ? `range ${fmt(f.low)}–${fmt(f.high)}` : null,
    f.confidence ? `${f.confidence} confidence` : null,
    scopeText(f),
    f.as_of ? `as of ${asOfLabel(f.as_of)}` : null,
    f.source ? `source: ${f.source}` : null,
    f.note,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** Compact MAU/DAU cell for tables: value, kind, then scope · as-of · source on one small line. */
export function ActivityCell({ f }: { f: ActivityField | null | undefined }) {
  // "Verified data only" (VerifiedToggle) hides modeled figures and shows the slot as unavailable instead.
  if (f?.kind === "modeled")
    return (
      <>
        <div className="verified-alt"><ActivityCellInner f={null} /></div>
        <div className="unverified"><ActivityCellInner f={f} /></div>
      </>
    );
  return <ActivityCellInner f={f} />;
}

function ActivityCellInner({ f }: { f: ActivityField | null | undefined }) {
  if (!f || f.kind === "unavailable")
    return (
      <div title={f ? fieldTitle(f) : undefined}>
        <KindPill kind="unavailable" />
      </div>
    );
  return (
    <div title={fieldTitle(f)} className="min-w-0">
      <div className="flex items-center gap-1.5">
        <span className="font-semibold tabular-nums text-gray-900">
          {f.kind === "modeled" ? "~" : ""}
          {f.value != null ? fmt(f.value) : "—"}
        </span>
        <KindPill kind={f.kind} />
      </div>
      <div className="truncate text-[11px] text-gray-500">
        <span className={f.scope ? "font-medium text-amber-700" : ""}>{scopeText(f)}</span>
        {f.as_of && <> · {asOfLabel(f.as_of)}</>}
        {(f.source_url || f.source) && (
          <>
            {" · "}
            <SourceLink url={f.source_url} label={f.kind === "modeled" ? "model" : f.source} />
          </>
        )}
      </div>
    </div>
  );
}

/** Card version of a slot: label row, big value, then the same provenance. */
export function ActivitySlot({ f, metric }: { f: ActivityField | null | undefined; metric: "MAU" | "DAU" }) {
  if (f?.kind === "modeled")
    return (
      <>
        <div className="verified-alt"><ActivitySlotInner f={null} metric={metric} /></div>
        <div className="unverified"><ActivitySlotInner f={f} metric={metric} /></div>
      </>
    );
  return <ActivitySlotInner f={f} metric={metric} />;
}

function ActivitySlotInner({ f, metric }: { f: ActivityField | null | undefined; metric: "MAU" | "DAU" }) {
  const kind = f?.kind ?? "unavailable";
  return (
    <div className="rounded-2xl bg-gray-50 p-3" title={f ? fieldTitle(f) : undefined}>
      <div className="flex items-center justify-between gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {metric}
        <KindPill kind={kind} />
      </div>
      {f && f.kind !== "unavailable" ? (
        <>
          <div className="mt-1 text-lg font-semibold tabular-nums text-gray-900">
            {f.kind === "modeled" ? "~" : ""}
            {f.value != null ? fmt(f.value) : "—"}
          </div>
          {f.kind === "modeled" && f.low != null && f.high != null && (
            <div className="text-[11px] text-gray-500">
              range {fmt(f.low)}–{fmt(f.high)}
              {f.confidence && <> · {f.confidence}</>}
            </div>
          )}
          <div className="mt-0.5 text-[11px] text-gray-500">
            <span className={f.scope ? "font-medium text-amber-700" : ""}>{scopeText(f)}</span>
            {f.as_of && <> · {asOfLabel(f.as_of)}</>}
          </div>
          {(f.source_url || f.source) && (
            <div className="truncate text-[11px]">
              <SourceLink url={f.source_url} label={f.kind === "modeled" ? "RevRag model (how)" : f.source} />
            </div>
          )}
        </>
      ) : (
        <div className="mt-1 text-sm text-gray-400">Not reported, not modeled</div>
      )}
    </div>
  );
}

/** Installs, transacting users, product-scope figures: smaller, below the MAU/DAU slots. */
export function SupportingEvidence({ items, className = "" }: { items: SupportingItem[] | null | undefined; className?: string }) {
  if (!items?.length) return null;
  return (
    <div className={`text-[11px] text-gray-500 ${className}`}>
      <span className="font-medium uppercase tracking-wide text-gray-400">Supporting evidence: </span>
      {items.map((s, i) => (
        <span key={`${s.kind}-${i}`}>
          {i > 0 && " · "}
          <span className="text-gray-700">{fmt(s.value)}</span> {s.label.toLowerCase()}
          {s.scope && <span className="text-amber-700"> ({s.scope} only)</span>}
          {s.as_of && <>, {asOfLabel(s.as_of)}</>}
          {s.source_url && (
            <>
              {" "}
              (<SourceLink url={s.source_url} label="source" />)
            </>
          )}
        </span>
      ))}
    </div>
  );
}

export function VerifyFlag({ show }: { show: boolean | null | undefined }) {
  if (!show) return null;
  return (
    <span
      title={NEEDS_VERIFICATION_TIP}
      className="inline-flex items-center whitespace-nowrap rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-700 ring-1 ring-inset ring-violet-200"
    >
      Needs verification
    </span>
  );
}

export function EvidenceQualityTag({ q }: { q: EvidenceQuality | null | undefined }) {
  if (!q) return null;
  return <span className="text-[11px] text-gray-500">{EVIDENCE_QUALITY_LABEL[q]}</span>;
}

function reviewText(r: ScoreItem["review"]) {
  return r && r.total > 0 ? `${Math.round((r.count / r.total) * 100)}% of low-star reviews (${r.count} of ${r.total})` : null;
}

/** Strongest dated, sourced reason to act (the top why-now event that earned points). */
export function WhyNowLine({ detail, compact = false }: { detail: ScoreDetail | null | undefined; compact?: boolean }) {
  const r = detail?.reason;
  if (!r) return <span className="text-xs text-gray-400">No dated why-now signal</span>;
  const tag = r.type ? r.type.replace(/_/g, " ") : "signal";
  return (
    <div className={`text-xs ${compact ? "" : "max-w-xl"}`}>
      <div className={compact ? "line-clamp-2 text-gray-700" : "text-gray-700"} title={r.text}>
        <span className="font-medium text-gray-900">{tag}: </span>
        {r.text}
      </div>
      <div className="mt-0.5 text-[11px] text-gray-500">
        {r.date && <>{asOfLabel(r.date)}</>}
        {r.review && <> · {reviewText(r.review)}</>}
        {r.url && (
          <>
            {" · "}
            <SourceLink url={r.url} label={hostLabel(r.url)} />
          </>
        )}
        {detail && <> · {fmtPts(detail.parts.why_now)}/{detail.weights.why_now ?? 40} why-now pts</>}
      </div>
    </div>
  );
}

function hostLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "source";
  }
}
const fmtPts = (v: number | undefined) => String(Number(v ?? 0).toFixed(1)).replace(/\.0$/, "");

/** Each component's points and the items that earned them. */
export function ScoreBreakdownList({ detail }: { detail: ScoreDetail }) {
  const keys = Array.from(new Set([...Object.keys(detail.weights), ...Object.keys(detail.parts)]));
  return (
    <div className="space-y-3">
      {keys.map((k) => {
        const max = Number(detail.weights[k] ?? 0);
        const v = Number(detail.parts[k] ?? 0);
        const items = detail.items[k] ?? [];
        return (
          <div key={k} className="text-xs">
            <div className="mb-0.5 flex justify-between gap-3">
              <span className="font-medium text-gray-800" title={WEIGHT_INFO[k]?.explain}>
                {partLabel(k)}
              </span>
              <span className="tabular-nums text-gray-600">
                {fmtPts(v)} / {max}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
              <div className="h-full rounded-full bg-indigo-500" style={{ width: `${max > 0 ? Math.min(100, (v / max) * 100) : 0}%` }} />
            </div>
            {items.length > 0 ? (
              <ul className="mt-1 space-y-0.5 text-[11px] text-gray-600">
                {items.map((it, i) => (
                  <li key={i} className="flex gap-1">
                    <span className="text-gray-400">•</span>
                    <span>
                      {it.text}
                      {(it.date || it.review || it.url) && (
                        <span className="text-gray-400">
                          {" "}
                          ({[it.date ? asOfLabel(it.date) : null, reviewText(it.review ?? null), it.relevance ? `${it.relevance} relevance` : null].filter(Boolean).join(" · ")}
                          {it.url && (
                            <>
                              {it.date || it.review || it.relevance ? " · " : ""}
                              <SourceLink url={it.url} label="source" />
                            </>
                          )}
                          )
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : v > 0 ? null : (
              <div className="mt-0.5 text-[11px] text-gray-400">Nothing earned points here.</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Score number that opens a breakdown popover on click. */
export function ScoreButton({ detail, total, className = "" }: { detail: ScoreDetail | null | undefined; total: number | null | undefined; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (total == null) return <span className="text-gray-400">—</span>;
  return (
    <div ref={ref} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        title="Show score breakdown"
        className="rounded bg-indigo-50 px-2 py-0.5 text-sm font-semibold tabular-nums text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
      >
        {Math.round(total)}
        <span className="ml-1 text-[10px] text-indigo-400">{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div
          className="absolute right-0 top-full z-40 mt-1 max-h-[70vh] w-96 max-w-[90vw] overflow-auto rounded-xl border border-gray-200 bg-white p-4 text-left font-normal normal-case tracking-normal shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-2 text-xs font-semibold text-gray-900">Score breakdown · {Math.round(total)}/100</div>
          {detail ? <ScoreBreakdownList detail={detail} /> : <div className="text-xs text-gray-500">No stored breakdown for this score.</div>}
        </div>
      )}
    </div>
  );
}
