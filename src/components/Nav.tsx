"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/shortlist", label: "Shortlist" },
  { href: "/rejected", label: "Rejected" },
  { href: "/pipeline", label: "Pipeline" },
  { href: "/alerts", label: "Alerts" },
  { href: "/icp", label: "ICP" },
  { href: "/pitch", label: "Pitch kit" },
];

export function Nav() {
  const pathname = usePathname() ?? "/";
  const [busy, setBusy] = useState(false);
  if (pathname.startsWith("/login")) return null;

  async function logout() {
    setBusy(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } catch {
      // ignore: we navigate to /login regardless
    }
    window.location.href = "/login";
  }

  return (
    <header className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold text-white">RR</span>
          <span className="text-sm font-semibold text-gray-900">
            Pipeline-in-a-Box <span className="font-normal text-gray-400">· RevRag</span>
          </span>
        </Link>
        <nav className="flex flex-1 flex-wrap items-center gap-1">
          {LINKS.map((l) => {
            const active = l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded-md px-2.5 py-1.5 text-sm font-medium transition ${
                  active ? "bg-indigo-50 text-indigo-700" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2">
          <a
            href="/api/export"
            className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            title="Download CSV (HubSpot-ready)"
          >
            Export CSV
          </a>
          <button
            onClick={logout}
            disabled={busy}
            className="rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50"
          >
            {busy ? "Logging out…" : "Logout"}
          </button>
        </div>
      </div>
    </header>
  );
}
