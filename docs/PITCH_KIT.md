# Pitch kit

## One-line pitch

Pipeline-in-a-Box turns a list of Indian BFSI companies into a sourced shortlist of accounts with 1M+ real users, the people to talk to, and a reviewed first email, in minutes instead of days.

## The problem in two sentences

RevRag's AI agents create the most value at companies with millions of active users, but finding which BFSI companies really have that scale means hours of manual research per account, and the numbers that come back are often unsourced or stale. Sales time ends up spent on accounts that were never big enough, while the right accounts wait.

## 3-minute demo script

Before the demo: make sure the run below has finished, and keep one browser tab open on the dashboard. Pick the company names you will click from **your own test run** (see the table at the end). Do not name a result you have not seen in the app.

| Time | Page | Click / say |
|---|---|---|
| 0:00 | **Dashboard** (`/`) | "This is the ICP: Indian BFSI, all ten segments, scale bar 1M monthly active users." Point at the KPI row: candidates, passed, rejected, no data, drafts awaiting review. |
| 0:15 | Dashboard | Click **Run pipeline** (or show the finished run). "Every company goes through eight steps: find its apps, estimate scale, qualify, then growth, news, contacts, score, draft. Each step is one small job, so it runs inside serverless time limits." Point at the live progress list. |
| 0:40 | **Shortlist** (`/shortlist`) | "These cleared the bar." Point at one row: MAU estimate, proxy type, confidence badge, source link, precise Play installs and reviews/day (engagement). Hover the score to show the breakdown. Toggle **rank by scale** and back. |
| 1:00 | **Company detail** (`/company/[id]`) — pick a pass with a contact | Scroll through: **estimates** with sources ("click any number, it opens the page it came from"); **growth chart** ("solid line is sourced, dashed is a projection, formula shown"); **articles** and **signals**; **contacts** with source and title; **score breakdown**. |
| 1:40 | Company detail, draft editor | "The email uses only facts we hold, and lists every insight with its source underneath." Edit one word, click **Approve**. "Nothing is ever sent by the app. You copy it or open it in Gmail yourself." |
| 2:00 | **Rejected** (`/rejected`) | "Just as important: what we dropped and why." Show one `below bar` and one `no public data found`. "No invented numbers. If we can't find it, we say so." |
| 2:15 | **Pipeline** (`/pipeline`) | Move the company you approved from **qualified** to **ready to contact**; add an owner. |
| 2:25 | Shortlist or Dashboard | Click **Download CSV (HubSpot-ready)**. "Company, scale, source, contact, score, draft: straight into the CRM." |
| 2:35 | **Dashboard → Add a company** | Type a company that is **not** in the seed list (pick one live, ideally from **Discover from charts**), click **Add and run**, watch its steps complete. "New input, same rules." Open its detail page when done, or show the steps running if time is short. |
| 3:00 | — | Close: "A sourced shortlist, the people, and a first email: minutes, not days. Every claim links to its source." |

Backup if the network or Gemini quota fails live: use the run already in the database and say so plainly.

## 6-slide outline

