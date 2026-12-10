# Pipeline-in-a-Box for RevRag

A prospecting pipeline and dashboard for RevRag's GTM team (Mesa School GTM buildathon, quest 05).

It takes a list of Indian BFSI companies (banks, NBFCs and lenders, insurers, brokers, AMCs, payments, cards, neobanks, microfinance, marketplaces) and:

1. **Qualifies them by real user scale.** The bar is 1M+ monthly active users (MAU) by default. The pipeline uses public proxies only: MAU reported by the company or the press, Play Store install bands, App Store ratings counts, and India Finance top-chart ranks as supporting evidence.
2. **Keeps a rejected list with reasons.** Every company that fails shows why (`below bar` or `no public data found`) and the evidence.
3. **Enriches the companies that pass:** 3-year growth from filings, press and Wayback Machine snapshots (plus a clearly labelled projection), news about digital initiatives, buying signals from news and Google Alerts, and up to 3 decision-makers, each with a source.
4. **Scores fit from 0 to 100** with a breakdown you can explain.
5. **Drafts a first-touch email** for each qualified account, for a person to review and approve. **Nothing is ever sent by the app.**
6. **Tracks accounts on a pipeline board** and exports a HubSpot-ready CSV.

> Scale estimates are public proxies to focus effort, not audited figures. All drafts need human review; nothing is sent automatically.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["Dashboard pages<br/>(client components)"]
    Loop["Tick loop<br/>POST /api/pipeline/tick until empty"]
  end

  subgraph Vercel["Next.js on Vercel"]
    API["API routes<br/>(password gate via proxy)"]
    Worker["Job runner<br/>one company-step per request"]
    Cron["Vercel Cron<br/>/api/cron/alerts, /api/cron/snapshot"]
  end

  DB[("Neon Postgres<br/>companies, apps, snapshots,<br/>estimates, growth, articles,<br/>signals, contacts, scores,<br/>drafts, pipeline, jobs")]

  subgraph Sources["Public sources"]
    Gemini["Gemini + Google Search grounding"]
    Play["Google Play<br/>(google-play-scraper)"]
    IOS["App Store<br/>(app-store-scraper, iTunes RSS)"]
    WB["Wayback Machine CDX"]
    Gmail["Gmail IMAP<br/>(Google Alerts, read-only)"]
  end

  UI --> API
  Loop --> Worker
  API --> DB
  Worker --> DB
  Worker --> Gemini
  Worker --> Play
  Worker --> IOS
  Worker --> WB
  Cron --> Gmail
  Cron --> Play
  Cron --> DB
