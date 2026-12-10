"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { btnPrimary, btnSecondary } from "./ui";

/** Window event that (re)starts the tour from step 1. */
export const TOUR_EVENT = "revrag:tour";
/** Set once the visitor finishes or skips the tour; auto-start never runs again after that. */
export const TOUR_DONE_KEY = "revrag_tour_done";
/** Current step, so a full page load mid-tour (e.g. a hard navigation) resumes instead of restarting. */
const TOUR_STEP_KEY = "revrag_tour_step";

export function startTour() {
  window.dispatchEvent(new CustomEvent(TOUR_EVENT));
}

type Step = {
  id: string;
  title: string;
  body: string;
  /** CSS selectors tried in order; the first visible match is highlighted. None visible → centered card. */
  targets: string[];
  /** Page the step lives on; the tour navigates there and waits for the target. */
  path?: string;
  /** Lives on a company profile, opened from the Shortlist's first row. Skipped when no company is available. */
  company?: boolean;
};

const STEPS: Step[] = [
  {
    id: "nav",
    title: "Find your way around",
    body: "The sidebar holds every view: Menu for working accounts, General for the method, pitch material and exports. Restart this tour any time with “Take the tour”.",
    targets: ['[data-tour="sidebar"]', '[data-tour="menu-button"]'],
  },
  {
    id: "kpis",
    path: "/",
    title: "Dashboard at a glance",
    body: "How many companies passed the MAU bar, need a human check, were rejected, and how many drafts are waiting for review. Click a tile to open that list.",
    targets: ['[data-tour="kpis"]'],
  },
  {
    id: "companies",
    path: "/companies",
    title: "Reported vs modeled scale",
    body: "Each tile labels its scale figure: REPORTED means the company or the press published it, ESTIMATE is a public proxy. Violet MODELED figures are our estimates for companies that publish no MAU/DAU.",
    targets: ['[data-tour="company-scale"]', '[data-tour="companies-grid"]'],
  },
  {
    id: "shortlist",
    path: "/shortlist",
    title: "The Shortlist",
    body: "Companies that clear the MAU bar or need a human check, ranked by score. Every number links to its public source; click a name to open the profile.",
    targets: ['[data-tour="shortlist-table"]'],
  },
  {
    id: "verdict",
    company: true,
    title: "Verdict and confidence",
    body: "Each profile opens with pass, review or reject plus a confidence level. The “Why … confidence” bullets list exactly which evidence drove it.",
    targets: ['[data-tour="company-why"]', '[data-tour="company-verdict"]'],
  },
  {
    id: "modeled",
    company: true,
    title: "Modeled MAU / DAU",
    body: "When a company doesn't publish user numbers, we model them from store installs, review activity and ratings. The card shows the estimate, its range and the inputs behind it.",
    targets: ['[data-tour="modeled-card"]', '[data-tour="company-overview"]'],
  },
  {
    id: "pipeline",
    path: "/pipeline",
    title: "Pipeline board",
    body: "Move accounts through outreach stages here. Drag cards between columns, or use the stage menu on each card.",
    targets: ['[data-tour="nav-pipeline"]'],
  },
  {
    id: "methodology",
    path: "/methodology",
    title: "How the numbers are made",
    body: "The Methodology page explains evidence classes, the MAU bar, modeling and scoring in plain language.",
    targets: ['[data-tour="nav-methodology"]'],
  },
  {
    id: "chat",
    title: "Ask the assistant",
    body: "Have a question about a company, a score or the method? Open the chat from any page.",
    targets: ['[data-tour="chat"]'],
  },
  {
    id: "exports",
    title: "Take the data with you",
    body: "Download the full research export, or a CRM file with only human-approved accounts. Nothing is sent anywhere automatically.",
    targets: ['[data-tour="exports"]'],
  },
];

const WAIT_MS = 3000;
const PAD = 8; // space between target and cut-out edge
const GAP = 14; // space between cut-out and card
const MARGIN = 12; // min distance from viewport edges

type Box = { top: number; left: number; width: number; height: number };

function isVisible(el: Element) {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  return getComputedStyle(el).visibility !== "hidden";
}

function findTarget(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    let list: NodeListOf<HTMLElement>;
    try {
      list = document.querySelectorAll<HTMLElement>(sel);
    } catch {
      continue;
    }
    for (const el of list) if (isVisible(el)) return el;
  }
  return null;
}

/** First company profile linked from the Shortlist (if the Shortlist is on screen), or the current profile. */
function findCompanyPath(): string | null {
  const link = document.querySelector<HTMLAnchorElement>('[data-tour="shortlist-company-link"]');
  const href = link?.getAttribute("href");
  if (href && href.startsWith("/company/")) return href;
  if (window.location.pathname.startsWith("/company/")) return window.location.pathname;
  return null;
}

function samePath(path: string) {
  return window.location.pathname.replace(/\/$/, "") === path.replace(/\/$/, "");
}

