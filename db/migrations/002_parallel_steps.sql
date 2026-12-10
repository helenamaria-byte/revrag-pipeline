CREATE UNIQUE INDEX IF NOT EXISTS jobs_join_once ON jobs(run_id, company_id, step) WHERE step IN ('score', 'draft') AND status <> 'cancelled'
