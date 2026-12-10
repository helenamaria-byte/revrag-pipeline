"use client";

import type { ReactNode } from "react";

export const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50";
export const btnPrimary = `${btn} bg-brand-800 text-white shadow-sm hover:bg-brand-700`;
export const btnSecondary = `${btn} border border-gray-300 bg-white text-gray-800 hover:border-brand-700 hover:text-brand-800`;
export const btnDanger = `${btn} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
export const input =
  "rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-xs focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border border-gray-200/70 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_16px_rgba(16,24,40,0.04)] ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 pt-5 pb-1">
          {title && <h2 className="text-base font-semibold text-gray-900">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="px-6 pb-6 pt-4">{children}</div>
    </section>
  );
}

export function ErrorBox({ error, onRetry }: { error: string | null | undefined; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="my-3 flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      <span className="break-words">{error}</span>
      {onRetry && (
        <button className="shrink-0 font-medium underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "success" | "warn" }) {
  const c = {
    info: "border-indigo-200 bg-indigo-50 text-indigo-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    warn: "border-amber-200 bg-amber-50 text-amber-900",
  }[tone];
  return <div className={`my-3 rounded-2xl border px-4 py-2.5 text-sm ${c}`}>{children}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50/60 px-6 py-10 text-center">
      <p className="text-sm font-medium text-gray-700">{title}</p>
      {children && <div className="mt-2 text-sm text-gray-500">{children}</div>}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-6 text-sm text-gray-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-gray-300 border-t-indigo-600" />
      {label}
    </div>
  );
}

export function Badge({ children, tone = "gray", title }: { children: ReactNode; tone?: "gray" | "green" | "amber" | "red" | "indigo" | "slate"; title?: string }) {
  const c = {
    gray: "bg-gray-100 text-gray-700 ring-gray-200",
    slate: "bg-slate-100 text-slate-600 ring-slate-200",
    green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    amber: "bg-amber-50 text-amber-800 ring-amber-200",
    red: "bg-red-50 text-red-700 ring-red-200",
    indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  }[tone];
  return (
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${c}`}>
      {children}
    </span>
  );
}

export const VERDICT_LABEL: Record<string, string> = {
  pass: "Pass",
  needs_review: "Needs review",
  fail_below_bar: "Below bar",
  fail_no_data: "No public data found",
};

export function VerdictBadge({ verdict }: { verdict: string | null | undefined }) {
  if (!verdict) return <Badge tone="slate">Not run</Badge>;
  const tone = verdict === "pass" ? "green" : verdict === "needs_review" ? "amber" : verdict === "fail_below_bar" ? "red" : "slate";
  return <Badge tone={tone}>{VERDICT_LABEL[verdict] ?? verdict}</Badge>;
}

export function ConfBadge({ confidence }: { confidence: string | null | undefined }) {
  if (!confidence) return null;
  const tone = confidence === "high" ? "green" : confidence === "medium" ? "amber" : "gray";
  return (
    <Badge tone={tone} title={`${confidence} confidence`}>
      {confidence}
    </Badge>
  );
}

export function DraftBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <span className="text-xs text-gray-400">no draft</span>;
  const tone = status === "approved" ? "green" : status === "sent_manually" ? "indigo" : status === "discarded" ? "slate" : "amber";
  const label: Record<string, string> = { draft: "Awaiting review", approved: "Approved", sent_manually: "Sent manually", discarded: "Discarded" };
  return <Badge tone={tone}>{label[status] ?? status}</Badge>;
}

export function ExtLink({ href, children, className = "" }: { href: string | null | undefined; children?: ReactNode; className?: string }) {
  if (!href) return null;
  let label: ReactNode = children;
  if (label == null) {
    try {
      label = new URL(href).hostname.replace(/^www\./, "");
    } catch {
      label = "source";
    }
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`text-indigo-600 hover:underline ${className}`}>
      {label}
    </a>
  );
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
        active ? "border-brand-800 bg-brand-800 text-white" : "border-gray-200 bg-white text-gray-700 hover:border-brand-600 hover:text-brand-800"
      }`}
    >
      {children}
    </button>
  );
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const t = Date.parse(d);
  if (Number.isNaN(t)) return d;
  return new Date(t).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" });
}

export function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const t = Date.parse(d);
  if (Number.isNaN(t)) return d;
  return new Date(t).toLocaleString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function pct(v: number | null | undefined, digits = 0): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

export function JobStatusBadge({ status }: { status: string }) {
  const tone = status === "done" ? "green" : status === "error" ? "red" : status === "running" ? "indigo" : "gray";
  return <Badge tone={tone}>{status}</Badge>;
}

/** Small circular progress ring (score 0–100). */
export function ScoreRing({ value, size = 44, stroke = 5, max = 100, label }: { value: number | null | undefined; size?: number; stroke?: number; max?: number; label?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }} title={value == null ? "Not scored" : `Score ${value}/${max}`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e7ebe8" strokeWidth={stroke} />
        {value != null && (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#166534" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * frac} ${c}`} />
        )}
      </svg>
      <span className="absolute text-center font-semibold tabular-nums text-gray-900" style={{ fontSize: Math.max(10, size * 0.28) }}>
        {label ?? (value == null ? "—" : Math.round(value))}
      </span>
    </span>
  );
}

/** Round arrow icon button used on KPI tiles. */
export function ArrowDot({ dark = false }: { dark?: boolean }) {
  return (
    <span
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition group-hover:rotate-45 ${
        dark ? "border-white/40 bg-white text-brand-800" : "border-gray-200 bg-white text-gray-700"
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 17 17 7M9 7h8v8" />
      </svg>
    </span>
  );
}

/** Client-side tab strip. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: ReactNode }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1 rounded-full border border-gray-200/70 bg-white p-1 shadow-xs">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => onChange(t.key)}
          className={`rounded-full px-4 py-1.5 text-sm font-medium transition ${
            value === t.key ? "bg-brand-800 text-white shadow-sm" : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** "reported" vs "estimate" label for a number. */
export function KindLabel({ kind }: { kind: "reported" | "estimate" | "measured" }) {
  const c = { reported: "bg-brand-50 text-brand-700", estimate: "bg-amber-50 text-amber-800", measured: "bg-sky-50 text-sky-700" }[kind];
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${c}`}>{kind}</span>;
}

/** "reported" when a company or the press published the number; otherwise it is an estimate/proxy. */
export function proxyKind(proxy: string | null | undefined): "reported" | "estimate" {
  return proxy && /reported$/.test(proxy) ? "reported" : "estimate";
}