```

Pipeline steps per company, in order: `apps` → `scale` → `qualify` → `growth` → `news` → `contacts` → `score` → `draft`. Enrichment steps (growth onward) run only for companies with verdict `pass` or `needs_review`.

## Data-sourcing rules

These rules are enforced in code and checked by `npm run verify`.

- **Nothing is invented.** No MAU, growth figure, company, contact name, title or email address is shown unless it links to a real source URL stored in the database. When nothing is found, the app says `no public data found` or `not found`.
- **Every metric row** stores its value (or band), proxy type, source URL, source date, confidence (`high` / `medium` / `low`) and a method note.
- **Proxy priority:** company-reported MAU/DAU (high) → press-reported (medium, low if older than 18 months) → Play install band plus iOS ratings (low to medium) → chart rank (supporting only).
- **Install-band rule.** Installs are cumulative downloads, not monthly users, so: Play installs ≥ 10× the bar → likely passes; 1×–10× → `needs_review` (a low-confidence pass if reported users are ≥ 5× the bar); below 1× → `fail_below_bar`. A sourced DAU ≥ the bar passes; iOS-only apps go to `needs_review`.
- **Chart rank never qualifies a company on its own.** A top-100 India Finance rank raises confidence one step and adds score points.
- **Gemini claims need a grounding citation.** A claim is kept only if its cited URL's domain matches a source Google actually used for grounding, and the cited page loads (a 404 drops it). Grounding redirect links are resolved to real URLs. Anything else is dropped.
- **App matching.** At most one verified app per store per company, and only when the store's developer name matches the company. Package IDs are never hardcoded.
- **Projections are not sources.** Forecasts (2027, 2028) use `latest × (1 + CAGR)^n`, are stored with `is_projection = true`, are labelled "Projection (CAGR model)" and are drawn dashed.
- **No LinkedIn scraping.** A LinkedIn URL is stored only if it appears as a public result in grounded search.
- **No email is sent.** Drafts move `draft → approved → sent_manually`; there is no SMTP code. You can copy a draft or open it in Gmail compose.

> **Open mode:** if `APP_PASSWORD` is not set, the app needs no login. Anyone with the URL can then see contacts and run the pipeline on your Gemini quota. Cron routes stay protected by `CRON_SECRET`.

## Setup (local)

You need Node.js 20+ and npm.

1. **Neon Postgres.** Create a free project at [neon.tech](https://neon.tech). In the console, copy the **pooled** connection string (it ends with `sslmode=require`).
2. **Gemini API key.** In [Google AI Studio](https://aistudio.google.com), choose **Get API key** and create one. Google Search grounding has its own free-tier quota; see Limitations.
3. **Gmail for Google Alerts** (optional, for buying signals):
   - Use a Gmail account that receives your Google Alerts (set alerts at [google.com/alerts](https://www.google.com/alerts) for company names, delivered "as-it-happens" or daily to that inbox).
   - Turn on 2-Step Verification, then create an **app password** (Google Account → Security → App passwords).
   - In Gmail → Settings → **Forwarding and POP/IMAP**, enable IMAP.
   - The app reads alert emails with `BODY.PEEK`; it never marks, moves or deletes mail.
4. **Environment.** Copy `.env.example` to `.env.local` and fill in every value. Each variable has a comment saying where it comes from.
   ```bash
   cp .env.example .env.local
   ```
5. **Install, migrate and seed:**
   ```bash
   npm install
   npm run db:seed      # applies db/migrations/*.sql, then inserts the seed companies
   ```
   `npm run db:migrate` applies migrations only. You can also click **Initialize database** on the dashboard (it calls `POST /api/setup`).
6. **Run:**
   ```bash
   npm run dev
   ```
   Open <http://localhost:3000>. You are sent to the login page; enter your `APP_PASSWORD`.

If a key is missing, the related step shows "not configured" in the UI instead of failing or showing made-up data.

### Environment variables

| Variable | Required | Where it comes from |
|---|---|---|
| `DATABASE_URL` | Yes | Neon console → Connection string (pooled, `sslmode=require`) |
| `GEMINI_API_KEY` | Yes | Google AI Studio → Get API key |
| `GEMINI_MODEL` | No | Defaults to `gemini-3.8-flash`; must support Google Search grounding |
| `GMAIL_USER` | For alerts | The Gmail address that receives your Google Alerts |
| `GMAIL_APP_PASSWORD` | For alerts | Google Account → Security → App passwords |
| `APP_PASSWORD` | Yes | A password you choose for the dashboard |
| `SESSION_SECRET` | Yes | Random string, 32+ characters |
| `CRON_SECRET` | Yes | Random string, 32+ characters; Vercel sends it to cron routes |

## Deploy to Vercel

```bash
npm i -g vercel
vercel login
vercel link                      # create or pick the Vercel project

# Add every variable for Production (repeat for Preview if you use preview deploys).
vercel env add DATABASE_URL production
vercel env add GEMINI_API_KEY production
vercel env add GEMINI_MODEL production        # optional
vercel env add GMAIL_USER production
vercel env add GMAIL_APP_PASSWORD production
vercel env add APP_PASSWORD production
vercel env add SESSION_SECRET production
vercel env add CRON_SECRET production