/** Poll until we are on `path` (if given) and a target is visible, or time runs out. */
function waitForTarget(step: Step, path: string | undefined, cancelled: () => boolean): Promise<HTMLElement | null> {
  const started = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      if (cancelled()) return resolve(null);
      const onPage = !path || samePath(path);
      const el = onPage ? findTarget(step.targets) : null;
      if (el) return resolve(el);
      if (Date.now() - started > WAIT_MS) return resolve(null);
      window.setTimeout(tick, 100);
    };
    tick();
  });
}

function rectOf(el: Element | null): Box | null {
  if (!el || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(v, Math.max(lo, hi)));
}

/** Cut-out (clamped to the viewport) and card position for the current target. */
function layout(rect: Box | null, vw: number, vh: number, cardH: number) {
  const cardW = Math.min(380, vw - MARGIN * 2);
  if (!rect) {
    return { hole: null, card: { left: (vw - cardW) / 2, top: Math.max(MARGIN, (vh - cardH) / 2), width: cardW } };
  }
  const x1 = Math.max(4, rect.left - PAD);
  const y1 = Math.max(4, rect.top - PAD);
  const x2 = Math.min(vw - 4, rect.left + rect.width + PAD);
  const y2 = Math.min(vh - 4, rect.top + rect.height + PAD);
  const hole: Box = { left: x1, top: y1, width: Math.max(0, x2 - x1), height: Math.max(0, y2 - y1) };
  const cx = clamp(hole.left + hole.width / 2 - cardW / 2, MARGIN, vw - cardW - MARGIN);
  const cy = clamp(hole.top + hole.height / 2 - cardH / 2, MARGIN, vh - cardH - MARGIN);
  let card: { left: number; top: number; width: number };
  if (vh - y2 >= cardH + GAP + MARGIN) card = { left: cx, top: y2 + GAP, width: cardW };
  else if (y1 >= cardH + GAP + MARGIN) card = { left: cx, top: y1 - GAP - cardH, width: cardW };
  else if (vw - x2 >= cardW + GAP + MARGIN) card = { left: x2 + GAP, top: cy, width: cardW };
  else if (x1 >= cardW + GAP + MARGIN) card = { left: x1 - GAP - cardW, top: cy, width: cardW };
  // Target fills the screen: float the card over its bottom edge.
  else card = { left: (vw - cardW) / 2, top: Math.max(MARGIN, vh - cardH - MARGIN), width: cardW };
  return { hole, card };
}

type View = { index: number; el: HTMLElement | null };
type Geo = { rect: Box | null; vw: number; vh: number };

