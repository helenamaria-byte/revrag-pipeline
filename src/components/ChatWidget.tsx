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

/** Inline markdown AST: plain text, **strong**, *em*, `code` and [links](href), nestable (code is always literal). */
export type InlineNode =
  | string
  | { type: "strong" | "em"; children: InlineNode[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: InlineNode[] };

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const isSpace = (c: string | undefined) => c == null || /\s/.test(c);

/** If a [label](href) link starts at i, return its parts and the index just past it. */
function matchLink(s: string, i: number): { label: string; href: string; end: number } | null {
  if (s[i] !== "[") return null;
  let depth = 0;
  let j = i;
  for (; j < s.length; j++) {
    if (s[j] === "`") {
      const close = s.indexOf("`", j + 1);
      if (close < 0) break;
      j = close;
    } else if (s[j] === "[") depth++;
    else if (s[j] === "]" && --depth === 0) break;
  }
  if (j >= s.length || s[j] !== "]" || s[j + 1] !== "(") return null;
  const m = /^\(\s*<?([^\s()<>]+)>?(?:\s+"[^"]*")?\s*\)/.exec(s.slice(j + 1));
  if (!m || j === i + 1) return null;
  return { label: s.slice(i + 1, j), href: m[1], end: j + 1 + m[0].length };
}

/** Index of the closing emphasis delimiter for an opener at `from`, skipping code spans and links. */
function findClose(s: string, from: number, delim: string): number {
  for (let j = from; j < s.length; j++) {
    const c = s[j];
    if (c === "`") {
      const close = s.indexOf("`", j + 1);
      if (close < 0) return -1;
      j = close;
      continue;
    }
    if (c === "[") {
      const link = matchLink(s, j);
      if (link) {
        j = link.end - 1;
        continue;
      }
    }
    if (s.startsWith(delim, j) && j > from && !isSpace(s[j - 1])) {
      if (delim.length === 1) {
        // a single * or _ closer must not be part of a ** / __ run, and _ must sit at a word boundary
        if (s[j + 1] === delim || s[j - 1] === delim) continue;
        if (delim === "_" && isWordChar(s[j + 1])) continue;
      }
      return j;
    }
  }
  return -1;
}

export function parseInline(s: string, inLink = false): InlineNode[] {
  const out: InlineNode[] = [];
  let buf = "";
  const flush = () => {
    if (buf) out.push(buf);
    buf = "";
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "`") {
      const close = s.indexOf("`", i + 1);
      if (close > i + 1) {
        flush();
        out.push({ type: "code", text: s.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    } else if (c === "[" && !inLink) {
      const link = matchLink(s, i);
      if (link) {
        flush();
        out.push({ type: "link", href: link.href, children: parseInline(link.label, true) });
        i = link.end;
        continue;
      }
    } else if (c === "*" || c === "_") {
      const double = s[i + 1] === c;
      const delim = double ? c + c : c;
      const after = s[i + delim.length];
      const opens = !isSpace(after) && after !== c && !(c === "_" && isWordChar(s[i - 1]));
      if (opens) {
        const close = findClose(s, i + delim.length, delim);
        if (close > i + delim.length) {
          flush();
          out.push({ type: double ? "strong" : "em", children: parseInline(s.slice(i + delim.length, close), inLink) });
          i = close + delim.length;
          continue;
        }
      }
      // not emphasis: keep the whole delimiter run literal
      buf += delim;
      i += delim.length;
      continue;
    }
    buf += c;
    i++;
  }
  flush();
  return out;
}

const LINK_CLASS = "font-medium text-brand-700 underline decoration-brand-300 underline-offset-2 hover:text-brand-900";

function renderNodes(nodes: InlineNode[], key: string): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}-${i}`;
    if (typeof n === "string") return <Fragment key={k}>{n}</Fragment>;
    switch (n.type) {
      case "strong":
        return <strong key={k} className="font-semibold text-gray-900">{renderNodes(n.children, k)}</strong>;
      case "em":
        return <em key={k}>{renderNodes(n.children, k)}</em>;
      case "code":
        return <code key={k} className="rounded bg-gray-100 px-1 py-0.5 text-[12px]">{n.text}</code>;
      case "link": {
        const label = renderNodes(n.children, k);
        if ((n.href.startsWith("/") && !n.href.startsWith("//")) || n.href.startsWith("#")) {
          return <Link key={k} href={n.href} className={LINK_CLASS}>{label}</Link>;
        }
        if (/^https?:\/\//i.test(n.href)) {
          return <a key={k} href={n.href} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>{label}</a>;
        }
        return <Fragment key={k}>{label}</Fragment>; // unknown scheme (javascript:, mailto:, ...): label only
      }
    }
  });
}

function renderInline(text: string, key: string): ReactNode[] {
  return renderNodes(parseInline(text), key);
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
                <div className="mb-3 max-w-[92%] rounded-2xl rounded-bl-md bg-gray-100 px-3 py-2">
                  <p>Hi! {companyId ? "Ask me about this company, the portfolio," : "Ask me about the companies, the portfolio,"} or how the numbers are worked out.</p>
                </div>
                <p className="mb-2 text-[12px] text-gray-500">Try one of these:</p>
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
