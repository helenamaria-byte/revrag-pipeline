"use client";

import { useSyncExternalStore } from "react";

/** Global "Verified data only" switch: hides modeled and third-party-estimated figures, keeping published (reported) and measured data. */
const KEY = "revrag_verified_only";
const EVENT = "revrag:verified";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function apply(on: boolean) {
  if (on) document.documentElement.setAttribute("data-verified-only", "");
  else document.documentElement.removeAttribute("data-verified-only");
}

function subscribe(cb: () => void) {
  const h = () => cb();
  window.addEventListener(EVENT, h);
  window.addEventListener("storage", h);
  return () => {
    window.removeEventListener(EVENT, h);
    window.removeEventListener("storage", h);
  };
}

export function VerifiedToggle() {
  const on = useSyncExternalStore(subscribe, () => {
    const v = read();
    apply(v);
    return v;
  }, () => false);
  function toggle() {
    try {
      localStorage.setItem(KEY, on ? "0" : "1");
    } catch {
      /* storage unavailable */
    }
    apply(!on);
    window.dispatchEvent(new Event(EVENT));
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={toggle}
      title="When on, only published (reported) and measured figures are shown; modeled and third-party estimates are hidden."
      className="ml-auto flex shrink-0 items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700 shadow-xs hover:bg-gray-50"
      data-tour="verified-toggle"
    >
      <span className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${on ? "bg-brand-600" : "bg-gray-300"}`}>
        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : "translate-x-0.5"}`} />
      </span>
      <span className="hidden sm:inline">Verified data only</span>
      <span className="sm:hidden">Verified</span>
    </button>
  );
}