export function Tour() {
  const router = useRouter();
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [geo, setGeo] = useState<Geo>({ rect: null, vw: 1024, vh: 768 });
  const [cardH, setCardH] = useState(200);
  const cardRef = useRef<HTMLDivElement>(null);
  const run = useRef(0);
  const indexRef = useRef(0);
  const companyPath = useRef<string | null>(null);
  const prevFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const bodyId = useId();

  const close = useCallback(() => {
    run.current++;
    setView(null);
    setBusy(false);
    try {
      sessionStorage.removeItem(TOUR_STEP_KEY);
      localStorage.setItem(TOUR_DONE_KEY, "1");
    } catch {
      /* storage unavailable */
    }
    prevFocus.current?.focus?.();
  }, []);

  const go = useCallback(
    async (start: number, dir: 1 | -1) => {
      const id = ++run.current;
      let i = start;
      let path: string | undefined;
      for (; i >= 0 && i < STEPS.length; i += dir) {
        const s = STEPS[i];
        if (!s.company) {
          path = s.path;
          break;
        }
        const p = companyPath.current ?? findCompanyPath();
        if (p) {
          companyPath.current = p;
          path = p;
          break;
        }
      }
      if (i >= STEPS.length) return close();
      if (i < 0) i = 0;
      indexRef.current = i;
      try {
        sessionStorage.setItem(TOUR_STEP_KEY, String(i));
      } catch {
        /* storage unavailable */
      }
      setBusy(true);
      if (path && !samePath(path)) router.push(path);
      const el = await waitForTarget(STEPS[i], path, () => id !== run.current);
      if (id !== run.current) return;
      if (el) {
        const r = el.getBoundingClientRect();
        const offscreen = r.top < 80 || r.bottom > window.innerHeight - 16 || r.left < 0 || r.right > window.innerWidth;
        if (offscreen) el.scrollIntoView({ block: r.height > window.innerHeight * 0.7 ? "start" : "center", behavior: "smooth" });
      }
      setView({ index: i, el });
      setGeo({ rect: rectOf(el), vw: window.innerWidth, vh: window.innerHeight });
      setBusy(false);
    },
    [router, close],
  );

  const begin = useCallback(() => {
    if (!document.querySelector("[data-tour-card]")) {
      prevFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    companyPath.current = null;
    void go(0, 1);
  }, [go]);

  const next = useCallback(() => void go(indexRef.current + 1, 1), [go]);
  const back = useCallback(() => {
    if (indexRef.current > 0) void go(indexRef.current - 1, -1);
  }, [go]);

  // Restart from the sidebar button; auto-start once for first-time visitors.
  useEffect(() => {
    const onStart = () => begin();
    window.addEventListener(TOUR_EVENT, onStart);
    let timer: number | undefined;
    let done = true;
    let resume = -1;
    try {
      done = !!localStorage.getItem(TOUR_DONE_KEY);
      const saved = sessionStorage.getItem(TOUR_STEP_KEY);
      if (saved != null && /^\d+$/.test(saved)) resume = Math.min(Number(saved), STEPS.length - 1);
    } catch {
      /* storage unavailable: don't auto-start */
    }
    if (resume >= 0) timer = window.setTimeout(() => void go(resume, 1), 600);
    else if (!done) timer = window.setTimeout(begin, 900);
    return () => {
      window.removeEventListener(TOUR_EVENT, onStart);
      if (timer) window.clearTimeout(timer);
    };
  }, [begin, go]);

  const open = view != null;
  const step = view ? STEPS[view.index] : null;

  // Keep the cut-out on the target while scrolling, resizing, or as the page settles.
  useEffect(() => {
    if (!view) return;
    let el = view.el;
    const targets = STEPS[view.index].targets;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (el && !el.isConnected) el = findTarget(targets);
      if (!el && view.el) el = findTarget(targets);
      const rect = rectOf(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setGeo((g) =>
        g.vw === vw &&
        g.vh === vh &&
        g.rect?.top === rect?.top &&
        g.rect?.left === rect?.left &&
        g.rect?.width === rect?.width &&
        g.rect?.height === rect?.height
          ? g
          : { rect, vw, vh },
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const poll = window.setInterval(schedule, 300);
    schedule();
    return () => {
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.clearInterval(poll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [view]);

  // Track the card's height for placement.
  useEffect(() => {
    const card = cardRef.current;
    if (!open || !card) return;
    const ro = new ResizeObserver(() => setCardH(card.offsetHeight));
    ro.observe(card);
    return () => ro.disconnect();
  }, [open]);

  // Focus the card on every step.
  useEffect(() => {
    if (view) cardRef.current?.focus({ preventScroll: true });
  }, [view]);

  // Keyboard: Esc closes, arrows move.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) && !t.closest("[data-tour-card]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, next, back]);

  if (!view || !step) return null;

  const { hole, card } = layout(geo.rect, geo.vw, geo.vh, cardH);
  const last = view.index === STEPS.length - 1;

  // Keep Tab inside the card while the tour is open.
  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab" || !cardRef.current) return;
    const items = Array.from(cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
    if (!items.length) return;
    const first = items[0];
    const lastItem = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
      e.preventDefault();
      lastItem.focus();
    } else if (!e.shiftKey && document.activeElement === lastItem) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-[1000]" data-tour-overlay>
      {/* Blocks clicks on the page behind the tour. */}
      <div className={`absolute inset-0 ${hole ? "" : "bg-slate-900/55"}`} aria-hidden="true" />
      {hole && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl ring-2 ring-brand-300 transition-all duration-200 ease-out"
          style={{ ...hole, boxShadow: "0 0 0 9999px rgba(15, 23, 42, 0.55)" }}
        />
      )}
      <div
        ref={cardRef}
        data-tour-card
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        onKeyDown={trapTab}
        className="absolute rounded-3xl border border-gray-200/70 bg-white p-5 shadow-[0_8px_32px_rgba(16,24,40,0.18)] outline-none transition-[top,left] duration-200 ease-out focus-visible:ring-2 focus-visible:ring-brand-300"
        style={card}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-brand-700">
            Step {view.index + 1} of {STEPS.length}
          </span>
          <button type="button" onClick={close} className="text-xs font-medium text-gray-500 hover:text-gray-900 hover:underline">
            Skip tour
          </button>
        </div>
        <h2 id={titleId} className="mt-3 text-base font-semibold text-gray-900">
          {step.title}
        </h2>
        <p id={bodyId} className="mt-1.5 text-sm leading-relaxed text-gray-600">
          {step.body}
        </p>
        {!view.el && <p className="mt-2 text-xs text-gray-400">This part isn&apos;t on screen right now.</p>}
        <div className="mt-3 flex gap-1" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s.id} className={`h-1 flex-1 rounded-full ${i <= view.index ? "bg-brand-600" : "bg-gray-200"}`} />
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="hidden text-[11px] text-gray-400 sm:inline">← → to move · Esc to close</span>
          <div className="ml-auto flex gap-2">
            <button type="button" className={btnSecondary} onClick={back} disabled={view.index === 0 || busy}>
              Back
            </button>
            <button type="button" className={btnPrimary} onClick={last ? close : next} disabled={busy}>
              {busy ? "Loading…" : last ? "Finish" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
