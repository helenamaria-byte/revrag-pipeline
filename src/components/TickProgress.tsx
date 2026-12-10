"use client";

import type { TickLoop } from "./useTickLoop";
import { Badge, ErrorBox, btnSecondary } from "./ui";

export function TickProgress({ loop, showIdle = false }: { loop: TickLoop; showIdle?: boolean }) {
  const { running, log, done, errors, remaining, progress, error, stopped, stop } = loop;
  if (!running && log.length === 0 && !error && !showIdle) return null;
  const p = progress == null ? 0 : Math.max(0, Math.min(1, progress));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-2 text-gray-700">
          {running ? (
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-gray-300 border-t-indigo-600" />
          ) : (
            <span className={`h-2.5 w-2.5 rounded-full ${stopped ? "bg-amber-500" : "bg-emerald-500"}`} />
          )}
          <span>
            {running ? "Running" : stopped ? "Stopped" : log.length ? "Finished" : "Idle"} — {done} step{done === 1 ? "" : "s"} processed
            {remaining != null && `, ${remaining} remaining`}
            {errors > 0 && <span className="text-red-600">, {errors} error{errors === 1 ? "" : "s"}</span>}
          </span>
        </div>
        {running && (
          <button className={btnSecondary} onClick={stop}>
            Stop
          </button>
        )}
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${(p * 100).toFixed(1)}%` }} />
      </div>
      <ErrorBox error={error} />
      {log.length > 0 && (
        <div className="max-h-64 overflow-auto rounded-md border border-gray-100">
          <table className="w-full text-xs">
            <tbody>
              {log.map((e, i) => (
                <tr key={`${e.job_id}-${e.at}-${i}`} className="border-b border-gray-50 last:border-0">
                  <td className="whitespace-nowrap px-2 py-1 text-gray-400">{new Date(e.at).toLocaleTimeString()}</td>
                  <td className="px-2 py-1 font-medium text-gray-800">{e.company}</td>
                  <td className="px-2 py-1 text-gray-600">{e.step}</td>
                  <td className="px-2 py-1">
                    <Badge tone={e.status === "done" ? "green" : e.status === "error" ? "red" : "gray"}>{e.status}</Badge>
                  </td>
                  <td className="px-2 py-1 text-red-600">{e.error ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
