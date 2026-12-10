# Decisions

One line each: the decision, then why. Items marked **USER MUST CHECK** need a human before the demo.

## Qualification and scale

- **Install-band rule: Play installs ≥ 10× the bar → likely pass; 1×–10× → needs review (or a low-confidence pass when reported users are ≥ 5× the bar); < 1× → fail below bar.** Installs are cumulative downloads, not monthly users, so a 10M+ band is the lowest that makes 1M MAU plausible; anything below the bar cannot reach it even if every install were active.
- **Install-band passes start at `low` confidence and go to `medium` with a top-100 rank, ≥ 50K iOS ratings, or reported users/customers ≥ 5× the bar.** A single download proxy is weak; independent evidence earns one step.
- **A sourced MAU figure always beats store proxies, even when it says "below bar".** A reported number is better evidence than an inferred one.
- **When several MAU figures exist, the highest-confidence one is used.** Company-reported beats press beats analytics estimates.
- **Chart rank is complementary only.** A top-100 India Finance rank (Play or iOS, free or grossing) raises confidence one step and adds score points, but never qualifies a company on its own (per the ICP rule).
- **Registered users/customers alone (no store data) can reach `needs_review`, never `pass`.** Registered users are not monthly actives.
- **No data → `fail_no_data` with "no public data found".** We record the absence instead of estimating.
- **DAU/MAU stickiness is computed only when both DAU and MAU are sourced.**
- **A sourced DAU ≥ the bar passes on its own** (monthly actives are always ≥ daily actives).
- **iOS-only companies go to `needs_review`, not `fail_no_data`.** The App Store publishes no install counts, so ratings alone can't decide scale.
- **Re-runs keep one verified app per store:** if a different app is matched, the old one is marked unverified (its snapshot history is kept).
- **The MAU bar is configurable per run (default 1,000,000) and stored with each verdict.** Different campaigns may need different bars.

## Sources and trust

- **Gemini claims are kept only if the cited URL's domain matches a source Google actually used for grounding.** Ungrounded claims are dropped, not shown.
- **The stored URL is the real page, not Gemini's text.** Grounding redirect links are resolved to final URLs; if the cited URL is the exact grounded URL it is stored as is; if it is another page on the same grounded domain it is kept only if it loads (404/410 → claim dropped), and kept as cited if the fetch fails on a network error (its domain was grounded; we don't swap in a different page that may not contain the claim). `npm run verify` re-checks these links.
- **One verified app per store per company, matched by developer name.** Store search picks the first result whose developer name matches the company name or an alias; package IDs are never hardcoded from memory.
- **Projections are never sources.** 2027–2028 values use `latest × (1 + CAGR)^n`, are stored with `is_projection = true` and no source URL, labelled "Projection (CAGR model)", drawn dashed, and excluded from CAGR.
- **CAGR uses the earliest and latest sourced points of the same metric only.** Mixing metrics (installs vs users) would give a meaningless rate.
- **Wayback Machine snapshots give one Play install band per year, with the archived page URL as the source.** It is the only free, keyless source of historical store data.
- **No LinkedIn scraping.** LinkedIn URLs are stored only when they appear as public grounded search results; otherwise "not available".
- **No email finding or guessing.** Gmail compose links never pre-fill a recipient.

## Drafts and outreach

- **Drafts are never sent by the app.** Status goes `draft → approved → sent_manually`; there is no SMTP or send code. Only a person can mark a draft sent.
- **Every draft lists the insights it used, each with its source URL,** so a reviewer can check every claim before approving.
- **RevRag value proposition in `src/config/revrag.ts` is an unverified, neutral placeholder. USER MUST CHECK** it against RevRag's official pitch before any draft is used. No RevRag customers, metrics or case studies were added.
- **Sender name and title in drafts are placeholders (`[Your name]`, `[Your title]`).** The sender is whoever approves the draft.

## Architecture

- **Client-driven job queue.** Vercel functions are capped at 60 s, so each request processes one company-step from the `jobs` table; the dashboard calls `POST /api/pipeline/tick` in a loop (two workers) until the queue is empty. A failed step is retried once, then recorded, and the company moves on.
- **Store charts are cached once per day in Neon (`chart_cache`).** Four chart calls per day instead of four per company.
- **Gemini default model is `gemini-3.8-flash`** (override with `GEMINI_MODEL`). A fast Flash model that supports Google Search grounding keeps cost and latency low.
- **Gemini calls retry with exponential backoff on 429/5xx (3 tries).** Grounding quotas and transient errors are common during long runs.
- **Next.js 16.5 with `cacheComponents: true`: pages are client components that fetch JSON API routes; GET handlers call `await connection()` so nothing is prerendered.** All data is per-request and behind a login, so static prerendering would be wrong.
- **Simple password gate (`APP_PASSWORD`, HMAC-signed httpOnly cookie via `SESSION_SECRET`) in `src/proxy.ts`; cron routes use `CRON_SECRET` instead.** The dashboard holds personal data about contacts; one shared password is enough for a small team or demo.
- **Plain SQL migrations applied in order and tracked in `schema_migrations`; no ORM.** Fewer dependencies, easy to read.
- **Seed list is real company names only; app IDs are resolved live.** The seed list adds Nippon India Mutual Fund and CreditAccess Grameen so the AMC and microfinance segments are represented.
- **Crons run daily (Vercel Hobby limit): alerts at 02:30 UTC, store snapshots at 03:00 UTC.** "Sync now" buttons cover anything more frequent.
- **Google Alerts are read over IMAP with `BODY.PEEK` and processed UIDs are tracked.** Read-only: the inbox is never modified, and nothing is ingested twice.
