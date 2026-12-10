import type { ReactNode } from "react";
import Link from "next/link";

// Static pitch kit. Content comes only from docs/PITCH_KIT.md, docs/JTBD.md and docs/BUILD_REPORT.md.

const card = "rounded-3xl border border-gray-200/70 bg-white p-6 shadow-sm sm:p-8";
const eyebrow = "text-xs font-semibold uppercase tracking-wider text-[#1f7a4d]";
const h2 = "mt-1 text-xl font-semibold tracking-tight text-gray-900";

const code = (s: string) => <code className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-800">{s}</code>;

function Pill({ tone, children }: { tone: "green" | "amber" | "red" | "grey" | "new"; children: ReactNode }) {
  const tones = {
    green: "bg-green-100 text-[#14532d]",
    amber: "bg-amber-100 text-amber-800",
    red: "bg-red-100 text-red-700",
    grey: "bg-gray-100 text-gray-700",
    new: "bg-[#14532d] text-white",
  } as const;
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

function Section({ kicker, title, children, aside }: { kicker: string; title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className={card}>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className={eyebrow}>{kicker}</div>
          <h2 className={h2}>{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

const PITCH =
  "Pipeline-in-a-Box turns a list of Indian BFSI companies into a sourced shortlist of accounts with 1M+ real users, the people to talk to, and a reviewed first email, in minutes instead of days.";
const PROBLEM =
  "RevRag's AI agents create the most value at companies with millions of active users, but finding which BFSI companies really have that scale means hours of manual research per account, and the numbers that come back are often unsourced or stale. Sales time ends up spent on accounts that were never big enough, while the right accounts wait.";

const SCALE: { title: string; body: ReactNode; isNew?: boolean }[] = [
  {
    title: "Published MAU / DAU first",
    body: "If the company has published its monthly or daily active users, that number is used first, with its source link and date.",
  },
  {
    title: "Otherwise, Google Play's precise install count",
    body: (
      <>
        Installs count downloads, not active users, so the bar is 10× the 1M MAU bar.
        <span className="mt-3 flex flex-wrap gap-2">
          <Pill tone="green">≥10× bar: likely pass (estimate)</Pill>
          <Pill tone="amber">1–10×: needs review</Pill>
          <Pill tone="red">&lt;1×: fail</Pill>
        </span>
      </>
    ),
  },
  {
    title: "Customers never qualify alone",
    body: "A bank's customers include branch-only users, so a customer count is supporting evidence only. Chart rank is support only, too.",
  },
  {
    title: "Daily use and engagement",
    body: "DAU/MAU stickiness is shown only where a company publishes both. Play reviews per day is a relative engagement signal worth 10 of 100 score points, never converted into a user count. Android downloads per month come from daily snapshots of Play's precise install count.",
  },
  {
    title: "Review feedback and news contacts",
    isNew: true,
    body: "Pain themes from 1–2★ Play reviews (KYC / onboarding, support, loan status, collections) are used as a “why now” hook. Contacts are also extracted from news articles, kept only where the person's name and title appear in the article.",
  },
];

const SLIDES: { title: string; bullets: string[] }[] = [
  {
    title: "Problem",
    bullets: ["RevRag's value scales with users", "Finding BFSI accounts with real scale is slow and manual", "The numbers that come back are often unsourced"],
  },
  {
    title: "Who it's for / JTBD",
    bullets: ["RevRag SDRs and GTM lead", "“Show me only accounts with 1M+ real users”", "Why, who to talk to and what to say"],
  },
  {
    title: "How it works",
    bullets: [
      "ICP → candidates (seed + live India Finance charts)",
      "Scale from public proxies: reported MAU/DAU, then Play precise installs",
      "Pass / review / reject → signals, contacts → score → draft → board and CSV",
    ],
  },
  { title: "Live demo", bullets: ["The 3-minute script below", "Shortlist → company detail → approve a draft", "Rejected list, pipeline board, CSV export"] },
  {
    title: "Trust",
    bullets: [
      "Every number and person links to a source",
      "Ungrounded Gemini claims are dropped; projections are labelled",
      "npm run verify checks it; no email is ever sent automatically",
    ],
  },
  {
    title: "Roadmap",
    bullets: [
      "Daily Play install snapshots build real growth curves over time",
      "Tracxn funding data for signals (needs an API token); alert-driven re-scoring",
      "HubSpot API sync instead of CSV; reply-rate feedback into score weights",
    ],
  },
];

const DEMO: { t: string; page: string; say: string }[] = [
  { t: "0:00", page: "Dashboard (/)", say: "“This is the ICP: Indian BFSI, all ten segments, scale bar 1M monthly active users.” Point at the KPI row: candidates, passed, rejected, no data, drafts awaiting review." },
  { t: "0:15", page: "Dashboard", say: "Click Run pipeline (or show the finished run). “Every company goes through eight steps: find its apps, estimate scale, qualify, then growth, news, contacts, score, draft. Each step is one small job, so it runs inside serverless time limits.” Point at the live progress list." },
  { t: "0:40", page: "Shortlist (/shortlist)", say: "“These cleared the bar.” Point at one row: MAU estimate, proxy type, confidence badge, source link, precise Play installs and reviews/day (engagement). Hover the score to show the breakdown. Toggle rank by scale and back." },
  { t: "1:00", page: "Company detail (/company/[id]), a pass with a contact", say: "Scroll through: estimates with sources (“click any number, it opens the page it came from”); growth chart (“solid line is sourced, dashed is a projection, formula shown”); articles and signals; contacts with source and title; score breakdown." },
  { t: "1:40", page: "Company detail, draft editor", say: "“The email uses only facts we hold, and lists every insight with its source underneath.” Edit one word, click Approve. “Nothing is ever sent by the app. You copy it or open it in Gmail yourself.”" },
  { t: "2:00", page: "Rejected (/rejected)", say: "“Just as important: what we dropped and why.” Show one below bar and one no public data found. “No invented numbers. If we can't find it, we say so.”" },
  { t: "2:15", page: "Pipeline (/pipeline)", say: "Move the company you approved from qualified to ready to contact; add an owner." },
  { t: "2:25", page: "Shortlist or Dashboard", say: "Click CRM export (approved). “Only qualified accounts with a sourced contact and an approved draft leave the tool.”" },
  { t: "2:35", page: "Dashboard → Add a company", say: "Type a company that is not in the seed list (pick one live, ideally from Discover from charts), click Add and run, watch its steps complete. “New input, same rules.” Open its detail page when done, or show the steps running if time is short." },
  { t: "3:00", page: "Close", say: "“A sourced shortlist, the people, and a first email: minutes, not days. Every claim links to its source.”" },
];

const TIME: [string, string, ReactNode][] = [
  ["Sourced scale check per account", "~15–30 min", "Seconds of machine time; ~1–2 min of human review"],
  ["Contacts + first email per account", "~15–30 min", "Generated with sources; ~2–3 min to review and approve"],
  ["30-account list, end to end", "~15–30 hours", "Pipeline run of roughly 20–40 min (depends on Gemini quota and network) plus ~1–2 hours of review"],
  ["Rejected accounts", "Usually not recorded", "Kept with reason and evidence"],
  ["Source for each number", "Often missing", <>Always stored; checked by {code("npm run verify")}</>],
];

const QA: { q: string; a: string }[] = [
  {
    q: "How accurate are the MAU numbers?",
    a: "They are public proxies, not audited figures, and the app says so on every page. Each estimate shows its proxy type, source URL, date and a confidence label. Company-reported MAU is high confidence; press is medium (low if old); install bands are low to medium. Installs count downloads, so we require 10× the bar (10M+ precise Play installs) before calling an account a likely pass, and send 1×–10× to “needs review” instead of guessing. Customer counts never pass a company on their own: a bank's customers include branch-only users. Daily use is shown two ways: published DAU/MAU stickiness where a company reports both, and Play reviews per day as a relative engagement signal (10 of 100 score points), never converted into a user count. The point is to focus sales effort, and a human checks the evidence before outreach.",
  },
  {
    q: "Where do contacts come from?",
    a: "From Google-grounded web search, plus named people in news articles about the company. A person is kept only if their name and title appear in the cited source. No LinkedIn scraping, and email addresses are never guessed.",
  },
  {
    q: "Do you scrape LinkedIn?",
    a: "No. Contacts come only from Google-grounded public sources such as press releases, news and company pages, and we keep a person only if their name and title appear in that cited source. A LinkedIn URL is stored only if it shows up as a public search result. We never look for or guess email addresses.",
  },
  {
    q: "How do you stop the AI from making things up?",
    a: "Every research call uses Google Search grounding. A claim is kept only if the URL it cites is on a domain Google actually used as a grounding source; otherwise it is dropped. Projections are stored separately, labelled, and never counted as sources. npm run verify checks that every stored number and contact has a working source link.",
  },
  {
    q: "Does it scale beyond 30 companies?",
    a: "Yes. Work is split into one company-step per request through a job queue, so no request hits the serverless time limit. Store charts are cached daily. “Discover from charts” adds new candidates from the top 200 India Finance apps on both stores. The practical limit is the Gemini grounding quota, not the architecture; for larger lists you raise the quota or run overnight.",
  },
  {
    q: "What does it cost per account?",
    a: "Per qualified account the pipeline makes a handful of grounded Gemini calls (scale, growth, news, contacts, segment insight shared across a segment, draft); app-store and Wayback lookups are free. Neon and Vercel free tiers cover a demo. The measured per-account figure is to be filled in from the Gemini usage dashboard after the test run; we state the measured figure, not a guess.",
  },
  {
    q: "What if a store scraper breaks?",
    a: "The step records the error and the company is judged on the remaining evidence, or marked “no public data found”. Nothing is filled in.",
  },
  {
    q: "Is anything sent automatically?",
    a: "No. There is no email-sending code. Drafts go draft → approved → sent manually, and only a person marks them sent.",
  },
];

export default function PitchPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-1 py-2">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#14532d] via-[#166534] to-[#1f7a4d] p-8 text-white shadow-lg sm:p-10">
        <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">Pitch kit</span>
            <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">Pipeline-in-a-Box for RevRag</span>
          </div>
          <p className="mt-6 max-w-4xl text-2xl font-semibold leading-snug tracking-tight sm:text-3xl">{PITCH}</p>
          <div className="mt-8 max-w-4xl rounded-2xl bg-white/10 p-5 ring-1 ring-white/15">
            <div className="text-xs font-semibold uppercase tracking-wider text-green-100">The problem</div>
            <p className="mt-2 text-sm leading-relaxed text-green-50">{PROBLEM}</p>
          </div>
          <Link
            href="/jtbd"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14532d] shadow-sm transition hover:bg-green-50"
          >
            See the job to be done →
          </Link>
        </div>
      </section>

      {/* Scale */}
      <Section kicker="Method" title="How we measure scale">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {SCALE.map((s, i) => (
            <div key={s.title} className="flex flex-col rounded-3xl border border-gray-200/70 bg-gray-50/60 p-5">
              <div className="flex items-center justify-between">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#14532d] text-sm font-semibold text-white">{i + 1}</span>
                {s.isNew && <Pill tone="new">New</Pill>}
              </div>
              <div className="mt-4 text-sm font-semibold text-gray-900">{s.title}</div>
              <div className="mt-2 text-sm leading-relaxed text-gray-600">{s.body}</div>
            </div>
          ))}
        </div>
      </Section>

      {/* Slides */}
      <Section kicker="Deck" title="6-slide outline">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SLIDES.map((s, i) => (
            <div key={s.title} className="flex aspect-video flex-col rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1f7a4d]">Slide {i + 1}</span>
                <span className="h-1.5 w-10 rounded-full bg-[#1f7a4d]/30" />
              </div>
              <div className="mt-2 text-xl font-bold tracking-tight text-gray-900">{s.title}</div>
              <ul className="mt-auto space-y-1.5">
                {s.bullets.map((b) => (
                  <li key={b} className="flex gap-2 text-xs leading-snug text-gray-600">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1f7a4d]" />
                    {b}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      {/* Demo */}
      <Section kicker="Demo" title="3-minute demo script">
        <p className="mb-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Before the demo, make sure the run has finished and pick the companies you click from your own test run. Do not name a result you have not
          seen in the app. Backup if the network or Gemini quota fails live: use the run already in the database and say so plainly.
        </p>
        <ol className="relative ml-3 border-l-2 border-green-100">
          {DEMO.map((d) => (
            <li key={d.t} className="relative pb-6 pl-8 last:pb-0">
              <span className="absolute -left-[13px] top-0 flex h-6 w-6 items-center justify-center rounded-full bg-[#166534] ring-4 ring-white">
                <span className="h-2 w-2 rounded-full bg-white" />
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-[#14532d] px-2.5 py-0.5 font-mono text-xs font-semibold text-white">{d.t}</span>
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">{d.page}</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-gray-700">{d.say}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Time saved */}
      <Section kicker="Impact" title="Time saved" aside={<Pill tone="amber">Estimates, not measurements</Pill>}>
        <div className="overflow-x-auto rounded-2xl border border-gray-200">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500" />
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Manual research</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#1f7a4d]">Pipeline-in-a-Box</th>
              </tr>
            </thead>
            <tbody>
              {TIME.map(([k, before, after]) => (
                <tr key={k} className="border-t border-gray-100">
                  <td className="px-4 py-3 align-top font-medium text-gray-900">{k}</td>
                  <td className="px-4 py-3 align-top text-gray-600">{before}</td>
                  <td className="px-4 py-3 align-top text-gray-800">{after}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Q&A */}
      <Section kicker="Q&A" title="Likely judge questions">
        <div className="space-y-3">
          {QA.map((x) => (
            <details key={x.q} className="group rounded-2xl border border-gray-200 bg-gray-50/60 px-5 py-4 open:bg-white open:shadow-sm">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-semibold text-gray-900 [&::-webkit-details-marker]:hidden">
                {x.q}
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-green-100 text-[#14532d] transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-gray-700">{x.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <p className="pb-4 text-center text-xs text-gray-500">Scale estimates are public proxies to focus effort, not audited figures.</p>
    </div>
  );
}
