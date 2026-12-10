import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { Badge, ConfBadge, VerdictBadge } from "@/components/ui";
import { DEFAULT_ICP, PIPELINE_STAGES, SEGMENTS, STEPS, type Step } from "@/lib/constants";
import {
  baseConfidence,
  CORROBORATED_WHY,
  decide,
  fmt,
  SOURCE_LABEL,
  sourceStartWhy,
  type Confidence,
  type EstimateIn,
  type EvidenceClass,
  type StoreIn,
  type Verdict,
} from "@/lib/qualify";
import { CONFIDENCE_LEGEND } from "@/lib/explain";
import { buildCalibration, defaultRatio, defaultStickiness, describeMethod, IOS_UPLIFT, methodLabel, METHODS, modelScale, type ProxyInput } from "@/lib/proxy";
import { cagr, classifySignal, computeScore, WEIGHTS } from "@/lib/scoring";
import { deriveReadiness, MANUAL_STAGES, nextAction, CAUTION_PREFIX } from "@/lib/readiness";
import { REVRAG_THEMES, THEMES, type Theme } from "@/lib/feedback";
import { ALERT_SENDER } from "@/lib/alerts";
import { CHARTS } from "@/lib/stores";

// Methodology: how the app decides what it shows. Every number, table and example below is either imported from
// src/lib or computed by calling the same functions the pipeline uses, so the page cannot drift from the code.
// No database access; renders statically.

export const metadata: Metadata = {
  title: "Methodology · Pipeline-in-a-Box",
  description: "How companies are qualified, how confident each number is, how modeled MAU/DAU and the fit score are built, and what the app cannot know.",
};

const BAR = DEFAULT_ICP.mau_bar;
const TOP_N = DEFAULT_ICP.rank_boost_top_n;
/** Fixed reference date for the worked examples: decide() and the model are pure, so examples stay deterministic. */
const REF = new Date(Date.UTC(2026, 5, 15));
const Y = REF.getUTCFullYear();

// ---------------------------------------------------------------- shared styles

const card = "scroll-mt-24 rounded-3xl border border-gray-200/70 bg-white p-6 shadow-sm sm:p-8";
const eyebrow = "text-xs font-semibold uppercase tracking-wider text-[#1f7a4d]";
const h2c = "mt-1 text-xl font-semibold tracking-tight text-gray-900";
const h3c = "scroll-mt-24 mt-8 text-base font-semibold text-gray-900";
const p = "mt-3 text-sm leading-relaxed text-gray-700";
const th = "border-b border-gray-200 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-500";
const td = "border-b border-gray-100 px-3 py-2 align-top text-sm text-gray-700";
const code = (s: string) => <code className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-800">{s}</code>;
const pctTxt = (x: number) => `${Math.round(x * 1000) / 10}%`;

function Section({ id, kicker, title, children }: { id: string; kicker: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={card}>
      <div className={eyebrow}>{kicker}</div>
      <h2 className={h2c}>
        <a href={`#${id}`} className="hover:underline">
          {title}
        </a>
      </h2>
      {children}
    </section>
  );
}

function H3({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3 id={id} className={h3c}>
      <a href={`#${id}`} className="hover:underline">
        {children}
      </a>
    </h3>
  );
}

function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-gray-700">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

