ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS owner_key UUID;

CREATE INDEX IF NOT EXISTS idx_jobs_owner_key
  ON jobs (owner_key)
  WHERE owner_key IS NOT NULL;
