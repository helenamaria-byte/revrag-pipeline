import { connection } from "next/server";
import { hasDb, q } from "@/lib/db";
import { isCronAuthorized } from "@/lib/auth";
import { bestRank, getCharts, iosDetails, playDetails } from "@/lib/stores";
import { backfillArchiveInstalls } from "@/lib/archive-backfill";

export const maxDuration = 300;

const MAX_APPS = 40;
const BUDGET_MS = 50_000;
const CONCURRENCY = 4;

type AppRow = { id: number; store: string; store_id: string; url: string | null };

export async function GET(req: Request) {
  await connection();
  const started = Date.now();
  if (!isCronAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasDb()) return Response.json({ error: "Database not configured" }, { status: 503 });

  try {
    // Verified apps not yet snapshotted today, least recently snapshotted first, so repeated runs rotate.
    const apps = await q<AppRow>(
      `SELECT a.id, a.store, a.store_id, a.url
       FROM apps a
       LEFT JOIN LATERAL (SELECT max(captured_at) AS last FROM app_snapshots s WHERE s.app_id = a.id AND s.origin = 'live') ls ON true
       WHERE a.verified_match = true AND (ls.last IS NULL OR ls.last::date < CURRENT_DATE)
       ORDER BY ls.last ASC NULLS FIRST, a.id
       LIMIT $1`,
      [MAX_APPS],
    );
    const pendingTotal = apps.length;
    const charts = await getCharts();

    let snapshotted = 0;
    const errors: { app_id: number; error: string }[] = [];
    let idx = 0;
    let timedOut = false;

    async function worker() {
      while (idx < apps.length) {
        if (Date.now() - started > BUDGET_MS) {
          timedOut = true;
          return;
        }
        const app = apps[idx++];
        try {
          const d = app.store === "play" ? await playDetails(app.store_id) : await iosDetails(app.store_id);
          const rank = bestRank(charts, app.store, app.store_id);
          const sourceUrl = d.url || app.url;
          if (!sourceUrl) throw new Error("no source URL for app");
          await q(
            `INSERT INTO app_snapshots(app_id, installs_band, min_installs, max_installs, ratings_count, reviews_count, score, chart_rank, chart_name, source_url, origin)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'live')`,
            [
              app.id,
              d.installs_band,
              d.min_installs,
              d.max_installs,
              d.ratings_count,
              d.reviews_count,
              d.score,
              rank?.rank ?? null,
              rank?.chart ?? null,
              sourceUrl,
            ],
          );
          snapshotted++;
        } catch (e) {
          errors.push({ app_id: app.id, error: String((e as Error)?.message ?? e).slice(0, 200) });
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    // Archived Play pages as a start point for apps with < 7 days of our own snapshots.
    const archive = await backfillArchiveInstalls({ budgetMs: Math.max(0, 240_000 - (Date.now() - started)) }).catch((e) => ({ error: String(e) }));
    return Response.json({
      ok: true,
      archive,
      candidates: pendingTotal,
      snapshotted,
      failed: errors.length,
      errors: errors.slice(0, 10),
      timed_out: timedOut,
      elapsed_ms: Date.now() - started,
    });
  } catch (e) {
    return Response.json({ error: (e as Error)?.message ?? "Snapshot failed" }, { status: 500 });
  }
}
