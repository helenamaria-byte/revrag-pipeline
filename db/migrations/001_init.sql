CREATE TABLE IF NOT EXISTS companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  segment TEXT NOT NULL,
  sub_segment TEXT,
  hq_country TEXT NOT NULL DEFAULT 'India',
  website TEXT,
  description TEXT,
  source_url TEXT,
  origin TEXT NOT NULL DEFAULT 'seed',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companies_segment_idx ON companies(segment);

CREATE TABLE IF NOT EXISTS apps (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  store TEXT NOT NULL,
  store_id TEXT NOT NULL,
  title TEXT,
  developer TEXT,
  url TEXT,
  verified_match BOOLEAN NOT NULL DEFAULT false,
  match_note TEXT,
  UNIQUE (company_id, store, store_id)
);
CREATE INDEX IF NOT EXISTS apps_company_idx ON apps(company_id);

CREATE TABLE IF NOT EXISTS app_snapshots (
  id SERIAL PRIMARY KEY,
  app_id INT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  installs_band TEXT,
  min_installs BIGINT,
  ratings_count BIGINT,
  reviews_count BIGINT,
  score NUMERIC,
  chart_rank INT,
  chart_name TEXT,
  source_url TEXT,
  origin TEXT NOT NULL DEFAULT 'live'
);
CREATE INDEX IF NOT EXISTS app_snapshots_app_idx ON app_snapshots(app_id);

CREATE TABLE IF NOT EXISTS scale_estimates (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  value_numeric NUMERIC,
  value_band TEXT,
  as_of TEXT,
  proxy_type TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_title TEXT,
  confidence TEXT NOT NULL,
  method_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS scale_estimates_company_idx ON scale_estimates(company_id);

CREATE TABLE IF NOT EXISTS growth_points (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  year INT NOT NULL,
  metric TEXT NOT NULL,
  value_numeric NUMERIC,
  value_band TEXT,
  source_url TEXT,
  confidence TEXT,
  is_projection BOOLEAN NOT NULL DEFAULT false,
  method_note TEXT
);
CREATE INDEX IF NOT EXISTS growth_points_company_idx ON growth_points(company_id);

CREATE TABLE IF NOT EXISTS articles (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  publisher TEXT,
  published_at TEXT,
  topic TEXT NOT NULL DEFAULT 'other',
  origin TEXT NOT NULL,
  UNIQUE (company_id, url)
);
CREATE INDEX IF NOT EXISTS articles_company_idx ON articles(company_id);

CREATE TABLE IF NOT EXISTS signals (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  url TEXT NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  event_date TEXT,
  origin TEXT NOT NULL,
  UNIQUE (company_id, url, type)
);
CREATE INDEX IF NOT EXISTS signals_company_idx ON signals(company_id);

CREATE TABLE IF NOT EXISTS contacts (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  title TEXT NOT NULL,
  persona TEXT,
  source_url TEXT NOT NULL,
  source_date TEXT,
  linkedin_url TEXT,
  public_activity_note TEXT,
  confidence TEXT NOT NULL,
  UNIQUE (company_id, full_name)
);
CREATE INDEX IF NOT EXISTS contacts_company_idx ON contacts(company_id);

CREATE TABLE IF NOT EXISTS qualifications (
  company_id INT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL,
  reason TEXT NOT NULL,
  confidence TEXT,
  best_estimate_id INT REFERENCES scale_estimates(id) ON DELETE SET NULL,
  stickiness_dau_mau NUMERIC,
  mau_bar BIGINT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS scores (
  company_id INT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  total NUMERIC NOT NULL,
  breakdown JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS drafts (
  id SERIAL PRIMARY KEY,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  contact_id INT REFERENCES contacts(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  insights_used JSONB NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS drafts_company_idx ON drafts(company_id);

CREATE TABLE IF NOT EXISTS pipeline (
  company_id INT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  stage TEXT NOT NULL DEFAULT 'new',
  owner TEXT,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (
  id SERIAL PRIMARY KEY,
  icp JSONB NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  stats JSONB
);

CREATE TABLE IF NOT EXISTS jobs (
  id SERIAL PRIMARY KEY,
  run_id INT REFERENCES runs(id) ON DELETE CASCADE,
  company_id INT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  step TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_status_idx ON jobs(status, id);
CREATE INDEX IF NOT EXISTS jobs_company_idx ON jobs(company_id);

CREATE TABLE IF NOT EXISTS chart_cache (
  store TEXT NOT NULL,
  chart TEXT NOT NULL,
  fetched_on DATE NOT NULL,
  data JSONB NOT NULL,
  PRIMARY KEY (store, chart, fetched_on)
);

CREATE TABLE IF NOT EXISTS segment_insights (
  segment TEXT PRIMARY KEY,
  insight TEXT NOT NULL,
  source_url TEXT NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS alerts (
  id SERIAL PRIMARY KEY,
  message_uid BIGINT NOT NULL,
  alert_query TEXT,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  snippet TEXT,
  received_at TIMESTAMPTZ,
  company_id INT REFERENCES companies(id) ON DELETE SET NULL,
  UNIQUE (message_uid, url)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_ingest_state (
  id INT PRIMARY KEY DEFAULT 1,
  last_uid BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
