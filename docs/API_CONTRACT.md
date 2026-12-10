# API contract (shared by all builders)

All routes are JSON unless noted. All live under `src/app/api/...`. Every route except `/api/login`, `/api/logout` and `/api/cron/*` is behind the password gate (`src/proxy.ts`).
Next.js 16.5 with `cacheComponents: true`: pages are **client components** that fetch these routes. GET route handlers must call `await connection()` (from `next/server`) first so they are never prerendered. Dynamic route params are a Promise: `{ params }: { params: Promise<{ id: string }> }`. Do not export `runtime`, `dynamic` or `revalidate`. Use `export const maxDuration = 60` on slow routes.

Shared libs: `@/lib/db` (`q`, `one`, `migrate`, `hasDb`), `@/lib/gemini` (`grounded`, `generate`, `matchSource`, `hasGemini`), `@/lib/stores`, `@/lib/constants` (`SEGMENTS`, `DEFAULT_ICP`, `PIPELINE_STAGES`, `SEED_COMPANIES`, `segmentLabel`), `@/lib/qualify` (`fmt`), `@/lib/scoring` (`WEIGHTS`), `@/lib/auth` (`isCronAuthorized`), `@/lib/settings` (`getIcp`, `saveIcp`).

| Route | Owner | Request | Response |
|---|---|---|---|
| `GET /api/status` | core | – | `{ db, gemini, gmail, auth: boolean, counts: { companies, pass, needs_review, fail_below_bar, fail_no_data, drafts_pending }, jobs: { pending, running, done, error } }` |
| `POST /api/setup` | core | – | `{ applied: string[], seeded: number }` (runs migrations + inserts seed companies) |
| `POST /api/login` | core | `{ password }` | `{ ok: true }` + cookie, or 401 |
| `POST /api/logout` | core | – | `{ ok: true }` |
| `POST /api/run` | core | `{ segments?: string[], mau_bar?: number, company_ids?: number[] }` | `{ run_id, enqueued }` |
| `POST /api/pipeline/tick` | core | – | `{ processed: { job_id, company, step, status, error? } \| null, remaining }` |
| `GET /api/pipeline/status` | core | – | `{ counts: { pending, running, done, error }, recent: [{ id, company, step, status, error, updated_at }] }` |
| `GET /api/companies?segment=a,b&verdict=pass,needs_review` | core | – | `{ companies: CompanyRow[] }` |
| `POST /api/companies` | core | `{ name, segment, aliases?: string[] }` | `{ id }` (then call `/api/run` with `company_ids`) |
| `GET /api/company/[id]` | core | – | `CompanyDetail` |
| `POST /api/company/[id]/rerun` | core | – | `{ enqueued }` |
| `PATCH /api/drafts/[id]` | core | `{ subject?, body?, status? }` (`draft`/`approved`/`sent_manually`/`discarded`) | the draft row |
| `GET /api/board` | core | – | `{ companies: [{ id, name, segment, stage, owner, notes, score_total, verdict }] }` |
| `PATCH /api/board` | core | `{ company_id, stage?, owner?, notes? }` | `{ ok: true }` |
| `GET /api/export` | core | – | `text/csv` download (HubSpot-ready) |
| `GET /api/icp` / `POST /api/icp` | alerts-agent | `Icp` | `Icp` |
| `GET /api/alerts` | alerts-agent | – | `{ alerts: [{ id, title, url, snippet, alert_query, received_at, company_id, company_name }] }` |
| `POST /api/alerts/sync` | alerts-agent | – | `{ fetched, matched, new_signals }` or `{ error }` |
| `POST /api/discover` | alerts-agent | – | `{ added: [{ id, name, segment }], skipped }` |
| `GET /api/cron/alerts`, `GET /api/cron/snapshot` | alerts-agent | `Authorization: Bearer CRON_SECRET` | summary JSON |

```ts
type CompanyRow = {
  id: number; name: string; segment: string; origin: string;
  verdict: "pass" | "needs_review" | "fail_below_bar" | "fail_no_data" | null; reason: string | null; confidence: "high" | "medium" | "low" | null;
  mau_value: number | null; mau_band: string | null; mau_metric: string | null; mau_proxy: string | null; mau_source_url: string | null; mau_as_of: string | null;
  play_installs: string | null; ios_ratings: number | null;
  best_rank: number | null; best_rank_chart: string | null;
  stickiness: number | null; cagr: number | null; articles_count: number;
  top_signal: { type: string; summary: string; url: string } | null;
  contact: { full_name: string; title: string; source_url: string } | null;
  score_total: number | null; score_breakdown: Record<string, number> | null;
  draft_status: string | null; stage: string | null;
};

type CompanyDetail = {
  company: { id, name, segment, aliases, website, description, origin };
  apps: [{ id, store, store_id, title, developer, url, verified_match, match_note, snapshot: { installs_band, min_installs, ratings_count, score, chart_rank, chart_name, captured_at, source_url } | null }];
  estimates: [{ id, metric, value_numeric, value_band, as_of, proxy_type, source_url, source_title, confidence, method_note }];
  qualification: { verdict, reason, confidence, stickiness_dau_mau, mau_bar } | null;
  growth: [{ year, metric, value_numeric, value_band, source_url, confidence, is_projection, method_note }];
  cagr: number | null;
  articles: [{ id, title, url, publisher, published_at, topic, origin }];
  signals: [{ id, type, summary, url, event_date, detected_at, origin }];
  contacts: [{ id, full_name, title, persona, source_url, source_date, linkedin_url, public_activity_note, confidence }];
  score: { total, breakdown: { parts: Record<string, number>, weights: Record<string, number> } } | null;
  drafts: [{ id, contact_id, subject, body, insights_used: [{ label, text, source_url }], status, updated_at }];
  pipeline: { stage, owner, notes } | null;
  jobs: [{ step, status, error, updated_at }];
};
```