function Table({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-4 overflow-x-auto rounded-2xl border border-gray-200/70">
      <table className="w-full border-collapse">
        <thead className="bg-gray-50/80">
          <tr>
            {head.map((h, i) => (
              <th key={i} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={td}>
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

function Callout({ children, tone = "green" }: { children: ReactNode; tone?: "green" | "amber" }) {
  const c = tone === "green" ? "border-green-200 bg-green-50 text-[#14532d]" : "border-amber-200 bg-amber-50 text-amber-900";
  return <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm leading-relaxed ${c}`}>{children}</div>;
}

// ---------------------------------------------------------------- table of contents

const TOC: { id: string; label: string; sub?: { id: string; label: string }[] }[] = [
  { id: "overview", label: "1. Overview", sub: [{ id: "pipeline-steps", label: "The steps" }, { id: "human-in-the-loop", label: "Human in the loop" }] },
  {
    id: "data-sources",
    label: "2. Data sources & verification",
    sub: [
      { id: "grounding", label: "Grounding & citations" },
      { id: "source-types", label: "Source types" },
      { id: "freshness", label: "Freshness" },
    ],
  },
  {
    id: "qualification",
    label: "3. Qualification",
    sub: [
      { id: "verdicts", label: "Verdicts" },
      { id: "evidence-classes", label: "Evidence classes" },
      { id: "verdict-rules", label: "Rule table" },
    ],
  },
  { id: "confidence", label: "4. Confidence", sub: [{ id: "confidence-levels", label: "What the levels mean" }, { id: "corroboration", label: "Corroboration" }] },
  {
    id: "modeled-mau",
    label: "5. Modeled MAU & DAU",
    sub: [
      { id: "modeled-signals", label: "The five signals" },
      { id: "calibration", label: "Calibration" },
      { id: "default-ratios", label: "Default ratios" },
      { id: "modeled-confidence", label: "Model confidence" },
      { id: "modeled-example", label: "Worked example" },
    ],
  },
  { id: "scoring", label: "6. Fit score", sub: [{ id: "score-examples", label: "How points add up" }] },
  {
    id: "research",
    label: "7. Growth, signals, contacts",
    sub: [
      { id: "growth", label: "Growth & CAGR" },
      { id: "signals", label: "Buying signals" },
      { id: "contacts", label: "Contacts" },
      { id: "feedback", label: "Review feedback" },
      { id: "readiness", label: "Readiness & next action" },
    ],
  },
  { id: "limitations", label: "8. Limitations" },
];

function Toc() {
  return (
    <nav aria-label="On this page" className="rounded-3xl border border-gray-200/70 bg-white p-5 text-sm shadow-sm">
      <div className={eyebrow}>On this page</div>
      <ol className="mt-3 space-y-2">
        {TOC.map((t) => (
          <li key={t.id}>
            <a href={`#${t.id}`} className="font-medium text-gray-800 hover:text-[#14532d] hover:underline">
              {t.label}
            </a>
            {t.sub && (
              <ul className="mt-1 space-y-0.5 border-l border-gray-200 pl-3">
                {t.sub.map((s) => (
                  <li key={s.id}>
                    <a href={`#${s.id}`} className="text-xs text-gray-500 hover:text-[#14532d] hover:underline">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// ---------------------------------------------------------------- 1. steps (keyed on STEPS: adding a step without a description fails type-checking)

const STEP_INFO: Record<Step, { title: string; does: ReactNode; source: string }> = {
  apps: {
    title: "Find apps",
    does: (
      <>
        Searches Google Play and the App Store (India) for the company&apos;s app. An app is accepted only if the store developer and the app title both
        match the company, or the title starts with the brand name in the top 3 results. Takes a live snapshot: Play&apos;s precise cumulative install count,
        App Store ratings, the best rank in the India Finance charts ({CHARTS.map((c) => c.label).join("; ")}), and Play review velocity (English reviews per
        day over the last 30 days, from the newest 500).
      </>
    ),
    source: "Google Play and App Store scrapers",
  },
  scale: {
    title: "Find reported scale",
    does: "Asks for publicly reported MAU, DAU, monthly transacting users (MTU), registered users and customers, newest first. If no company-wide MAU or DAU from this year or last year turns up, one targeted follow-up search checks the latest investor presentation, earnings call and annual report. Up to 10 figures per search are kept, each only if its citation checks out.",
    source: "Gemini with Google Search grounding",
  },
  qualify: {
    title: "Qualify",
    does: "Applies the verdict rules (section 3) against the MAU bar. Companies that fail stop here and land on the Rejected list with their reason; pass and needs-review continue.",
    source: "Rules in code (no AI)",
  },
  growth: {
    title: "Growth",
    does: "Yearly user history from cited reports and press, plus install bands read from archived Google Play pages, then a CAGR and a clearly labelled projection.",
    source: "Gemini with Google Search grounding; Wayback Machine",
  },
  news: {
    title: "News & signals",
    does: "Up to 10 news articles from the last 12 months, each tagged with a topic and, where relevant, a buying-signal type (funding, app launch, CX hiring, rating drop and so on).",
    source: "Gemini with Google Search grounding; Gmail Google Alerts (separate inbox import)",
  },
  contacts: {
    title: "Contacts",
    does: "Up to 3 senior decision-makers named with their title in a cited public source, plus people named and quoted in the company's own news articles.",
    source: "Gemini with Google Search grounding; article pages fetched and checked in code",
  },
  feedback: {
    title: "Review feedback",
    does: "Star distribution of the newest Play reviews, and the complaint themes of recent 1–2★ reviews.",
    source: "Google Play reviews; Gemini only labels each review with a theme",
  },
  score: {
    title: "Score",
    does: "A 0–100 fit score with a visible breakdown (section 6).",
    source: "Rules in code (no AI)",
  },
  draft: {
    title: "Draft",
    does: "A first-touch email written only from facts the app already holds with sources, pitching one RevRag use case. Only for companies that pass and have a sourced contact. Never sent.",
    source: "Gemini (no search; facts supplied)",
  },
};

// ---------------------------------------------------------------- 3. qualification

const VERDICT_TEXT: Record<Verdict, string> = {
  pass: "Clears the MAU bar on the evidence available. Moves on to research.",
  needs_review: "Could clear the bar, but the evidence is partial, stale or conflicting. Moves on to research, but a person must confirm scale before outreach.",
  fail_below_bar: "The evidence says the company is under the bar. Stops; listed on Below threshold with the reason.",
  fail_no_data: "Insufficient evidence: no matched store app and no sourced figure. Not a rejection (scale is unknown, not small); filter Companies by Insufficient evidence, and check the Needs verification flag when the modeled MAU reaches the bar.",
};

const CLASS_TEXT: Record<EvidenceClass, string> = {
  reported_activity:
    "The verdict rests on a sourced MAU, DAU or MTU figure (company-wide, or one product's figure used as a lower bound). The strongest class.",
  proxy_lead:
    "No reported activity figure; the pass rests on Google Play installs alone, using an unvalidated 10:1 installs-to-MAU assumption. Not a reported-MAU pass, and it carries a caution until scale is confirmed.",
  needs_review: "The evidence points both ways or is too weak; a person should check it.",
  below_bar: "The evidence (a fresh company-wide MAU, or the install count) is under the bar.",
  no_data: "No usable evidence at all.",
};

const est = (id: number, metric: string, value: number, proxy_type: string, confidence: Confidence, as_of: string | null, method_note?: string): EstimateIn => ({
  id, metric, value_numeric: value, proxy_type, confidence, as_of, method_note: method_note ?? null,
});
const store = (installs: number | null, extra: Partial<StoreIn> = {}): StoreIn => ({
  play_min_installs: installs,
  play_band: installs == null ? null : `${fmt(installs)}+`,
  ios_ratings: null,
  best_rank: null,
  ...extra,
});

type Scenario = { rule: string; situation: string; estimates: EstimateIn[]; store: StoreIn };
const SCENARIOS: Scenario[] = [
  { rule: "1. Fresh reported activity ≥ bar", situation: "Company publishes MAU above the bar, dated this year", estimates: [est(1, "MAU", BAR * 5, "company_reported", "high", `${Y}-03`)], store: store(BAR * 20) },
  { rule: "1. Fresh reported activity ≥ bar", situation: `Press-reported MAU above the bar, and a top-${TOP_N} India Finance chart rank`, estimates: [est(2, "MAU", BAR * 3, "press_reported", "medium", `${Y}-01`)], store: store(BAR * 8, { best_rank: 12 }) },
  { rule: "1. Fresh reported activity ≥ bar", situation: "Only one product's MAU is reported, but it alone is above the bar (a lower bound for the company)", estimates: [est(3, "product_MAU", BAR * 2, "press_reported", "medium", `${Y - 1}-11`, "Covers only: UPI app.")], store: store(null) },
  { rule: "1. Fresh reported activity ≥ bar", situation: "Only DAU is reported, and it is above the bar (MAU is always at least DAU)", estimates: [est(4, "DAU", BAR * 1.5, "press_reported", "medium", `${Y}-02`)], store: store(null) },
  { rule: "2. Fresh company-wide MAU < bar", situation: "Fresh company MAU below the bar, but Play installs are at least the bar", estimates: [est(5, "MAU", BAR * 0.4, "press_reported", "medium", `${Y}-02`)], store: store(BAR * 5) },
  { rule: "2. Fresh company-wide MAU < bar", situation: "Fresh company MAU below the bar, small install base", estimates: [est(6, "MAU", BAR * 0.4, "press_reported", "medium", `${Y}-02`)], store: store(BAR * 0.5) },
  { rule: "3. Only stale reported figures", situation: "MAU above the bar but 3 years old; Play installs today are at least the bar", estimates: [est(7, "MAU", BAR * 4, "company_reported", "low", `${Y - 3}-03`)], store: store(BAR * 5) },
  { rule: "3. Only stale reported figures", situation: "MAU above the bar but 3 years old; no current install base", estimates: [est(8, "MAU", BAR * 4, "company_reported", "low", `${Y - 3}-03`)], store: store(BAR * 0.5) },
  { rule: "3. Only stale reported figures", situation: "MAU below the bar and 3 years old", estimates: [est(9, "MAU", BAR * 0.5, "press_reported", "low", `${Y - 3}`)], store: store(BAR * 0.5) },
  { rule: "4. Store proxies only", situation: "No reported MAU/DAU/MTU; Play installs at least 10× the bar", estimates: [], store: store(BAR * 50) },
  { rule: "4. Store proxies only", situation: `Same, plus a top-${TOP_N} chart rank (or 50K+ iOS ratings, or users 5×+ the bar)`, estimates: [], store: store(BAR * 50, { best_rank: 30 }) },
  { rule: "4. Store proxies only", situation: "Play installs between 1× and 10× the bar, plus registered users 5×+ the bar", estimates: [est(10, "users", BAR * 8, "company_reported", "high", `${Y}`)], store: store(BAR * 5) },
  { rule: "4. Store proxies only", situation: "Play installs between 1× and 10× the bar", estimates: [], store: store(BAR * 5) },
  { rule: "4. Store proxies only", situation: "Play installs below the bar", estimates: [], store: store(BAR * 0.5) },
  { rule: "5. Weak or no evidence", situation: "Only an App Store app (Apple publishes no install counts)", estimates: [], store: store(null, { ios_ratings: 40_000 }) },
  { rule: "5. Weak or no evidence", situation: "No store app, but registered users 5×+ the bar", estimates: [est(11, "customers", BAR * 10, "company_reported", "high", `${Y}`)], store: store(null) },
  { rule: "5. Weak or no evidence", situation: "Nothing found", estimates: [], store: store(null) },
];

// ---------------------------------------------------------------- 5. modeled example

const EXAMPLE_ROW: ProxyInput = {
  company_id: -1,
  segment: "payments",
  reported_mau: null,
  reported_mau_conf: null,
  reported_mau_year: 0,
  reported_dau: null,
  reported_dau_conf: null,
  reported_dau_year: 0,
  registered_users: null,
  play_installs: 50_000_000,
  downloads_per_month: 600_000,
  review_per_day: 150,
  ios_ratings: 200_000,
  best_rank: null,
};

// ---------------------------------------------------------------- 6. scoring

const WEIGHT_TEXT: Record<keyof typeof WEIGHTS, { name: string; measures: ReactNode }> = {
  scale: {
    name: "Scale",
    measures:
      "How far above the bar the deciding figure is, on a log scale (1× bar = 40% of the points, 10× = 80%, 100× = all). A proxy lead uses installs ÷ 10. Multiplied by verdict confidence: high ×1, medium ×0.85, low ×0.7.",
  },
  why_now: {
    name: "Why now",
    measures:
      "Buying signals relevant to RevRag's use cases, weighted by relevance (high 1, medium 0.4, low 0.15) and recency (≤3 months 1, ≤6 months 0.7, ≤12 months 0.4, older 0.1). The strongest event counts fully, the 2nd and 3rd add 30% and 15% of their value; the same event reported by several outlets counts once.",
  },
  growth: { name: "Growth", measures: "CAGR from sourced points: 0% earns nothing, 50%+ a year earns all the points, linear in between." },
  digital_intent: {
    name: "Digital intent",
    measures: "Digital or product news articles from the last 12 months: 5 or more earn all the points, so news volume alone can't dominate.",
  },
  engagement: {
    name: "Engagement",
    measures: "Google Play reviews per day (a daily-use proxy) on a log scale: about 1/day ≈ 13%, 20/day ≈ 57%, 200+/day = all the points.",
  },
};

const scoreParts = (over: Partial<Parameters<typeof computeScore>[0]>) =>
  computeScore({ bar: BAR, mau: null, play_min_installs: null, verdict_confidence: null, cagr: null, articles: [], signals: [], review_per_day: null, ...over }).parts;

// ---------------------------------------------------------------- 7. readiness scenarios

const SENDER = { sender_name: "A. Seller", sender_title: "", sender_company: "RevRag", sender_email: "" };
const READY_CASES: { label: string; s: Parameters<typeof deriveReadiness>[0]; sender?: typeof SENDER }[] = [
  { label: "Not qualified yet", s: { verdict: null, evidence_class: null, contact_name: null, draft_status: null, current_stage: null } },
  { label: "Below the bar", s: { verdict: "fail_below_bar", evidence_class: "below_bar", contact_name: null, draft_status: null, current_stage: null } },
  { label: "Needs review, contact found", s: { verdict: "needs_review", evidence_class: "needs_review", contact_name: "X", draft_status: null, current_stage: null } },
  { label: "Pass, no sourced contact", s: { verdict: "pass", evidence_class: "reported_activity", contact_name: null, draft_status: null, current_stage: null } },
  { label: "Pass, contact, draft awaiting review", s: { verdict: "pass", evidence_class: "reported_activity", contact_name: "X", draft_status: "draft", current_stage: null } },
  { label: "Proxy-lead pass, contact, draft approved", s: { verdict: "pass", evidence_class: "proxy_lead", contact_name: "X", draft_status: "approved", current_stage: null } },
  { label: "Pass, contact, draft approved, no sender name set", s: { verdict: "pass", evidence_class: "reported_activity", contact_name: "X", draft_status: "approved", current_stage: null }, sender: { ...SENDER, sender_name: "" } },
  { label: "Pass, contact, draft approved", s: { verdict: "pass", evidence_class: "reported_activity", contact_name: "X", draft_status: "approved", current_stage: null } },
];
const stageLabel = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

// ---------------------------------------------------------------- page

export default function MethodologyPage() {
  const totalWeight = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const decided = SCENARIOS.map((s) => ({ s, d: decide(BAR, s.estimates, s.store, TOP_N, REF) }));
  const model = modelScale(EXAMPLE_ROW, buildCalibration([], { year: Y }), BAR);
  const reportedTypes = ["company_reported", "press_reported", "analytics_estimate"] as const;
  const otherSeg = "__other__";

  return (
    <div className="mx-auto max-w-6xl px-1 py-2">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#14532d] via-[#166534] to-[#1f7a4d] p-8 text-white shadow-lg sm:p-10">
        <div className="pointer-events-none absolute -bottom-24 -right-16 h-72 w-72 rounded-full bg-white/10 blur-2xl" />
        <div className="relative">
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-medium">Methodology</span>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight sm:text-4xl">How the numbers are made</h1>
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-green-50">
            What the app looks at, where every number comes from, how sure it is, and what it cannot know. The tables and examples on this page are produced
            by the same code the pipeline runs, so they change when the rules change. For the sales story, see the{" "}
            <Link href="/pitch" className="font-semibold underline">
              pitch kit
            </Link>
            ; for who this is for, see the{" "}
            <Link href="/jtbd" className="font-semibold underline">
              job to be done
            </Link>
            .
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-white/15 px-3 py-1">MAU bar (default): {fmt(BAR)}</span>
            <span className="rounded-full bg-white/15 px-3 py-1">Chart-rank boost: top {TOP_N}</span>
            <span className="rounded-full bg-white/15 px-3 py-1">{SEGMENTS.length} BFSI segments, {DEFAULT_ICP.geography}</span>
            <span className="rounded-full bg-white/15 px-3 py-1">Nothing is sent automatically</span>
          </div>
        </div>
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start lg:overflow-y-auto">
          <Toc />
        </aside>

        <div className="min-w-0 space-y-8">
          {/* 1 ------------------------------------------------------------ */}
          <Section id="overview" kicker="1 · Overview" title="The pipeline at a glance">
            <p className={p}>
              Each company goes through {STEPS.length} steps. The first three decide whether a company is big enough to pursue; the rest research the
              companies that are. After {code("qualify")}, the steps {code("growth")}, {code("news")}, {code("contacts")} and {code("feedback")} run in
              parallel; {code("score")} waits for all of them, then {code("draft")} runs. A failed step is retried once; if it still fails, later steps carry
              on with what they have rather than inventing data.
            </p>
            <H3 id="pipeline-steps">The steps</H3>
            <Table
              head={["#", "Step", "What it does", "External source"]}
              rows={STEPS.map((s, i) => [
                <span key="n" className="tabular-nums text-gray-500">{i + 1}</span>,
                <span key="t" className="whitespace-nowrap font-medium text-gray-900">
                  {STEP_INFO[s].title} <span className="font-normal text-gray-400">({s})</span>
                </span>,
                STEP_INFO[s].does,
                <span key="src" className="text-gray-600">{STEP_INFO[s].source}</span>,
              ])}
            />
            <p className={p}>
              Two inputs sit outside the per-company steps. <strong>Google Alerts</strong>: the app reads alert emails from {code(ALERT_SENDER)} in a
              connected Gmail inbox, strictly read-only (it never marks, moves or deletes mail). Each item is matched to a tracked company by whole-word name
              or alias, and becomes an article and a buying signal. <strong>Discover from charts</strong>: BFSI developers on the India Finance charts that
              aren&apos;t tracked yet can be added as new companies.
            </p>
            <H3 id="human-in-the-loop">Human in the loop</H3>
            <Bullets
              items={[
                "The app never sends an email or message. Drafts wait for a person to edit and approve them, and are marked “sent manually” only when someone says so.",
                "The CRM export contains approved outreach only; the research export contains every account with its evidence.",
                "Needs-review verdicts and proxy leads are flagged so a person confirms scale before outreach (see readiness below).",
                <>Cards a person has moved to {MANUAL_STAGES.map((s) => <span key={s}>{code(s)}</span>).reduce<ReactNode[]>((a, c, i) => (i ? [...a, ", ", c] : [c]), [])} are never moved back by the app.</>,
              ]}
            />
          </Section>

          {/* 2 ------------------------------------------------------------ */}
          <Section id="data-sources" kicker="2 · Data sources & verification" title="Where the numbers come from">
            <p className={p}>
              There are two kinds of evidence. <strong>Measured</strong> data is read directly from the app stores: Play install counts, App Store ratings,
              chart ranks, review rates. <strong>Reported</strong> data is what a company or the press has published (MAU, DAU, users, customers), found by
              AI search and kept only with a checked citation.
            </p>
            <H3 id="grounding">Grounding & citations</H3>
            <Bullets
              items={[
                "Reported figures are found with Gemini using Google Search grounding: the model answers from live search results, and the API returns the list of pages it actually used.",
                "Every figure, article and contact must cite a URL. The citation is kept only if it matches a page Google actually returned (same page, or the same website). A citation that doesn't match is discarded, along with the figure.",
                "Links that return “not found” (404/410) are dropped. LinkedIn links are kept only if they are on linkedin.com and appeared in the search results; the app never scrapes LinkedIn or guesses emails.",
                "The model is told to report only numbers stated explicitly in a source, never to estimate, compute or round, and to include a short exact quote. The quote is stored with the figure.",
                <>Indian units are converted exactly: 1 lakh = {(100_000).toLocaleString("en-IN")}; 1 crore = {(10_000_000).toLocaleString("en-IN")}.</>,
                "Monthly actives, daily actives, monthly transacting users, registered users and customers are kept as separate metrics. Registered users and customers are never treated as MAU.",
                <>
                  A figure that covers only one product or channel (a wallet, a WhatsApp bot, a sub-brand) is stored separately as a product figure ({code("product_MAU")}{" "}
                  etc.) with the product name. It can prove a company is at least that big, but it can never fail a company, and it is never mixed into the
                  company-wide growth series.
                </>,
                "Store data and reported figures are replaced on each run, not accumulated, so a company's page reflects the latest run.",
              ]}
            />
            <H3 id="source-types">Source types</H3>
            <Table
              head={["Source type", "Starts at", "Why"]}
              rows={reportedTypes.map((t) => [
                <span key="l" className="font-medium text-gray-900">{SOURCE_LABEL[t]}</span>,
                <ConfBadge key="c" confidence={baseConfidence(t)} />,
                sourceStartWhy(t),
              ])}
            />
            <p className={p}>
              If the model doesn&apos;t give a recognised source type, the figure is treated as press-reported. Measured store data (
              {["install_band", "ratings_volume", "chart_rank", "review_velocity"].map((t) => SOURCE_LABEL[t]).join(", ")}) is recorded as high
              confidence because the store itself shows it; what it says about monthly users is a separate question, handled by the verdict rules.
            </p>
            <H3 id="freshness">Freshness</H3>
            <Bullets
              items={[
                "A figure is fresh when its date falls in this calendar year or last year (roughly the last 18 months). Undated figures are never fresh.",
                "Reported figures dated 2 or more years before the current year are marked low when they are stored, whatever their source.",
                "Only fresh figures can pass a company with normal confidence or fail it. An old figure above the bar passes only at low confidence and only with a large current install base; an old figure below the bar sends the company to review rather than failing it.",
                "Dates are read from labels such as “2025-09”, “Q1 FY26”, “FY 2025-26” (counted as 2026) or “Dec'23”.",
              ]}
            />
          </Section>

          {/* 3 ------------------------------------------------------------ */}
          <Section id="qualification" kicker="3 · Qualification" title="Is the company big enough?">
            <p className={p}>
              The bar is monthly active users. The default is <strong>{fmt(BAR)} MAU</strong>, set on the{" "}
              <Link href="/icp" className="text-[#1f7a4d] underline">
                ICP page
              </Link>
              ; each run stores the bar it used. Chart rank never qualifies a company on its own: a top-{TOP_N} rank only raises confidence.
            </p>
            <H3 id="verdicts">Verdicts</H3>
            <Table
              head={["Verdict", "Meaning"]}
              rows={(Object.keys(VERDICT_TEXT) as Verdict[]).map((v) => [<VerdictBadge key="v" verdict={v} />, VERDICT_TEXT[v]])}
            />
            <H3 id="evidence-classes">Evidence classes</H3>
            <p className={p}>Each verdict also records what kind of evidence it rests on. Lists sort by evidence class first, then by size, so like is compared with like.</p>
            <Table
              head={["Evidence class", "Meaning"]}
              rows={(Object.keys(CLASS_TEXT) as EvidenceClass[]).map((c) => [code(c), CLASS_TEXT[c]])}
            />
            <H3 id="verdict-rules">Rule table</H3>
            <p className={p}>
              Rules are checked in order and the first one that applies decides. Notes that apply throughout: a DAU or MTU above the bar implies MAU above
              the bar; a company-wide figure is preferred over a product figure; product figures and below-bar DAU/MTU figures never fail a company;
              registered users or customers never qualify a company on their own; installs are cumulative downloads, so a proxy pass needs 10× the bar.
            </p>
            <p className={p}>
              The three right-hand columns are not typed by hand: each row is an example run through the live rule ({code("decide()")}) with a {fmt(BAR)} bar,
              and shows exactly what the app would record.
            </p>
            <Table
              head={["Rule", "Situation (example)", "Verdict", "Evidence", "Confidence", "What the app says"]}
              rows={decided.map(({ s, d }) => [
                <span key="r" className="whitespace-nowrap text-xs font-medium text-gray-500">{s.rule}</span>,
                s.situation,
                <VerdictBadge key="v" verdict={d.verdict} />,
                code(d.evidence_class),
                d.confidence ? <ConfBadge key="c" confidence={d.confidence} /> : <span key="c" className="text-xs text-gray-400">none</span>,
                <span key="why" className="text-xs text-gray-600">{d.reason}</span>,
              ])}
            />
          </Section>

          {/* 4 ------------------------------------------------------------ */}
          <Section id="confidence" kicker="4 · Confidence" title="How sure is each number?">
            <p className={p}>
              Every figure, verdict, growth point and contact carries a high, medium or low label, and the company page lists the reasons behind it. The
              labels mean the same thing everywhere:
            </p>
            <H3 id="confidence-levels">What the levels mean</H3>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {(Object.keys(CONFIDENCE_LEGEND) as Confidence[]).map((c) => (
                <div key={c} className="rounded-3xl border border-gray-200/70 bg-gray-50/60 p-5">
                  <ConfBadge confidence={c} />
                  <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-gray-700">
                    {CONFIDENCE_LEGEND[c].map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <H3 id="confidence-moves">What moves confidence</H3>
            <Table
              head={["Factor", "Effect"]}
              rows={[
                ["Source type", <>Company-reported starts {baseConfidence("company_reported")}, press-reported {baseConfidence("press_reported")}, analytics estimate {baseConfidence("analytics_estimate")}.</>],
                ["Age", "2+ years old: low when stored. A verdict resting on a stale figure is always low."],
                ["Chart rank", `A top-${TOP_N} India Finance rank raises a fresh pass one level (low → medium, medium → high), and lifts a proxy lead from low to medium. It never lifts a stale or below-bar figure, never qualifies on its own, and never raises a modeled MAU or DAU (section 5).`],
                ["Proxy leads", "Start low; reach medium only with a top chart rank, 50K+ App Store ratings or registered users 5×+ the bar. Never high."],
                ["Conflict", "A fresh MAU below the bar while Play installs are at least the bar: needs review, low."],
                ["Install count below the bar", "Fail at medium, not high: users on the web or other apps are not counted."],
                ["Contacts", "Never above medium: titles change."],
              ]}
            />
            <H3 id="corroboration">Corroboration</H3>
            <p className={p}>
              A press-reported MAU or DAU is upgraded from medium to <strong>high</strong> during qualification when all of these hold: it is dated this year
              or last year; the company&apos;s live Play install count is at least the figure; and the app ranks in the top 50 of an India Finance chart or
              gets 20+ Play reviews a day. The reason is appended to the figure&apos;s note, and the company page says:
            </p>
            <Callout>“{CORROBORATED_WHY}”</Callout>
          </Section>

          {/* 5 ------------------------------------------------------------ */}
          <Section id="modeled-mau" kicker="5 · Modeled MAU & DAU" title="Estimates for companies that don't publish them">
            <Callout tone="amber">
              <strong>A modeled figure never changes a verdict.</strong> It is calculated when a company page is viewed, is not stored, is not used by the
              qualification rules or the score, and is always labelled “modeled” next to a range. Reported figures are always shown as reported.
            </Callout>
            <p className={p}>When it is used:</p>
            <Bullets
              items={[
                "MAU and DAU each get their own confidence label. A reported figure keeps its source's confidence; a figure derived through stickiness is at most medium, and low when stickiness is an uncalibrated segment default.",
                "Both MAU and DAU reported: both are shown as-is; the model is only a cross-check.",
                "Only MAU reported: DAU = MAU × stickiness (DAU/MAU). The MAU keeps its source's confidence; the DAU follows the stickiness rule above.",
                "Only DAU reported: MAU = DAU ÷ stickiness, never below DAU. The DAU keeps its source's confidence; the MAU follows the stickiness rule.",
                "Nothing reported: MAU is modeled from the store and user signals below, then DAU = MAU × stickiness. MAU is capped at reported registered users or customers.",
                "A reported MAU or DAU that is 3+ years old doesn't drive the model when anything current exists; it is mentioned as context and the estimate is built from current signals. If nothing current exists, the old figure is shown at low confidence.",
                "A recent product-only MAU (one app or channel) is a lower bound: from a medium- or high-confidence source, it raises a modeled company MAU to at least that value. It never replaces a reported company figure.",
              ]}
            />
            <H3 id="modeled-signals">The five signals</H3>
            <p className={p}>
              Each signal is turned into MAU with a ratio (MAU per unit of signal). Chart rank is not one of them: it is mentioned as context only and
              never changes a modeled figure&apos;s size or confidence.
            </p>
            <Table head={["Signal", "How it becomes MAU"]} rows={METHODS.map((m) => [<span key="m" className="font-medium text-gray-900">{methodLabel(m)}</span>, describeMethod(m)])} />
            <H3 id="calibration">Calibration</H3>
            <Bullets
              items={[
                "Ratios are learned from “anchor” companies that do report a company-wide MAU at medium or high confidence, dated within the last 3 years.",
                "For each signal, the ratio is the median of anchors in the same segment if there are at least 3; otherwise the median across all segments if there are at least 3; otherwise a documented conservative default (table below).",
                "Leave-one-out: a company never calibrates its own estimate, so comparing a model against a reported figure is an honest check.",
                "Range: the interquartile range (middle half) of the anchor ratios, never narrower than ±25%. With a default ratio, the range is 0.6× to 1.6× the point.",
                "Outlier filter: an anchor is skipped for installs if its MAU is under 0.5% or over 2× its Play installs, and for registered users if under 0.5% or over 1.5× its users; such pairs almost surely describe different things.",
                "Several signals are combined on a log scale: the point is the median of the signal points (the geometric mean for two), and the range is the median of their lows and highs.",
                `Default ratios for Android-only signals (installs, downloads, reviews) get a ×${IOS_UPLIFT} iOS uplift, since iPhones are a small share of Indian finance users. Calibrated ratios already include iOS users, so they get none.`,
              ]}
            />
            <H3 id="default-ratios">Default ratios</H3>
            <p className={p}>
              Used only while fewer than 3 anchor companies exist. Read “Play installs 30%” as “30% of cumulative installs are active in a month”; “downloads
              ×12” as “MAU is 12× monthly new downloads”. Before any iOS uplift.
            </p>
            <Table
              head={["Segment", methodLabel("installs"), methodLabel("downloads"), methodLabel("registered_users"), "Stickiness (DAU/MAU)"]}
              rows={[...SEGMENTS.map((s) => ({ key: s.key as string, label: s.label as string })), { key: otherSeg, label: "Any other segment" }].map((s) => [
                <span key="s" className="font-medium text-gray-900">{s.label}</span>,
                pctTxt(defaultRatio("installs", s.key)),
                `×${Math.round(defaultRatio("downloads", s.key) * 10) / 10}`,
                pctTxt(defaultRatio("registered_users", s.key)),
                pctTxt(defaultStickiness(s.key)),
              ])}
            />
            <p className={p}>
              Two defaults are the same for every segment: {methodLabel("reviews").toLowerCase()} ≈ {fmt(defaultRatio("reviews", otherSeg))} MAU per English
              Play review a day, and {methodLabel("ios_ratings")} ≈ {fmt(defaultRatio("ios_ratings", otherSeg))} MAU per rating (the weakest default).
            </p>
            <H3 id="modeled-confidence">Model confidence</H3>
            <Bullets
              items={[
                <><strong>High</strong>: 3 or more signals, every ratio calibrated on at least 3 anchors, and all within 2× of each other.</>,
                <><strong>Medium</strong>: 2 or more signals within 3× of each other, or a single signal calibrated on 5+ anchors.</>,
                <><strong>Low</strong>: anything else, such as one signal on a default ratio. Signals more than 3× apart are always low: the methods disagree, and nothing else can lift it.</>,
                "These levels are for the modeled MAU. The modeled DAU (MAU × stickiness) is at most medium and never above the MAU's level; it is low whenever stickiness is an uncalibrated segment default.",
                "Chart rank never raises a modeled confidence; a top-100 rank is listed only as context. The company page also says when the range straddles the bar.",
              ]}
            />
            <H3 id="modeled-example">Worked example</H3>
            <p className={p}>
              Illustrative inputs, not a real company: a payments app with {fmt(EXAMPLE_ROW.play_installs)} Play installs, {fmt(EXAMPLE_ROW.downloads_per_month)}{" "}
              downloads a month, {EXAMPLE_ROW.review_per_day} reviews a day and {fmt(EXAMPLE_ROW.ios_ratings)} App Store ratings, with no anchors yet. This is
              the model&apos;s actual output:
            </p>
            <div className="mt-4 rounded-2xl border border-gray-200/70 bg-gray-50/60 p-5">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="amber">modeled</Badge>
                <span className="font-semibold text-gray-900">MAU ≈ {fmt(model.mau?.value)}</span>
                <span className="text-gray-500">
                  (range {fmt(model.mau?.low)}–{fmt(model.mau?.high)})
                </span>
                <span className="text-xs text-gray-500">MAU</span>
                <ConfBadge confidence={model.mau_confidence} />
                <span className="font-semibold text-gray-900">· DAU ≈ {fmt(model.dau?.value)}</span>
                <span className="text-xs text-gray-500">DAU</span>
                <ConfBadge confidence={model.dau_confidence} />
              </div>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-gray-600">
                {model.methods.map((m) => (
                  <li key={m.method}>
                    <span className="font-medium text-gray-800">{m.label}:</span> {m.note}
                  </li>
                ))}
              </ul>
              <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-gray-600">
                {model.why.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          </Section>

          {/* 6 ------------------------------------------------------------ */}
          <Section id="scoring" kicker="6 · Fit score" title="The 0–100 score">
            <p className={p}>
              Scale is the entry gate (the verdict); the score ranks qualified companies by how good a fit they are right now. Only companies that pass or
              need review are scored. Chart rank and contacts earn no points: rank only affects verdict confidence, and contacts are about readiness.
            </p>
            <Table
              head={["Component", "Max points", "What it measures"]}
              rows={[
                ...(Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).map((k) => [
                  <span key="n" className="font-medium text-gray-900">{WEIGHT_TEXT[k].name}</span>,
                  <span key="w" className="tabular-nums font-semibold">{WEIGHTS[k]}</span>,
                  WEIGHT_TEXT[k].measures,
                ]),
                [<span key="t" className="font-semibold text-gray-900">Total</span>, <span key="tw" className="tabular-nums font-semibold">{totalWeight}</span>, ""],
              ]}
            />
            <H3 id="score-examples">How points add up</H3>
            <p className={p}>Computed with the live scoring function, one component at a time (points out of the maximum):</p>
            <div className="grid gap-4 lg:grid-cols-2">
              <Table
                head={["Scale figure", "High", "Medium", "Low"]}
                rows={[1, 3, 10, 100].map((k) => [
                  `${k}× bar (${fmt(BAR * k)})`,
                  ...(["high", "medium", "low"] as const).map((c) => <span key={c} className="tabular-nums">{scoreParts({ mau: BAR * k, verdict_confidence: c }).scale}</span>),
                ])}
              />
              <Table
                head={["Growth (CAGR)", "Points"]}
                rows={[0, 0.1, 0.25, 0.5, 0.8].map((g) => [`${Math.round(g * 100)}% a year`, <span key="g" className="tabular-nums">{scoreParts({ cagr: g }).growth}</span>])}
              />
              <Table
                head={["Play reviews per day", "Engagement points"]}
                rows={[0, 1, 20, 200].map((v) => [String(v), <span key="e" className="tabular-nums">{scoreParts({ review_per_day: v }).engagement}</span>])}
              />
              <Table
                head={["Digital/product articles (12 months)", "Points"]}
                rows={[0, 1, 3, 5, 8].map((n) => [
                  String(n),
                  <span key="d" className="tabular-nums">
                    {scoreParts({ articles: Array.from({ length: n }, () => ({ topic: "digital", published_at: null })) }).digital_intent}
                  </span>,
                ])}
              />
            </div>
          </Section>

          {/* 7 ------------------------------------------------------------ */}
          <Section id="research" kicker="7 · Research" title="Growth, signals, contacts, feedback and readiness">
            <H3 id="growth">Growth & CAGR</H3>
            <Bullets
              items={[
                "Yearly history comes from cited reports and press (marked medium), install bands on archived Google Play pages from the Wayback Machine (low: bands are coarse steps), and today's live install band (medium).",
                "Reported figures on the Overview (e.g. this year's press MAU) are points of the same series, with their date and source, so the Overview and the Growth tab agree.",
                "A series is one metric and one scope: company-wide MAU, MTU (a figure the source calls monthly transacting users, even if labelled MAU), registered users, customers, one product's figures, or the Play install band. Each is shown separately and never combined.",
                "The growth rate uses the earliest and latest sourced points of a series, at least a year apart, and is labelled with the real span: “1-yr growth 2025→2026” for one year, “2-yr CAGR 2024→2026” for two. The score uses the first series that has a rate, in order: MAU, MTU, registered users, customers, install band (company-wide first). Projections are never inputs.",
                `Example: ${fmt(10_000_000)} → ${fmt(20_000_000)} over 2 years is ${pctTxt(cagr(10_000_000, 20_000_000, 2) ?? 0)} a year.`,
                "Projections for the next two years apply that rate to the latest sourced point of that same series, only for a company-wide series. They are always low and labelled “projection, not a sourced figure”.",
              ]}
            />
            <H3 id="signals">Buying signals</H3>
            <p className={p}>
              Signals come from grounded news search, Google Alerts and Play reviews. Each is classified by keyword rules (not AI) for relevance to RevRag&apos;s
              workflows: onboarding/KYC, collections, claims, support and sales conversion. The same event reported by several outlets (same kind of event,
              within 21 days, sharing most key words) is grouped and counts once. Live classification of example signals:
            </p>
            <Table
              head={["Signal type", "Summary", "Relevance", "Workflow"]}
              rows={(
                [
                  ["cx_pain", "35% of recent 1–2★ Play reviews mention KYC/onboarding problems"],
                  ["cx_hiring", "Hiring 200 customer service executives for its contact centre"],
                  ["app_launch", "Launches video KYC for instant account opening"],
                  ["partnership", "Ties up with a fintech to launch a co-branded card"],
                  ["funding", "Raises Series D funding"],
                  ["expansion", "Opens 50 new branches in Tier 2 cities"],
                ] as const
              ).map(([type, summary]) => {
                const c = classifySignal(type, summary);
                return [
                  code(type),
                  summary,
                  <Badge key="r" tone={c.relevance === "high" ? "green" : c.relevance === "medium" ? "amber" : "gray"}>{c.relevance}</Badge>,
                  c.workflow ? code(c.workflow) : <span key="w" className="text-xs text-gray-400">none</span>,
                ];
              })}
            />
            <H3 id="contacts">Contacts</H3>
            <Bullets
              items={[
                "Search: up to 3 senior people (digital, CX, collections, marketing, product, CXO) whose full name and current title appear in a cited public source from the last 24 months. Medium if the source is dated this year or last year, otherwise low.",
                "Articles: the app fetches the company's own news articles and keeps a person only if both the full name and the title literally appear in the article text, and the text says they hold that role at this company now. Medium if the article is at most 24 months old, otherwise low.",
                "Contacts are never above medium (titles change), names are never guessed or completed, and no emails are generated. Confirm before outreach.",
              ]}
            />
            <H3 id="feedback">Review feedback</H3>
            <p className={p}>
              The app pulls the newest 500 Google Play reviews (India, English) and computes the star distribution in code. Up to 150 recent 1–2★ reviews are
              each labelled with one complaint theme by Gemini; counts, shares and quoted examples come from the reviews themselves, never from the model.
              If a RevRag-relevant theme (marked below) carries 25%+ of at least 10 classified complaints, it becomes a high-relevance “CX pain” buying
              signal, and drafts may cite it.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(Object.keys(THEMES) as Theme[]).map((t) => (
                <Badge key={t} tone={REVRAG_THEMES.includes(t) ? "green" : "gray"}>
                  {THEMES[t]}
                  {REVRAG_THEMES.includes(t) ? " · RevRag" : ""}
                </Badge>
              ))}
            </div>
            <H3 id="readiness">Readiness & next action</H3>
            <p className={p}>
              Each company&apos;s board stage and blockers are derived from its verdict, contacts, draft and the sender identity. Items starting with “
              {CAUTION_PREFIX}” are warnings and don&apos;t block. Board stages: {PIPELINE_STAGES.map(stageLabel).join(" → ")}. Computed with the live rule:
            </p>
            <Table
              head={["Situation", "Stage", "Blockers", "Next action"]}
              rows={READY_CASES.map((c) => {
                const r = deriveReadiness(c.s, c.sender ?? SENDER);
                return [
                  c.label,
                  <span key="s" className="whitespace-nowrap font-medium text-gray-900">{stageLabel(r.stage)}</span>,
                  r.blockers.length ? <span key="b" className="text-xs">{r.blockers.join(" · ")}</span> : <span key="b" className="text-xs text-gray-400">none</span>,
                  nextAction(r, c.s.contact_name ? "<name>" : null),
                ];
              })}
            />
          </Section>

          {/* 8 ------------------------------------------------------------ */}
          <Section id="limitations" kicker="8 · Limitations" title="What the app can't know">
            <Callout tone="amber">
              Every number here is a public proxy to decide where to spend sales time, not an audited figure. Treat it as a starting point for a conversation,
              not a fact to quote back to the customer without checking.
            </Callout>
            <Bullets
              items={[
                "Most companies don't publish MAU. Where they do, definitions differ (app vs. web, monthly vs. quarterly average, transacting vs. active), and the app can't see behind the press release.",
                "Play installs are cumulative downloads, including re-installs, device changes and people who left. Apple publishes no install counts at all, and iPhone users are a small share in India.",
                "Review counts and ratings are English-only, sampled, and shaped by in-app review prompts as much as by usage.",
                "AI search can miss a figure that exists, or find one only in a source it can't cite. A missing figure means “not found publicly”, not “doesn't exist”.",
                "Citations are checked against the pages search returned, by page or by website; the app does not re-read every page to confirm the exact number.",
                "Freshness is judged by the year in the figure's label; a figure with no date counts as stale.",
                "Modeled MAU/DAU depend on how many comparable companies report figures; with few anchors they fall back to judgement-based defaults and say so.",
                "The fit score's weights are a product decision, not a statistical fit to past deals.",
                "Titles change and people move; contacts are as of their source date.",
                "Store matching is automatic. A brand app published under a different legal entity is accepted on title alone and flagged to check the entity.",
              ]}
            />
          </Section>
        </div>
      </div>
    </div>
  );
}
