"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "./api";

type Msg = { role: "user" | "assistant"; content: string };

const STORAGE_KEY = "ask-dashboard-v1";
const MAX_STORED = 40;

const STARTERS = [
  "Which passing companies have no reported MAU?",
  "Why is Bajaj Finserv high confidence?",
  "Top 5 accounts to contact this week",
  "How is modeled MAU calculated?",
];
const COMPANY_STARTERS = [
  "Summarize this company's evidence",
  "Why does this company have its confidence level?",
  "Is this company's MAU reported or modeled?",
  "Who should we contact here, and why now?",
];

function loadHistory(): Msg[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(v)
      ? v.filter((m): m is Msg => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- minimal, safe markdown (no HTML injection)

function renderInline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  // [text](url) | **bold** | `code`
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[1] != null) {
      const label = m[1];
      const href = m[2];
      if (href.startsWith("/") && !href.startsWith("//")) {
        out.push(
          <Link key={k} href={href} className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900">
            {label}
          </Link>,
        );
      } else if (/^https?:\/\//i.test(href)) {
        out.push(
          <a key={k} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900">
            {label}
          </a>,
        );
      } else {
        out.push(label);
      }
    } else if (m[3] != null) {
      out.push(<strong key={k} className="font-semibold text-gray-900">{m[3]}</strong>);
    } else if (m[4] != null) {
      out.push(<code key={k} className="rounded bg-gray-100 px-1 py-0.5 text-[12px]">{m[4]}</code>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Markdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      const k = `p${blocks.length}`;
      blocks.push(
        <p key={k} className="my-1.5">
          {para.map((line, j) => (
            <Fragment key={j}>
              {j > 0 && <br />}
              {renderInline(line, `${k}-${j}`)}
            </Fragment>
          ))}
        </p>,
      );
      para = [];
    }
  };
  const flushList = () => {
    if (list) {
      const k = `l${blocks.length}`;
      const items = list.items.map((it, j) => <li key={j}>{renderInline(it, `${k}-${j}`)}</li>);
      blocks.push(
        list.ordered ? (
          <ol key={k} className="my-1.5 list-decimal space-y-1 pl-5">{items}</ol>
        ) : (
          <ul key={k} className="my-1.5 list-disc space-y-1 pl-5">{items}</ul>
        ),
      );
      list = null;
    }
  };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*•]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const heading = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (bullet || numbered) {
      flushPara();
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
    } else if (!line.trim()) {
      flushPara();
      flushList();
    } else if (heading) {
      flushPara();
      flushList();
      blocks.push(
        <p key={`h${blocks.length}`} className="mt-2 mb-1 font-semibold text-gray-900">
          {renderInline(heading[1].replace(/\*\*/g, ""), `h${blocks.length}`)}
        </p>,
      );
    } else if (list && /^\s{2,}\S/.test(raw)) {
      list.items[list.items.length - 1] += " " + line.trim(); // continuation of a bullet
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return <>{blocks}</>;
}

// ---------------------------------------------------------------- widget

