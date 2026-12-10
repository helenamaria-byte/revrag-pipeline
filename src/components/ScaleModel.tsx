"use client";

import { useState } from "react";
import { fmt } from "@/lib/qualify";
import type { ModeledScale } from "@/lib/proxy";
import { ConfBadge } from "./ui";

/** Plain bullet list of reasons. */
export function WhyList({ bullets, className = "" }: { bullets: string[] | null | undefined; className?: string }) {
  if (!bullets?.length) return null;
  return (
    <ul className={`list-disc space-y-1 pl-4 text-xs leading-relaxed text-gray-600 marker:text-brand-600 ${className}`}>
      {bullets.map((b, i) => (
        <li key={i}>{b}</li>
      ))}
    </ul>
  );
}

/** Confidence badge with a "why" toggle that opens the bullet highlights. */
export function ConfWhy({ confidence, why, defaultOpen = false }: { confidence: string | null | undefined; why: string[] | null | undefined; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  if (!confidence) return null;
  return (
    <div className="inline-flex flex-col items-start gap-1.5">
      <span className="inline-flex items-center gap-1.5">
        <ConfBadge confidence={confidence} />
        {!!why?.length && (
          <button type="button" onClick={() => setOpen((o) => !o)} className="text-[11px] font-medium text-brand-700 hover:underline" aria-expanded={open}>
            {open ? "hide why" : "why?"}
          </button>
        )}
      </span>
      {open && <WhyList bullets={why} className="max-w-sm" />}
    </div>
  );
}

const range = (r: { value: number; low: number; high: number }) =>
  r.low === r.high ? fmt(r.value) : `${fmt(r.low)} – ${fmt(r.high)}`;

/** Card on the company Overview: modeled MAU/DAU where nothing is reported, plus how it was built. */
export function ModeledScaleCard({ model }: { model: ModeledScale | null | undefined }) {
  if (!model || (!model.mau && !model.dau)) {
    return (
      <div data-tour="modeled-card" className="unverified rounded-3xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-500">
        <div className="mb-1 font-medium text-gray-700">Modeled MAU / DAU</div>
        Not enough store or reported data to model this company yet. It needs Play installs, review activity, App Store ratings or a registered-user figure.
      </div>
    );
  }
  const bothReported = model.reported.mau && model.reported.dau;
  // older payloads only carry `confidence` (the MAU one)
  const mauConf = model.mau_confidence ?? model.confidence;
  const dauConf = model.dau_confidence ?? model.confidence;
  return (
    <section data-tour="modeled-card" className="unverified rounded-3xl border border-gray-200/70 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Modeled MAU / DAU</h2>
          <p className="mt-0.5 text-xs text-gray-500">
            {bothReported
              ? "Both figures are reported; the model below is a cross-check only."
              : "Estimated from store and engagement signals, calibrated on companies that do report their figures. A range, not a published number."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-gray-500">
          <span className="inline-flex items-center gap-1.5">MAU <ConfBadge confidence={mauConf} /></span>
          <span className="inline-flex items-center gap-1.5">DAU <ConfBadge confidence={dauConf} /></span>
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <ModelStat label="Monthly active users" r={model.mau} reported={model.reported.mau} conf={mauConf} />
        <ModelStat label="Daily active users" r={model.dau} reported={model.reported.dau} conf={dauConf} />
        <div className="rounded-2xl bg-gray-50 p-4">
          <div className="text-xs font-medium text-gray-500">DAU / MAU used</div>
          <div className="mt-1 text-2xl font-semibold text-gray-900">{Math.round(model.stickiness.value * 100)}%</div>
          <div className="mt-1 text-[11px] text-gray-500">
            {model.stickiness.basis === "company"
              ? "From this company's reported DAU and MAU"
              : model.stickiness.basis === "default"
                ? "Segment default (no peers report both)"
                : `Median of ${model.stickiness.anchors} ${model.stickiness.basis === "segment" ? "segment peers" : "peers"} reporting both`}
          </div>
        </div>
      </div>

      {model.above_bar != null && !model.reported.mau && (
        <p className={`mt-3 rounded-xl px-3 py-2 text-xs font-medium ${model.above_bar ? "bg-brand-50 text-brand-800" : "bg-amber-50 text-amber-800"}`}>
          {model.above_bar ? "The modeled range sits above the MAU bar." : "The modeled range does not clearly clear the MAU bar."} This never changes the verdict on its own.
        </p>
      )}

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Why these confidence levels</h3>
          <WhyList bullets={model.why} className="text-sm" />
        </div>
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Signals used</h3>
          {model.methods.length === 0 ? (
            <p className="text-xs text-gray-500">No usable signals.</p>
          ) : (
            <ul className="space-y-2">
              {model.methods.map((m) => (
                <li key={m.method} className="rounded-2xl border border-gray-100 p-3">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-gray-800">{m.label}</span>
                    <span className="font-semibold text-gray-900">{range(m.mau)} MAU</span>
                  </div>
                  <div className="mt-1 text-[11px] text-gray-500">
                    {fmt(m.input)} × {m.ratio >= 1000 ? fmt(m.ratio) : m.ratio < 0.01 ? m.ratio.toPrecision(2) : m.ratio.toFixed(2)} ·{" "}
                    {m.basis === "default" ? "default ratio (no calibration peers)" : `calibrated on ${m.anchors} ${m.basis === "segment" ? "segment" : "cross-segment"} peers`}
                  </div>
                  {m.note && <div className="mt-1 text-[11px] text-gray-500">{m.note}</div>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function ModelStat({ label, r, reported, conf }: { label: string; r: { value: number; low: number; high: number } | null; reported: boolean; conf: string | null | undefined }) {
  return (
    <div className="rounded-2xl bg-gray-50 p-4">
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-gray-500">
        {label}
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${reported ? "bg-brand-50 text-brand-700" : "bg-violet-50 text-violet-700"}`}>
          {reported ? "reported" : "modeled"}
        </span>
      </div>
      <div className="mt-1 text-2xl font-semibold text-gray-900">{r ? (reported ? fmt(r.value) : `~${fmt(r.value)}`) : "—"}</div>
      {r && !reported && <div className="mt-1 text-[11px] text-gray-500">Range {range(r)}</div>}
      {r && conf && (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-gray-500">
          Confidence <ConfBadge confidence={conf} />
        </div>
      )}
    </div>
  );
}
