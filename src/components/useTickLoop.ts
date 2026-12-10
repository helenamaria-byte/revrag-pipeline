"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errMsg } from "./api";

export type TickEntry = { job_id: number; company: string; step: string; status: string; error?: string | null; at: number };
type TickResponse = { processed: Omit<TickEntry, "at"> | null; remaining: number };

const WORKERS = 5;
const MAX_LOG = 200;

/**
 * Drives the server-side job queue by calling POST /api/pipeline/tick from the browser
 * with 5 concurrent workers until no jobs remain or the user presses Stop.
 */
export function useTickLoop(onFinished?: () => void) {
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState<TickEntry[]>([]);
  const [done, setDone] = useState(0);
  const [errors, setErrors] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const mounted = useRef(true);
  const finishedCb = useRef(onFinished);

  useEffect(() => {
    finishedCb.current = onFinished;
  }, [onFinished]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopRef.current = true;
    };
  }, []);

  const worker = useCallback(async () => {
    let consecutiveErrors = 0;
    let idle = 0;
    while (!stopRef.current && mounted.current) {
      try {
        const r = await api<TickResponse>("/api/pipeline/tick", { method: "POST" });
        consecutiveErrors = 0;
        if (!mounted.current) return;
        setRemaining(r.remaining);
        if (r.processed) {
          idle = 0;
          const entry: TickEntry = { ...r.processed, at: Date.now() };
          setLog((l) => [entry, ...l].slice(0, MAX_LOG));
          setDone((d) => d + 1);
          if (entry.status === "error") setErrors((e) => e + 1);
        } else {
          if (r.remaining === 0) return;
          // Jobs exist but none were claimable (another worker holds them): wait a moment.
          idle++;
          if (idle > 60) return;
          await new Promise((res) => setTimeout(res, 1500));
        }
        if (r.remaining === 0) return;
      } catch (e) {
        consecutiveErrors++;
        if (mounted.current) setError(errMsg(e));
        if (consecutiveErrors >= 3) {
          stopRef.current = true;
          return;
        }
        await new Promise((res) => setTimeout(res, 2000));
      }
    }
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    setStopped(false);
    setError(null);
    setDone(0);
    setErrors(0);
    setLog([]);
    setRemaining(null);
    setRunning(true);
    try {
      await Promise.all(Array.from({ length: WORKERS }, () => worker()));
    } finally {
      runningRef.current = false;
      if (mounted.current) {
        setRunning(false);
        setStopped(stopRef.current);
        finishedCb.current?.();
      }
    }
  }, [worker]);

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  const total = remaining == null ? null : done + remaining;
  const progress = total ? done / total : running ? 0 : null;

  return { start, stop, running, log, done, errors, remaining, total, progress, error, stopped };
}

export type TickLoop = ReturnType<typeof useTickLoop>;
