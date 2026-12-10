import type { ReactNode } from "react";
import Link from "next/link";

// Static "job to be done" page. Content comes only from docs/JTBD.md and docs/PITCH_KIT.md.
// docs/JTBD.md has no forces (push/pull/anxiety/habit) section, so none is shown here.

const card = "rounded-3xl border border-gray-200/70 bg-white p-6 shadow-sm sm:p-8";
const eyebrow = "text-xs font-semibold uppercase tracking-wider text-[#1f7a4d]";
const h2 = "mt-1 text-xl font-semibold tracking-tight text-gray-900";

const code = (s: string) => <code className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-800">{s}</code>;

const JTBD =
  "When RevRag's GTM team is deciding which Indian BFSI companies to go after, they want to see only the ones with real digital user scale (1M+ monthly active users), why each one qualifies, who to talk to and what to say, so they spend sales time only on accounts where RevRag's product can create real value.";

const USERS: { role: string; who: string }[] = [
  { role: "Primary", who: "The RevRag SDR or GTM lead who builds the target-account list and writes first-touch outreach." },
  { role: "Also", who: "Founders doing founder-led sales, who need a short, defensible list rather than a long one." },
  { role: "Downstream", who: "The account executive who picks up a qualified account and needs the “why now” and the evidence in one place." },
];

const MANUAL = [
  "Googling each company",
  "Opening Play Store pages",
  "Reading annual reports and press for user numbers",
  "Searching LinkedIn for the right people",
  "Pasting findings into a spreadsheet",
];

const OUTCOMES = [
  "A shortlist of companies that clear the scale bar, each with a source link for the scale claim and a confidence label.",
  "A rejected list that says why each company was dropped, so nobody re-researches it next month.",
  "For every qualified account: growth trend, recent digital activity, the freshest buying signal, and one to three named decision-makers, all sourced.",
  "A first-touch email draft that uses only facts that can be checked, ready for a human to edit and approve.",
  "Everything exportable to the CRM in one click.",
];

const SUCCESS: [string, ReactNode][] = [
  ["Time from ICP to a qualified, sourced shortlist (30 seed accounts)", "Under 30 minutes of pipeline run time, with a human reviewing results rather than researching"],
  ["Share of shortlisted accounts with a sourced scale estimate (source URL that resolves)", <>100% (enforced by {code("npm run verify")})</>],
  ["Share of displayed contacts with a source URL and title", "100%"],
  ["Share of drafts reviewed by a person before use", "100% (nothing is sent by the app)"],
  ["Qualified accounts with at least one sourced decision-maker", "Track per run; aim for most of the shortlist"],
  ["First-touch reply rate on approved drafts", "Target to be set by RevRag against its current baseline (track in the CRM after export)"],
];

const STEPS: { title: string; body: string }[] = [
  { title: "ICP", body: "Indian BFSI, all ten segments, scale bar 1M monthly active users." },
  { title: "Candidates", body: "Seed list plus live India Finance top charts (“Discover from charts”), or a company added by hand." },
  {
    title: "Scale check",
    body: "Published MAU/DAU first, then Google Play's precise installs (≥10× bar likely pass, 1–10× needs review, <1× fail). Customer counts never qualify alone. Rejected accounts keep their reason.",
  },
  {
    title: "Signals, feedback, contacts",
    body: "Growth, news and buying signals; pain themes from 1–2★ Play reviews as a “why now” hook; named decision-makers from grounded search and news articles, kept only if name and title appear in the cited source.",
  },
  { title: "Score", body: "A 0–100 fit score with a visible breakdown; Play reviews per day is an engagement signal worth 10 points." },
  { title: "Draft", body: "A first-touch email using only facts we hold, with every insight's source listed. A person edits and approves it; nothing is sent by the app." },
  { title: "Board and CSV", body: "Move accounts across the pipeline board and export a research CSV of every account, or a CRM CSV of approved outreach only (verify the import mapping in a test portal)." },
];

