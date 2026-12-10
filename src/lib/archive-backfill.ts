import { q } from "./db";
import { NEEDS_ARCHIVE_SQL } from "./downloads";
import { archivedPreciseInstalls } from "./wayback";

/**
 * Store one Internet Archive capture of each Play page (precise install count, dated, linked) so downloads per month
 * can be measured before our own daily snapshots span a week. A miss is recorded as 'archive_miss' (no count) so the
 * archive isn't asked again for 7 days. Bounded by time; safe to call repeatedly.
 */
export async function backfillArchiveInstalls(opts: { companyId?: number; limit?: number; budgetMs?: number } = {}) {
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const params: unknown[] = [];
  let sql = NEEDS_ARCHIVE_SQL;
  if (opts.companyId != null) {
    params.push(opts.companyId);
    sql += ` AND a.company_id=$1`;
  }
  sql += ` ORDER BY a.id LIMIT ${Math.max(1, Math.min(opts.limit ?? 40, 100))}`;
  const apps = await q<{ id: number; store_id: string }>(sql, params);
  let found = 0;
  let missed = 0;
  let i = 0;
  async function worker() {
    while (i < apps.length && Date.now() - started < budget) {
      const app = apps[i++];
      const a = await archivedPreciseInstalls(app.store_id);
      if (a) {
        await q(
          `INSERT INTO app_snapshots(app_id, captured_at, installs_band, max_installs, source_url, origin) VALUES ($1,$2,$3,$4,$5,'archive')`,
          [app.id, a.captured_at, a.installs_band, a.max_installs, a.source_url],
        );
        found++;
      } else {
        await q(`INSERT INTO app_snapshots(app_id, origin) VALUES ($1,'archive_miss')`, [app.id]);
        missed++;
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  return { candidates: apps.length, found, missed, elapsed_ms: Date.now() - started };
}
