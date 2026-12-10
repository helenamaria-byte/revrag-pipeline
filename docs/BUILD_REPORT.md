# Build Report: Pipeline-in-a-Box for RevRag

## 1. What it does

- Takes a list of Indian BFSI companies and checks if each has 1M+ monthly active users.
- Keeps a rejected list, with the reason and evidence for each company.
- Enriches the companies that pass with growth, news, buying signals and sourced decision-makers.
- Scores fit from 0 to 100 and drafts a first-touch email for a person to review.
- Tracks accounts on a pipeline board and exports a HubSpot-ready CSV. It never sends email.

## 2. What works

These results come from the latest full run.

- 32 seed companies across 10 BFSI segments.
- Verdicts: 23 pass, 7 needs review, 2 no public data, 0 below bar.
- 75 sourced contacts across 25 companies.
- Articles and buying signals for 30 companies.
- 3-year growth and a 2027–28 forecast for 28 companies.
- 30 editable drafts. None were sent automatically.
- Pipeline board and HubSpot-ready CSV export.
- Daily cron job for app-store snapshots and Google Alerts ingest.
- `npm run verify`: 26/26 checks pass.
- Rule tests: 53/53 pass, plus 2 extra checks (customer counts never pass; engagement curve).
- The full run of 32 companies took 386 jobs with 0 errors. It used 5 parallel workers and 3 rotating Gemini keys.

## 3. How scale is measured

- A published MAU or DAU figure decides first.
- Without one, Play Store precise installs are used. At 10x the bar or more, the company passes. Between 1x and 10x, it needs review. Below 1x, it fails.
- A customer count never qualifies a company on its own.
- DAU/MAU stickiness is shown only when both figures are published.
- Play review velocity (reviews per day) is an engagement signal. It is worth 10 of 100 score points.
- Android downloads per month come from daily snapshots. They need 7 or more days of data.

## 4. What was cut or not yet exercised

- No Google Alert emails have arrived yet. The user must create the alerts.
- Chart discovery is built but was not run. The user chose not to add new leads.
- 7 qualified companies have no sourced contact.
- No draft has been approved yet.
- LinkedIn engagement is not scraped, because of LinkedIn's terms of service.
- iOS has no install counts. Only ratings are used.
- Tracxn integration needs a paid API token.
- Mining app reviews for pain points was proposed but not built.

## 5. Check by hand before the demo

- Compare the RevRag value prop in `src/config/revrag.ts` with RevRag's own site.
- Approve 1 or 2 drafts and move cards on the board.
- Create the Google Alerts, then click Sync on `/alerts`.
- Open 3 source links at random and confirm they support the claim.
- The live app has no login. Anyone with the link can start runs on the Gemini quota.

## 6. Links

- Live app: https://revrag-pipeline.vercel.app
- Repo (public): https://github.com/helenamaria-byte/revrag-pipeline