export default function JtbdPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-8 px-1 py-2">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#14532d] via-[#166534] to-[#1f7a4d] p-8 text-white shadow-lg sm:p-10">
        <div className="pointer-events-none absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
        <div className="relative">
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">Job to be done</span>
          <blockquote className="mt-6 max-w-4xl text-xl font-medium leading-relaxed sm:text-2xl">“{JTBD}”</blockquote>
          <p className="mt-6 max-w-3xl text-sm leading-relaxed text-green-50">
            RevRag&apos;s AI agents (voice and chat) help BFSI companies engage, onboard, convert and retain users, and that value grows with the number of
            users a company has to reach. So user scale is the first filter, and it has to be evidence-based, not a guess.
          </p>
          <Link
            href="/pitch"
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#14532d] shadow-sm transition hover:bg-green-50"
          >
            Back to the pitch kit →
          </Link>
        </div>
      </section>

      {/* Who */}
      <section className={card}>
        <div className={eyebrow}>The user</div>
        <h2 className={h2}>Who it&apos;s for</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {USERS.map((u) => (
            <div key={u.role} className="rounded-3xl border border-gray-200/70 bg-gray-50/60 p-5">
              <span className="inline-flex rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-[#14532d]">{u.role}</span>
              <p className="mt-3 text-sm leading-relaxed text-gray-700">{u.who}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Manual way */}
      <section className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className={eyebrow}>Today</div>
            <h2 className={h2}>The manual way and what it costs</h2>
          </div>
          <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-800">Estimate, not a measurement</span>
        </div>
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_auto]">
          <div>
            <div className="flex flex-wrap gap-2">
              {MANUAL.map((m) => (
                <span key={m} className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700">
                  {m}
                </span>
              ))}
            </div>
            <p className="mt-5 text-sm leading-relaxed text-gray-600">
              The results are uneven: numbers often have no source, old press figures get reused, and there is no consistent rule for &ldquo;big
              enough&rdquo;.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:w-80">
            <div className="rounded-2xl bg-gray-50 p-4">
              <div className="text-2xl font-semibold text-gray-900">30–60 min</div>
              <div className="mt-1 text-xs text-gray-500">per account (scale check, contacts, first email)</div>
            </div>
            <div className="rounded-2xl bg-gray-50 p-4">
              <div className="text-2xl font-semibold text-gray-900">15–30 h</div>
              <div className="mt-1 text-xs text-gray-500">for a 30-account list</div>
            </div>
          </div>
        </div>
      </section>

      {/* Outcomes & success */}
      <section className={card}>
        <div className={eyebrow}>Outcomes</div>
        <h2 className={h2}>Desired outcomes and success measures</h2>
        <ol className="mt-6 grid gap-3 md:grid-cols-2">
          {OUTCOMES.map((o, i) => (
            <li key={o} className="flex gap-3 rounded-2xl bg-gray-50/80 p-4 text-sm leading-relaxed text-gray-700">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#14532d] text-xs font-semibold text-white">{i + 1}</span>
              {o}
            </li>
          ))}
        </ol>
        <div className="mt-6 overflow-x-auto rounded-2xl border border-gray-200">
          <table className="w-full border-collapse text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">Metric</th>
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#1f7a4d]">Target</th>
              </tr>
            </thead>
            <tbody>
              {SUCCESS.map(([m, t]) => (
                <tr key={m} className="border-t border-gray-100">
                  <td className="px-4 py-3 align-top font-medium text-gray-900">{m}</td>
                  <td className="px-4 py-3 align-top text-gray-700">{t}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* How the product does the job */}
      <section className={card}>
        <div className={eyebrow}>The product</div>
        <h2 className={h2}>How Pipeline-in-a-Box does the job</h2>
        <ol className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-3xl border border-gray-200/70 bg-gray-50/60 p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#14532d] text-sm font-semibold text-white">{i + 1}</span>
                <span className="text-sm font-semibold text-gray-900">{s.title}</span>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-gray-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <p className="pb-4 text-center text-xs text-gray-500">Scale estimates are public proxies to focus effort, not audited figures.</p>
    </div>
  );
}
