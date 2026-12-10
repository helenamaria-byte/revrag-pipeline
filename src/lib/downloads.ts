/**
 * Android downloads per month, measured: the change in Google Play's precise cumulative install count between two
 * dated captures, scaled to 30 days. Shared by queries.ts and proxy-data.ts.
 *
 * Start point, in order of preference:
 *  1. our own oldest snapshot in the last 35 days, once our snapshots span ≥ 7 days;
 *  2. otherwise the newest Internet Archive capture of the Play page (origin 'archive', < 120 days old, ≥ 7 days
 *     before our newest snapshot, count not above today's).
 * End point: our newest snapshot. Nothing else is used; with neither, per_month is null.
 */
export const DOWNLOADS_SQL = (companyRef: string) => `
  SELECT d.from_count, d.to_count, d.from_date, d.to_date, d.from_origin, d.from_source,
         round(extract(epoch FROM d.to_date - d.from_date) / 86400.0, 1)::float AS days,
         CASE WHEN extract(epoch FROM d.to_date - d.from_date) / 86400.0 >= 7
              THEN round(GREATEST(d.to_count - d.from_count, 0) / (extract(epoch FROM d.to_date - d.from_date) / 86400.0) * 30)::float
         END AS per_month
  FROM (
    SELECT CASE WHEN use_ar THEN ar_count ELSE l_from_count END AS from_count,
           to_count,
           CASE WHEN use_ar THEN ar_at ELSE l_from_date END AS from_date,
           to_date,
           CASE WHEN use_ar THEN 'archive' ELSE 'live' END AS from_origin,
           CASE WHEN use_ar THEN ar_src END AS from_source
    FROM (
      SELECT l.*, ar.ar_count, ar.ar_at, ar.ar_src, (l.span < 7 AND ar.ar_count IS NOT NULL) AS use_ar
      FROM (
        SELECT (array_agg(sn.max_installs::float ORDER BY sn.captured_at ASC))[1] AS l_from_count,
               (array_agg(sn.max_installs::float ORDER BY sn.captured_at DESC))[1] AS to_count,
               min(sn.captured_at) AS l_from_date, max(sn.captured_at) AS to_date,
               extract(epoch FROM max(sn.captured_at) - min(sn.captured_at)) / 86400.0 AS span,
               (array_agg(ap.id ORDER BY sn.captured_at DESC))[1] AS app_id
        FROM apps ap JOIN app_snapshots sn ON sn.app_id=ap.id
        WHERE ap.company_id=${companyRef} AND ap.store='play' AND ap.verified_match AND sn.origin='live'
          AND sn.max_installs IS NOT NULL AND sn.captured_at > now() - interval '35 days'
      ) l
      LEFT JOIN LATERAL (
        SELECT s.max_installs::float AS ar_count, s.captured_at AS ar_at, s.source_url AS ar_src
        FROM app_snapshots s
        WHERE s.app_id = l.app_id AND s.origin='archive' AND s.max_installs IS NOT NULL
          AND s.captured_at > now() - interval '120 days' AND s.captured_at < l.to_date - interval '7 days'
          AND s.max_installs <= l.to_count
        ORDER BY s.captured_at DESC LIMIT 1
      ) ar ON true
      WHERE l.l_from_count IS NOT NULL
    ) y
  ) d`;

/** Play apps that should get an archive start point: verified, no fresh archive attempt, < 7 days of our own history. */
export const NEEDS_ARCHIVE_SQL = `
  SELECT a.id, a.store_id FROM apps a
  WHERE a.store='play' AND a.verified_match
    AND NOT EXISTS (SELECT 1 FROM app_snapshots s WHERE s.app_id=a.id AND s.origin IN ('archive','archive_miss')
                    AND (s.max_installs IS NOT NULL OR s.captured_at > now() - interval '7 days'))
    AND COALESCE((SELECT extract(epoch FROM max(captured_at) - min(captured_at)) / 86400.0 FROM app_snapshots s
                  WHERE s.app_id=a.id AND s.origin='live' AND s.max_installs IS NOT NULL
                    AND s.captured_at > now() - interval '35 days'), 0) < 7`;
