import type { ReactNode } from "react";
import { Badge, Card, PageHeader } from "@/components/ui";

// Static pitch kit. Content comes only from docs/PITCH_KIT.md and docs/JTBD.md.

const th = "border-b border-gray-200 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500";
const td = "border-b border-gray-100 px-3 py-2 align-top text-sm text-gray-700";

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`${td} ${j === 0 ? "font-medium text-gray-900" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const code = (s: string) => <code className="rounded bg-gray-100 px-1 py-0.5 text-xs">{s}</code>;

const PITCH =
  "Pipeline-in-a-Box turns a list of Indian BFSI companies into a sourced shortlist of accounts with 1M+ real users, the people to talk to, and a reviewed first email, in minutes instead of days.";
const PROBLEM =
  "RevRag's AI agents create the most value at companies with millions of active users, but finding which BFSI companies really have that scale means hours of manual research per account, and the numbers that come back are often unsourced or stale. Sales time ends up spent on accounts that were never big enough, while the right accounts wait.";

const JTBD =
  "When RevRag's GTM team is deciding which Indian BFSI companies to go after, they want to see only the ones with real digital user scale (1M+ monthly active users), why each one qualifies, who to talk to and what to say, so they spend sales time only on accounts where RevRag's product can create real value.";

const USERS = [
  ["Primary", "The RevRag SDR or GTM lead who builds the target-account list and writes first-touch outreach."],
  ["Also", "Founders doing founder-led sales, who need a short, defensible list rather than a long one."],
  ["Downstream", "The account executive who picks up a qualified account and needs the “why now” and the evidence in one place."],
];

const SUCCESS: ReactNode[][] = [
  ["Time from ICP to a qualified, sourced shortlist (30 seed accounts)", "Under 30 minutes of pipeline run time, with a human reviewing results rather than researching"],
  ["Share of shortlisted accounts with a sourced scale estimate (source URL that resolves)", <>100% (enforced by {code("npm run verify")})</>],
  ["Share of displayed contacts with a source URL and title", "100%"],
  ["Share of drafts reviewed by a person before use", "100% (nothing is sent by the app)"],
  ["Qualified accounts with at least one sourced decision-maker", "Track per run; aim for most of the shortlist"],
  ["First-touch reply rate on approved drafts", "Target to be set by RevRag against its current baseline (track in the CRM after export)"],
];

const SCALE: { k: string; title: string; body: ReactNode }[] = [
  {
    k: "a",
    title: "Published MAU / DAU first",
    body: "If the company has published its monthly or daily active users, that number is used first, with its source link and date.",
  },
  {
    k: "b",
    title: "Otherwise, Google Play’s precise install count",
    body: (
      <>
        Installs count downloads, not active users, so the bar is 10× the 1M MAU bar:{" "}
        <Badge tone="green">10M+ installs: likely pass</Badge> (labelled as an estimate),{" "}
        <Badge tone="amber">1M–10M: needs review</Badge>, <Badge tone="red">under 1M: fail</Badge>.
      </>
    ),
  },
  {
    k: "c",
    title: "Customer counts never qualify on their own",
    body: "A bank’s customers include branch-only users, so a customer count is supporting evidence only.",
  },
  {
    k: "d",
    title: "Daily use (DAU)",
    body: (
      <>
        Where a company reports both DAU and MAU, we show published DAU and DAU/MAU stickiness (in our current run: PhonePe 0.54, Groww 0.55).
        Play reviews per day is a relative engagement signal worth 10 of 100 score points, and is never converted into a user count.
      </>
    ),
  },
  {
    k: "e",
    title: "Android downloads per month",
    body: "Measured from daily snapshots of Google Play’s precise install count, which also build real growth curves over time.",
  },
];

const SLIDES: { title: string; body: string }[] = [
  { title: "Problem", body: "RevRag’s value scales with users. Finding BFSI accounts with real scale is slow, manual and unsourced." },
  {
    title: "Who it’s for / JTBD",
    body: "RevRag SDRs and GTM lead. “Show me only accounts with 1M+ real users, why, who to talk to and what to say.”",
  },
  {
    title: "How it works",
    body: "ICP → candidates (seed + live India Finance charts) → scale from public proxies (reported MAU/DAU first, then Google Play’s precise install count; customer counts never qualify on their own; chart rank only as support) → engagement from Play reviews per day → pass / needs review / reject with reason → growth, news, signals, contacts → fit score → draft → board and CSV.",
  },
  { title: "Live demo", body: "The 3-minute script below." },
  {
    title: "Trust",
    body: "No invented data: every number and person links to a source, Gemini claims without a grounding citation are dropped, projections are labelled, rejected list shows reasons, npm run verify checks it, and no email is ever sent automatically.",
  },
  {
    title: "Roadmap",
    body: "Daily snapshots of Play’s precise install count already measure Android downloads per month and build real growth curves over time; Tracxn funding data for signals and discovery (needs an API token); alert-driven re-scoring when a new signal lands; CRM sync (HubSpot API instead of CSV); reply-rate feedback into the score weights.",
  },
];

const DEMO: ReactNode[][] = [
  ["0:00", <>Dashboard ({code("/")})</>, "“This is the ICP: Indian BFSI, all ten segments, scale bar 1M monthly active users.” Point at the KPI row: candidates, passed, rejected, no data, drafts awaiting review."],
  ["0:15", "Dashboard", "Click Run pipeline (or show the finished run). “Every company goes through eight steps: find its apps, estimate scale, qualify, then growth, news, contacts, score, draft. Each step is one small job, so it runs inside serverless time limits.” Point at the live progress list."],
  ["0:40", <>Shortlist ({code("/shortlist")})</>, "“These cleared the bar.” Point at one row: MAU estimate, proxy type, confidence badge, source link, precise Play installs and reviews/day (engagement). Hover the score to show the breakdown. Toggle rank by scale and back."],
  ["1:00", <>Company detail ({code("/company/[id]")}), a pass with a contact</>, "Scroll through: estimates with sources (“click any number, it opens the page it came from”); growth chart (“solid line is sourced, dashed is a projection, formula shown”); articles and signals; contacts with source and title; score breakdown."],
  ["1:40", "Company detail, draft editor", "“The email uses only facts we hold, and lists every insight with its source underneath.” Edit one word, click Approve. “Nothing is ever sent by the app. You copy it or open it in Gmail yourself.”"],
  ["2:00", <>Rejected ({code("/rejected")})</>, "“Just as important: what we dropped and why.” Show one below bar and one no public data found. “No invented numbers. If we can’t find it, we say so.”"],
  ["2:15", <>Pipeline ({code("/pipeline")})</>, "Move the company you approved from qualified to ready to contact; add an owner."],
  ["2:25", "Shortlist or Dashboard", "Click Download CSV (HubSpot-ready). “Company, scale, source, contact, score, draft: straight into the CRM.”"],
  ["2:35", "Dashboard → Add a company", "Type a company that is not in the seed list (pick one live, ideally from Discover from charts), click Add and run, watch its steps complete. “New input, same rules.” Open its detail page when done, or show the steps running if time is short."],
  ["3:00", "—", "Close: “A sourced shortlist, the people, and a first email: minutes, not days. Every claim links to its source.”"],
];

const TIME: ReactNode[][] = [
  ["Sourced scale check per account", "~15–30 min", "Seconds of machine time; ~1–2 min of human review"],
  ["Contacts + first email per account", "~15–30 min", "Generated with sources; ~2–3 min to review and approve"],
  ["30-account list, end to end", "~15–30 hours", "Pipeline run of roughly 20–40 min (depends on Gemini quota and network) plus ~1–2 hours of review"],
  ["Rejected accounts", "Usually not recorded", "Kept with reason and evidence"],
  ["Source for each number", "Often missing", <>Always stored; checked by {code("npm run verify")}</>],
];

const QA: { q: string; a: string }[] = [
  {
    q: "How accurate are the MAU numbers?",
    a: "They are public proxies, not audited figures, and the app says so on every page. Each estimate shows its proxy type, source URL, date and a confidence label. Company-reported MAU is high confidence; press is medium (low if old); install bands are low to medium. Installs count downloads, so we require 10× the bar (10M+ precise Play installs) before calling an account a likely pass, and send 1×–10× to “needs review” instead of guessing. Customer counts never pass a company on their own: a bank’s customers include branch-only users. Daily use is shown two ways: published DAU/MAU stickiness where a company reports both, and Play reviews per day as a relative engagement signal (10 of 100 score points), never converted into a user count. The point is to focus sales effort, and a human checks the evidence before outreach.",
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
    <div className="space-y-6">
      <PageHeader title="Pitch kit" subtitle="Pipeline-in-a-Box for RevRag: the pitch, the job, how scale is measured, the deck, the demo and likely questions." />

      <Card title="The pitch">
        <p className="text-lg font-medium leading-relaxed text-gray-900">{PITCH}</p>
        <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">The problem</h3>
        <p className="mt-1 text-sm leading-relaxed text-gray-700">{PROBLEM}</p>
      </Card>

      <Card title="Job to be done">
        <blockquote className="border-l-4 border-indigo-300 bg-indigo-50/50 px-4 py-3 text-sm leading-relaxed text-gray-800">{JTBD}</blockquote>
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Who it&apos;s for</h3>
            <ul className="mt-2 space-y-2 text-sm text-gray-700">
              {USERS.map(([k, v]) => (
                <li key={k}>
                  <span className="font-medium text-gray-900">{k}:</span> {v}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Today&apos;s manual cost</h3>
            <p className="mt-2 text-sm leading-relaxed text-gray-700">
              Done by hand: Googling each company, opening Play Store pages, reading annual reports and press coverage for user numbers, searching
              LinkedIn for the right people, and pasting findings into a spreadsheet. Roughly <strong>30–60 minutes per account</strong>, so{" "}
              <strong>15–30 hours for a 30-account list</strong> (an estimate, not a measurement). Numbers often have no source, old press figures get
              reused, and there is no consistent rule for &ldquo;big enough&rdquo;.
            </p>
          </div>
        </div>
        <h3 className="mb-2 mt-6 text-xs font-semibold uppercase tracking-wide text-gray-500">Success measures</h3>
        <Table head={["Metric", "Target"]} rows={SUCCESS} />
      </Card>

      <Card title="How we measure scale">
        <ol className="space-y-3">
          {SCALE.map((s) => (
            <li key={s.k} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-indigo-700">
                {s.k}
              </span>
              <div>
                <div className="text-sm font-medium text-gray-900">{s.title}</div>
                <div className="mt-0.5 text-sm leading-relaxed text-gray-600">{s.body}</div>
              </div>
            </li>
          ))}
        </ol>
      </Card>

      <Card title="6-slide outline">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SLIDES.map((s, i) => (
            <div key={s.title} className="flex flex-col rounded-lg border border-gray-200 bg-gray-50 p-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold text-white">{i + 1}</span>
                <span className="text-sm font-semibold text-gray-900">{s.title}</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-gray-700">{s.body}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card title="3-minute demo script">
        <p className="mb-3 text-sm text-gray-600">
          Before the demo, make sure the run has finished and pick the companies you click from your own test run. Do not name a result you have not
          seen in the app. Backup if the network or Gemini quota fails live: use the run already in the database and say so plainly.
        </p>
        <Table head={["Time", "Page", "Click / say"]} rows={DEMO} />
      </Card>

      <Card title="Time saved (estimate)">
        <p className="mb-3 text-sm text-gray-600">These are estimates, not measurements.</p>
        <Table head={["", "Manual research", "Pipeline-in-a-Box"]} rows={TIME} />
      </Card>

      <Card title="Likely judge questions">
        <div className="divide-y divide-gray-100">
          {QA.map((x) => (
            <details key={x.q} className="group py-3">
              <summary className="cursor-pointer list-none text-sm font-medium text-gray-900 marker:hidden">
                <span className="mr-2 inline-block text-indigo-600 transition group-open:rotate-90">▸</span>
                {x.q}
              </summary>
              <p className="mt-2 pl-5 text-sm leading-relaxed text-gray-700">{x.a}</p>
            </details>
          ))}
        </div>
      </Card>

      <p className="text-center text-xs text-gray-500">Scale estimates are public proxies to focus effort, not audited figures.</p>
    </div>
  );
}