1. **Problem.** RevRag's value scales with users. Finding BFSI accounts with real scale is slow, manual and unsourced.
2. **Who it's for / JTBD.** RevRag SDRs and GTM lead. "Show me only accounts with 1M+ real users, why, who to talk to and what to say."
3. **How it works.** ICP → candidates (seed + live India Finance charts) → scale from public proxies (reported MAU/DAU first, then Google Play's precise install count; customer counts never qualify on their own; chart rank only as support) → engagement from Play reviews per day → pass / needs review / reject with reason → growth, news, signals, contacts → fit score → draft → board and CSV.
4. **Live demo.** The 3-minute script above.
5. **Trust.** No invented data: every number and person links to a source, Gemini claims without a grounding citation are dropped, projections are labelled, rejected list shows reasons, `npm run verify` checks it, and no email is ever sent automatically.
6. **Roadmap.** Daily snapshots of Play's precise install count already measure Android downloads per month and build real growth curves over time; Tracxn funding data for signals and discovery (needs an API token); alert-driven re-scoring when a new signal lands; CRM sync (HubSpot API instead of CSV); reply-rate feedback into the score weights.

## Before and after (estimate)

These are estimates, not measurements.

| | Manual research | Pipeline-in-a-Box |
|---|---|---|
| Sourced scale check per account | ~15–30 min | Seconds of machine time; ~1–2 min of human review |
| Contacts + first email per account | ~15–30 min | Generated with sources; ~2–3 min to review and approve |
| 30-account list, end to end | ~15–30 hours | Pipeline run of roughly 20–40 min (depends on Gemini quota and network) plus ~1–2 hours of review |
| Rejected accounts | Usually not recorded | Kept with reason and evidence |
| Source for each number | Often missing | Always stored; checked by `npm run verify` |

## Likely judge questions

**How accurate are the MAU numbers?**
They are public proxies, not audited figures, and the app says so on every page. Each estimate shows its proxy type, source URL, date and a confidence label. Company-reported MAU is high confidence; press is medium (low if old); install bands are low to medium. Installs count downloads, so we require 10× the bar (10M+ precise Play installs) before calling an account a likely pass, and send 1×–10× to "needs review" instead of guessing. Customer counts never pass a company on their own: a bank's customers include branch-only users. Daily use is shown two ways: published DAU/MAU stickiness where a company reports both, and Play reviews per day as a relative engagement signal (10 of 100 score points), never converted into a user count. The point is to focus sales effort, and a human checks the evidence before outreach.

**Do you scrape LinkedIn?**
No. Contacts come only from Google-grounded public sources such as press releases, news and company pages, and we keep a person only if their name and title appear in that cited source. A LinkedIn URL is stored only if it shows up as a public search result. We never look for or guess email addresses.

**How do you stop the AI from making things up?**
Every research call uses Google Search grounding. A claim is kept only if the URL it cites is on a domain Google actually used as a grounding source; otherwise it is dropped. Projections are stored separately, labelled, and never counted as sources. `npm run verify` checks that every stored number and contact has a working source link.

**Does it scale beyond 30 companies?**
Yes. Work is split into one company-step per request through a job queue, so no request hits the serverless time limit. Store charts are cached daily. "Discover from charts" adds new candidates from the top 200 India Finance apps on both stores. The practical limit is the Gemini grounding quota, not the architecture; for larger lists you raise the quota or run overnight.

**What does it cost per account?**
Fill in from your Gemini usage dashboard after the test run. Per qualified account the pipeline makes a handful of grounded Gemini calls (scale, growth, news, contacts, segment insight shared across a segment, draft); app-store and Wayback lookups are free. Neon and Vercel free tiers cover a demo. State the measured figure, not a guess.

**What if a store scraper breaks?**
The step records the error and the company is judged on the remaining evidence, or marked "no public data found". Nothing is filled in.

**Is anything sent automatically?**
No. There is no email-sending code. Drafts go draft → approved → sent manually, and only a person marks them sent.

## Results from the test run

**FILL FROM YOUR TEST RUN. Do not invent rows.** Copy the top 10 rows from `/shortlist` and `/rejected` (or from the CSV export) after a real run. Every MAU figure must have its source link.

| # | Company | Segment | Verdict | Scale evidence (proxy, value) | Confidence | Source URL | Score |
|---|---|---|---|---|---|---|---|
| 1 | _fill from your test run_ | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |
| 8 | | | | | | | |
| 9 | | | | | | | |
| 10 | | | | | | | |

Fresh company tested (not in the seed list): _fill from your test run_ — verdict: ___ — source: ___

`npm run verify` result on the demo database: _fill from your test run_ (PASS/FAIL, checks passed, URLs ok / failed / unverifiable)