vercel --prod
```

After the first deploy, log in and click **Initialize database** once (or run `npm run db:seed` locally against the same `DATABASE_URL`).

**Cron jobs** are declared in `vercel.json`:

- `/api/cron/alerts` (daily, 02:30 UTC = 08:00 IST) reads new Google Alerts emails and stores them as signals.
- `/api/cron/snapshot` (daily, 03:00 UTC = 08:30 IST) re-captures Play and App Store metrics for tracked apps, so growth history builds up over time.

Vercel sends `Authorization: Bearer $CRON_SECRET` to both. On the **Hobby** plan, cron jobs can run at most once a day; use the **Sync now** buttons in the UI for anything more frequent.

## How the pipeline runs

Vercel functions here are capped at 60 seconds (`maxDuration = 60`), and one company can need several grounded Gemini calls plus store and archive lookups. So the pipeline never runs in one request:

1. **Run pipeline** (`POST /api/run`) records the ICP for this run and adds one job per company per step to the `jobs` table.
2. The dashboard runs a **client-side tick loop** (two workers in parallel): it calls `POST /api/pipeline/tick` again and again. Each tick claims one pending job, does that one company-step, writes the results, and returns.
3. The loop stops when no jobs remain. Progress (per company, per step) is shown live from `GET /api/pipeline/status`.
4. A failed step is retried once, then recorded as an error; the company still moves on to its next step, which degrades gracefully. Re-run one company from its detail page.

Gemini calls are retried with exponential backoff (up to 3 tries on 429/5xx). Concurrency is bounded by the two tick workers, so at most two company-steps run at once. Store charts are fetched once per day and cached in Neon.

Keep the browser tab open while a run is in progress. Closing it pauses the queue; open the dashboard and click **Resume queue** to continue. A job left `running` for more than 3 minutes is picked up again.

## Pages

| Page | What it shows |
|---|---|
| `/` Dashboard | KPIs (candidates, passed, rejected, no data, drafts to review), segment filter, MAU bar, **Run pipeline** with live progress, **Add a company**, **Discover from charts** |
| `/shortlist` | Qualified and needs-review companies: MAU estimate, proxy, confidence, source, rank, CAGR, intent, top signal, contact, score (hover for breakdown), draft status. Sort by score or by scale. |
| `/rejected` | Every failed company with its reason and evidence |
| `/company/[id]` | All estimates with sources, growth chart (solid = sourced, dashed = projection), articles, signals, contacts, score breakdown, the email draft editor with Approve / Copy / Open in Gmail |
| `/pipeline` | Kanban board by stage, with owner and notes |
| `/alerts` | Ingested Google Alerts, matched and unmatched, with **Sync now** |
| `/icp` | Segments, MAU bar, rank boost and score weights |

## CSV export

**Download CSV (HubSpot-ready)** (`GET /api/export`) gives one row per company with: company name, domain, segment, MAU estimate, MAU proxy, MAU source URL, confidence, verdict, reason, store rank, 3-yr CAGR, top signal and its URL, contact first and last name, job title, contact source URL, fit score, score breakdown, email subject and body, draft status and pipeline stage. Import it into HubSpot as Companies (and Contacts where a sourced contact exists).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the app locally |
| `npm run db:migrate` | Apply `db/migrations/*.sql` (each file once) |
| `npm run db:seed` | Migrate, then insert the seed companies with pipeline stage `new` |
| `npm run verify` | Check the data rules: every sourced row has a URL, a sample of up to 30 URLs resolves (HTTP < 400), contacts have titles, every failed verdict has a reason, projections are not stored as sources. Exits 1 on failure. |
| `npx tsx scripts/test-qualify.ts` | Offline unit checks of the pass/fail rule and the fit score |
| `npm run typecheck` | TypeScript check |

## Limitations

- **Proxies, not audited numbers.** Install bands count downloads, not active users. Press figures can be stale or rounded. Treat every estimate as a filter to focus effort.
- **Gemini grounding quotas.** Google Search grounding has a daily request quota and per-minute rate limits. Large runs may hit them; the job then records an error and can be retried later.
- **Unofficial store scrapers.** `google-play-scraper` and `app-store-scraper` read public store pages and endpoints. They can break when Google or Apple change their pages; failures are recorded, never filled in.
- **App Store has no install counts.** iOS evidence is limited to ratings counts and chart ranks.
- **Wayback coverage is patchy.** Many app pages have few or no archived snapshots for some years, and older page layouts may not parse. Missing years are skipped, so many companies will show "insufficient data for growth" until daily snapshots build up history.
- **No LinkedIn scraping.** Contacts come only from grounded public sources (press, company sites, filings). Coverage of mid-level roles is thin by design.
- **No email finding.** The app never looks for or guesses email addresses.
- **Single shared password.** The login is one shared password, suitable for a small team or a demo, not for multi-user access control.
- **RevRag's value proposition** in `src/config/revrag.ts` is a neutral placeholder and must be checked against RevRag's official pitch before any draft is used.
