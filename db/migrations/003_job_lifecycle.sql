ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS lease_token UUID,
  ADD COLUMN IF NOT EXISTS cancellation_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT,
  ADD COLUMN IF NOT EXISTS replay_of_job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS retention_expires_at TIMESTAMPTZ;

ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_status_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_status_check
  CHECK (status IN ('pending', 'running', 'completed', 'failed', 'dead', 'cancelled'));

UPDATE jobs
SET updated_at = COALESCE(updated_at, created_at)
WHERE updated_at IS NULL;

CREATE TABLE IF NOT EXISTS idempotency_records (
  idempotency_key TEXT PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  request_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours'
);

CREATE INDEX IF NOT EXISTS idx_idempotency_records_expiry
  ON idempotency_records (expires_at);

CREATE INDEX IF NOT EXISTS idx_jobs_retention_expiry
  ON jobs (retention_expires_at)
  WHERE retention_expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_cancellation
  ON jobs (cancellation_requested, status)
  WHERE cancellation_requested = TRUE;

CREATE OR REPLACE FUNCTION enforce_queue_capacity()
RETURNS trigger AS $$
BEGIN
  IF NEW.status IN ('pending', 'running', 'failed')
     AND (SELECT COUNT(*) FROM jobs
          WHERE status IN ('pending', 'running', 'failed')
            AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000')) >= 100
  THEN
    RAISE EXCEPTION 'QUEUE_FULL';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS enforce_queue_capacity ON jobs;
CREATE TRIGGER enforce_queue_capacity
BEFORE INSERT OR UPDATE OF status ON jobs
FOR EACH ROW EXECUTE FUNCTION enforce_queue_capacity();
