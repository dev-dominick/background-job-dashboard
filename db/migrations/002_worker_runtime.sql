ALTER TABLE jobs
  ADD COLUMN IF NOT EXISTS owner_worker_id UUID,
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS execution_timeout_ms INTEGER NOT NULL DEFAULT 60000,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_jobs_idempotency_key
  ON jobs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_jobs_running_leases
  ON jobs (lease_expires_at)
  WHERE status = 'running';

CREATE INDEX IF NOT EXISTS idx_jobs_status_priority_scheduled
  ON jobs (status, priority DESC, scheduled_at ASC);

CREATE TABLE IF NOT EXISTS workers (
  id                 UUID PRIMARY KEY,
  name               TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'idle'
                     CHECK (status IN ('idle', 'busy', 'draining', 'stopped')),
  concurrency        SMALLINT NOT NULL DEFAULT 1 CHECK (concurrency BETWEEN 1 AND 32),
  last_heartbeat_at  TIMESTAMPTZ,
  started_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  stopped_at         TIMESTAMPTZ,
  active_executions  SMALLINT NOT NULL DEFAULT 0,
  completed_count    BIGINT NOT NULL DEFAULT 0,
  failed_count       BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS job_attempts (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id             UUID NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  worker_id          UUID REFERENCES workers(id) ON DELETE SET NULL,
  attempt_number     SMALLINT NOT NULL CHECK (attempt_number > 0),
  started_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at       TIMESTAMPTZ,
  outcome            TEXT CHECK (outcome IN ('completed', 'failed', 'timed_out', 'cancelled', 'stale')),
  error_category     TEXT,
  error_message      TEXT,
  duration_ms        INTEGER
);

CREATE INDEX IF NOT EXISTS idx_job_attempts_job_started
  ON job_attempts (job_id, started_at DESC);

CREATE TABLE IF NOT EXISTS execution_events (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id             UUID REFERENCES jobs(id) ON DELETE CASCADE,
  worker_id          UUID REFERENCES workers(id) ON DELETE SET NULL,
  attempt_id         UUID REFERENCES job_attempts(id) ON DELETE CASCADE,
  event_type         TEXT NOT NULL,
  message            TEXT,
  metadata           JSONB NOT NULL DEFAULT '{}',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_execution_events_created
  ON execution_events (created_at DESC);
