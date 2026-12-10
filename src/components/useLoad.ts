"use client";

import { useEffect } from "react";

/** Runs an async loader on mount and whenever the loader identity changes (client-side data fetching). */
export function useLoad(load: () => unknown) {
  useEffect(() => {
    void load();
  }, [load]);
}
