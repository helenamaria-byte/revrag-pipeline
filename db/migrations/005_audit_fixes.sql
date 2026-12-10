-- Audit fixes (10 Dec 2026): typed evidence, matched stickiness pair, readiness gates, draft review trail, signal dedupe
-- reported_activity | proxy_lead | needs_review | below_bar | no_data
ALTER TABLE qualifications ADD COLUMN IF NOT EXISTS evidence_class TEXT;
-- product name when the deciding figure covers one product (lower bound)
ALTER TABLE qualifications ADD COLUMN IF NOT EXISTS evidence_scope TEXT;
-- {dau, mau, dau_as_of, mau_as_of, dau_source, mau_source, scope}
ALTER TABLE qualifications ADD COLUMN IF NOT EXISTS stickiness_pair JSONB;
-- exact ICP used for this verdict
ALTER TABLE qualifications ADD COLUMN IF NOT EXISTS icp_snapshot JSONB;
ALTER TABLE qualifications ADD COLUMN IF NOT EXISTS run_id INT;
ALTER TABLE drafts ADD COLUMN IF NOT EXISTS revision INT NOT NULL DEFAULT 1;
ALTER TABLE drafts ADD COLUMN IF NOT EXISTS reviewed_by TEXT;
ALTER TABLE drafts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
-- the single RevRag workflow the draft pitches
ALTER TABLE drafts ADD COLUMN IF NOT EXISTS use_case TEXT;
-- dedupe key for the same event across outlets
ALTER TABLE signals ADD COLUMN IF NOT EXISTS event_key TEXT;
ALTER TABLE signals ADD COLUMN IF NOT EXISTS supporting_urls JSONB;
-- high | medium | low relevance to RevRag use cases
ALTER TABLE signals ADD COLUMN IF NOT EXISTS relevance TEXT;
-- affected workflow (onboarding_kyc, support, collections, claims, ...)
ALTER TABLE signals ADD COLUMN IF NOT EXISTS workflow TEXT;
-- why an account is not ready to contact
ALTER TABLE pipeline ADD COLUMN IF NOT EXISTS blockers JSONB;