export function ChatWidget() {
  const pathname = usePathname() ?? "/";
  const companyMatch = pathname.match(/^\/company\/(\d+)(?:\/|$)/);
  const companyId = companyMatch ? Number(companyMatch[1]) : null;

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>(loadHistory);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_STORED)));
    } catch {
      /* storage full or blocked: history just won't survive navigation */
    }
  }, [messages]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, loading, error, open]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function send(history: Msg[]) {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ answer: string }>("/api/chat", {
        method: "POST",
        body: { messages: history.slice(-8), companyId: companyId ?? undefined, path: pathname },
      });
      setMessages([...history, { role: "assistant", content: res.answer }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function ask(text: string) {
    const q = text.trim();
    if (!q || loading) return;
    const next: Msg[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    setDraft("");
    void send(next);
  }

  function retry() {
    if (loading || !messages.length || messages[messages.length - 1].role !== "user") return;
    void send(messages);
  }

  function reset() {
    setMessages([]);
    setError(null);
    setDraft("");
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      ask(draft);
    }
  }

  const starters = companyId ? COMPANY_STARTERS : STARTERS;
  if (pathname.startsWith("/login")) return null;

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-label="Ask the dashboard"
          className="fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col overflow-hidden rounded-t-3xl border border-gray-200 bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-24 sm:h-[560px] sm:max-h-[calc(100dvh-8rem)] sm:w-[380px] sm:rounded-3xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-brand-800 px-4 py-3 text-white">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">Ask the dashboard</h2>
              <p className="truncate text-[11px] text-brand-100">{companyId ? "About this company and the portfolio" : "About the companies and their data"}</p>
            </div>
            <div className="flex items-center gap-1">
              {messages.length > 0 && (
                <button onClick={reset} className="rounded-full px-2 py-1 text-xs text-brand-100 hover:bg-brand-700 hover:text-white" title="Start a new conversation">
                  New chat
                </button>
              )}
              <button onClick={() => setOpen(false)} className="rounded-full p-1.5 hover:bg-brand-700" aria-label="Close">
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>
          </div>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm leading-relaxed text-gray-800">
            {messages.length === 0 && (
              <div>
                <p className="mb-3 text-gray-600">Ask about qualification, MAU evidence, scores, contacts or readiness. Try:</p>
                <div className="flex flex-col gap-2">
                  {starters.map((s) => (
                    <button
                      key={s}
                      onClick={() => ask(s)}
                      className="rounded-2xl border border-brand-200 bg-brand-50 px-3 py-2 text-left text-[13px] text-brand-900 transition hover:border-brand-500 hover:bg-brand-100"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-700 px-3 py-2 text-white">{m.content}</div>
                </div>
              ) : (
                <div key={i} className="flex justify-start">
                  <div className="max-w-[92%] break-words rounded-2xl rounded-bl-md bg-gray-100 px-3 py-1.5">
                    <Markdown text={m.content} />
                  </div>
                </div>
              ),
            )}
            {loading && (
              <div className="flex justify-start" aria-live="polite" aria-label="Thinking">
                <div className="flex gap-1 rounded-2xl rounded-bl-md bg-gray-100 px-3 py-3">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            )}
            {error && !loading && (
              <div className="flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">
                <span className="break-words">{error}</span>
                <button onClick={retry} className="shrink-0 font-medium underline">
                  Retry
                </button>
              </div>
            )}
          </div>

          <div className="border-t border-gray-100 px-3 pt-2 pb-3">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={2000}
                placeholder="Ask a question…"
                className="max-h-32 min-h-[40px] flex-1 resize-none rounded-2xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
              <button
                onClick={() => ask(draft)}
                disabled={loading || !draft.trim()}
                aria-label="Send"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-800 text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
                  <path d="M3.4 2.6a.75.75 0 0 0-1 .9l1.9 5.8a.75.75 0 0 0 .6.5l6.1.9-6.1.9a.75.75 0 0 0-.6.5l-1.9 5.8a.75.75 0 0 0 1 .9l14.2-7a.75.75 0 0 0 0-1.4l-14.2-7Z" />
                </svg>
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] text-gray-400">Answers come from this dashboard&apos;s data; check sources before using.</p>
          </div>
        </div>
      )}

      <button
        id="chat-launcher"
        data-tour="chat"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close Ask the dashboard" : "Ask the dashboard"}
        aria-expanded={open}
        title="Ask the dashboard"
        className={`fixed right-5 bottom-5 z-50 h-14 w-14 items-center justify-center rounded-full bg-brand-800 text-white shadow-lg ring-4 ring-white/70 transition hover:bg-brand-700 focus:outline-none focus-visible:ring-brand-300 ${open ? "hidden sm:flex" : "flex"}`}
      >
        {open ? (
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
            <path d="M8.5 10.5h7M8.5 13.5h4.5" />
          </svg>
        )}
      </button>
    </>
  );
}
