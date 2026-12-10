"use client";

import type { ReactNode } from "react";

export const btn =
  "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50";
export const btnPrimary = `${btn} bg-indigo-600 text-white hover:bg-indigo-700`;
export const btnSecondary = `${btn} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;
export const btnDanger = `${btn} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
export const input =
  "rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm text-gray-900 shadow-xs focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, actions, children, className = "" }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-gray-200 bg-white shadow-xs ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-3">
          {title && <h2 className="text-sm font-semibold text-gray-800">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

export function ErrorBox({ error, onRetry }: { error: string | null | undefined; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="my-3 flex items-start justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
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
  return <div className={`my-3 rounded-md border px-3 py-2 text-sm ${c}`}>{children}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 bg-gray-50 px-6 py-10 text-center">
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
    <span title={title} className={`inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${c}`}>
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
      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
        active ? "border-indigo-600 bg-indigo-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:border-gray-400"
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
