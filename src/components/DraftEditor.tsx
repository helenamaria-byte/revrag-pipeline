"use client";

import { useState } from "react";
import { api, errMsg } from "./api";
import type { CompanyDetail, Draft } from "./types";
import { DraftBadge, ErrorBox, ExtLink, Notice, btnDanger, btnPrimary, btnSecondary, fmtDateTime, input } from "./ui";

export function DraftEditor({ draft, contact, onChanged }: { draft: Draft; contact?: CompanyDetail["contacts"][number]; onChanged: (d: Draft) => void }) {
  const [subject, setSubject] = useState(draft.subject ?? "");
  const [body, setBody] = useState(draft.body ?? "");
  const [status, setStatus] = useState(draft.status);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = subject !== (draft.subject ?? "") || body !== (draft.body ?? "");

  async function patch(label: string, payload: Record<string, unknown>) {
    setBusy(label);
    setError(null);
    setMsg(null);
    try {
      const d = await api<Draft>(`/api/drafts/${draft.id}`, { method: "PATCH", body: payload });
      const next = { ...draft, ...(d && typeof d === "object" ? d : {}), ...payload } as Draft;
      setStatus(next.status);
      onChanged(next);
      setMsg(label === "save" ? "Saved." : `Status: ${String(next.status).replace(/_/g, " ")}.`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setMsg("Copied to clipboard.");
    } catch {
      setError("Could not access the clipboard. Select the text and copy it manually.");
    }
  }

  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const locked = status === "discarded";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="text-gray-700">
          To:{" "}
          {contact ? (
            <span className="font-medium">
              {contact.full_name} <span className="font-normal text-gray-500">— {contact.title}</span>
            </span>
          ) : (
            <span className="text-gray-500">contact not linked</span>
          )}
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <DraftBadge status={status} /> updated {fmtDateTime(draft.updated_at)}
        </div>
      </div>
      <input className={`${input} w-full font-medium`} value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" disabled={locked} />
      <textarea className={`${input} min-h-56 w-full font-mono text-[13px] leading-relaxed`} value={body} onChange={(e) => setBody(e.target.value)} disabled={locked} />
      <div className="flex flex-wrap gap-2">
        <button className={btnSecondary} disabled={!!busy || !dirty || locked} onClick={() => patch("save", { subject, body })}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
        <button
          className={btnPrimary}
          disabled={!!busy || locked || status === "approved"}
          onClick={() => patch("approve", dirty ? { subject, body, status: "approved" } : { status: "approved" })}
        >
          {busy === "approve" ? "Approving…" : status === "approved" ? "Approved" : "Approve"}
        </button>
        <button className={btnSecondary} disabled={!!busy || locked || status === "sent_manually"} onClick={() => patch("sent", { status: "sent_manually" })}>
          Mark sent manually
        </button>
        <button className={btnSecondary} onClick={copy}>
          Copy
        </button>
        <a className={btnSecondary} href={gmail} target="_blank" rel="noopener noreferrer" title="Opens a Gmail compose window with no recipient; you add it and send yourself.">
          Open in Gmail
        </a>
        {status === "discarded" ? (
          <button className={btnSecondary} disabled={!!busy} onClick={() => patch("restore", { status: "draft" })}>
            Restore draft
          </button>
        ) : (
          <button
            className={btnDanger}
            disabled={!!busy}
            onClick={() => {
              if (window.confirm("Discard this draft?")) void patch("discard", { status: "discarded" });
            }}
          >
            Discard
          </button>
        )}
      </div>
      {msg && <Notice tone="success">{msg}</Notice>}
      <ErrorBox error={error} />
      {draft.insights_used && draft.insights_used.length > 0 && (
        <div className="rounded-md bg-gray-50 p-3">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">Insights used</div>
          <ul className="space-y-1 text-sm">
            {draft.insights_used.map((ins, i) => (
              <li key={i}>
                <span className="font-medium text-gray-700">{ins.label}:</span> <span className="text-gray-600">{ins.text}</span>{" "}
                {ins.source_url && <ExtLink href={ins.source_url} className="text-xs" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
