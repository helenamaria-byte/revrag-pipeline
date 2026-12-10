"use client";

import { useLoad } from "@/components/useLoad";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { api, errMsg } from "@/components/api";
import { Badge, Empty, ErrorBox, ExtLink, Loading, Notice, PageHeader, btnPrimary, btnSecondary, fmtDateTime } from "@/components/ui";

type Alert = {
  id: number;
  title: string;
  url: string;
  snippet: string | null;
  alert_query: string | null;
  received_at: string | null;
  company_id: number | null;
  company_name: string | null;
};

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "matched" | "unmatched">("all");
  const [syncing, setSyncing] = useState(false);
  const [syncRes, setSyncRes] = useState<{ fetched: number; matched: number; new_signals: number } | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await api<{ alerts: Alert[] }>("/api/alerts");
      setAlerts(r.alerts ?? []);
    } catch (e) {
      setError(errMsg(e));
      setAlerts((a) => a ?? []);
    }
  }, []);

  useLoad(load);

  async function sync() {
    setSyncing(true);
    setSyncErr(null);
    setSyncRes(null);
    try {
      const r = await api<{ fetched: number; matched: number; new_signals: number; error?: string }>("/api/alerts/sync", { method: "POST" });
      if (r.error) throw new Error(r.error);
      setSyncRes(r);
      void load();
    } catch (e) {
      setSyncErr(errMsg(e));
    } finally {
      setSyncing(false);
    }
  }

  const view = useMemo(
    () => (alerts ?? []).filter((a) => filter === "all" || (filter === "matched" ? a.company_id != null : a.company_id == null)),
    [alerts, filter],
  );
  const matchedCount = (alerts ?? []).filter((a) => a.company_id != null).length;

  return (
    <div>
      <PageHeader
        title="Alerts"
        subtitle="Google Alerts ingested from Gmail (IMAP). Alerts that mention a tracked company become signals and re-score it."
        actions={
          <>
            <button className={btnSecondary} onClick={load}>
              Refresh
            </button>
            <button className={btnPrimary} onClick={sync} disabled={syncing}>
              {syncing ? "Syncing…" : "Sync now"}
            </button>
          </>
        }
      />
      {syncRes && (
        <Notice tone="success">
          Fetched {syncRes.fetched} alert{syncRes.fetched === 1 ? "" : "s"}, matched {syncRes.matched} to companies, created {syncRes.new_signals} new signal
          {syncRes.new_signals === 1 ? "" : "s"}.
        </Notice>
      )}
      <ErrorBox error={syncErr} />
      <ErrorBox error={error} onRetry={load} />

      <div className="mb-4 flex items-center gap-1 rounded-lg border border-gray-200 bg-white p-1 text-sm w-fit">
        {(["all", "matched", "unmatched"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-md px-3 py-1 font-medium ${filter === f ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-100"}`}
          >
            {f === "all" ? `All (${alerts?.length ?? 0})` : f === "matched" ? `Matched (${matchedCount})` : `Unmatched (${(alerts?.length ?? 0) - matchedCount})`}
          </button>
        ))}
      </div>

      {alerts == null ? (
        <Loading />
      ) : alerts.length === 0 ? (
        <Empty title="No alerts ingested yet">
          Set up Google Alerts for your target companies to arrive in the Gmail inbox configured in GMAIL_USER, then press “Sync now”.
        </Empty>
      ) : view.length === 0 ? (
        <Empty title={`No ${filter} alerts`} />
      ) : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
          {view.map((a) => (
            <li key={a.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <ExtLink href={a.url} className="font-medium">
                  {a.title}
                </ExtLink>
                <span className="whitespace-nowrap text-xs text-gray-500">{fmtDateTime(a.received_at)}</span>
              </div>
              {a.snippet && <p className="mt-1 text-sm text-gray-600">{a.snippet}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                {a.company_id != null ? (
                  <Link href={`/company/${a.company_id}`}>
                    <Badge tone="green">{a.company_name ?? `Company #${a.company_id}`}</Badge>
                  </Link>
                ) : (
                  <Badge tone="slate">Unmatched</Badge>
                )}
                {a.alert_query && <span className="text-gray-500">Alert: “{a.alert_query}”</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
