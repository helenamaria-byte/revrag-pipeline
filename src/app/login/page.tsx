"use client";

import { useState, type FormEvent } from "react";
import { api, errMsg } from "@/components/api";
import { ErrorBox, btnPrimary, input } from "@/components/ui";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/login", { method: "POST", body: { password } });
      window.location.href = "/";
    } catch (err) {
      setError(errMsg(err).startsWith("401") ? "Wrong password." : errMsg(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-gray-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 text-sm font-bold text-white">RR</span>
          <div>
            <h1 className="text-base font-semibold text-gray-900">Pipeline-in-a-Box</h1>
            <p className="text-xs text-gray-500">RevRag · BFSI prospecting</p>
          </div>
        </div>
        <label className="mb-1 block text-sm font-medium text-gray-700" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          type="password"
          autoFocus
          autoComplete="current-password"
          className={`${input} w-full`}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorBox error={error} />
        <button type="submit" className={`${btnPrimary} mt-4 w-full`} disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
