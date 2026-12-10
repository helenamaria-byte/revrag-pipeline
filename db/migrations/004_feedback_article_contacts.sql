ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'search';
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS evidence TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS contacts_company_lname_idx ON contacts(company_id, lower(full_name));
CREATE TABLE IF NOT EXISTS review_insights (
  company_id INT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  app_id TEXT,
  sample INT NOT NULL,
  avg_stars NUMERIC,
  star_dist JSONB NOT NULL DEFAULT '{}',
  low_star_share NUMERIC,
  themes JSONB NOT NULL DEFAULT '[]',
  source_url TEXT,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
