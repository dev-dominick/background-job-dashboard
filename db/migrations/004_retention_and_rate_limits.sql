CREATE TABLE IF NOT EXISTS rate_limit_records (
  key TEXT NOT NULL,
  window_started_at TIMESTAMPTZ NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (key, window_started_at)
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_records_started
  ON rate_limit_records (window_started_at);

DELETE FROM execution_events
WHERE created_at < NOW() - INTERVAL '30 days';

DELETE FROM job_attempts
WHERE completed_at IS NOT NULL
  AND completed_at < NOW() - INTERVAL '30 days';

UPDATE jobs
SET retention_expires_at = COALESCE(completed_at, NOW()) + INTERVAL '30 days'
WHERE status IN ('completed', 'cancelled', 'dead')
  AND retention_expires_at IS NULL;

DELETE FROM jobs
WHERE retention_expires_at IS NOT NULL
  AND retention_expires_at < NOW();

DELETE FROM idempotency_records
WHERE expires_at < NOW();

DELETE FROM rate_limit_records
WHERE window_started_at < NOW() - INTERVAL '1 day';
