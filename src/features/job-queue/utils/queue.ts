import { getDb, type TxSql } from "@/lib/db";
import type { Job, JobStats, JobType, WorkerStatus } from "./types";
import { nextRunAt } from "./retry";

export class QueueLimitError extends Error {
  constructor(public readonly limit: number) {
    super(`Queue limit reached (${limit} active jobs)`);
    this.name = "QueueLimitError";
  }
}

export class IdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was already used with a different request");
    this.name = "IdempotencyConflictError";
  }
}

const MAX_ACTIVE_JOBS = 100;

export class RateLimitError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super("Too many requests");
    this.name = "RateLimitError";
  }
}

export async function consumeDurableRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds = 60,
): Promise<void> {
  const sql = getDb();
  const [window] = await sql`
    SELECT date_trunc('minute', NOW()) AS started_at
  `;
  const [record] = await sql`
    INSERT INTO rate_limit_records (key, window_started_at, count)
    VALUES (${key}, ${window.started_at}, 1)
    ON CONFLICT (key, window_started_at)
    DO UPDATE SET count = rate_limit_records.count + 1
    RETURNING count
  `;
  if (Number(record.count) > maxRequests) {
    throw new RateLimitError(windowSeconds);
  }
}

export async function enqueue(
  type: JobType,
  payload: Record<string, unknown> = {},
  opts: {
    priority?: number;
    maxAttempts?: number;
    scheduledAt?: Date;
    source?: string | null;
    idempotencyKey?: string;
    requestHash?: string;
    ownerKey?: string;
  } = {},
): Promise<string> {
  const sql = getDb();
  const {
    priority = 0,
    maxAttempts = 3,
    scheduledAt = new Date(),
    source = null,
    idempotencyKey,
    requestHash,
    ownerKey,
  } = opts;

  if (idempotencyKey) {
    const [existing] = await sql`
      SELECT job_id, request_hash
      FROM idempotency_records
      WHERE idempotency_key = ${idempotencyKey}
        AND expires_at > NOW()
    `;
    if (existing) {
      if (existing.request_hash !== (requestHash || "unknown")) {
        throw new IdempotencyConflictError();
      }
      const [job] = await sql`
        SELECT id FROM jobs WHERE id = ${existing.job_id}
      `;
      if (job) return job.id as string;
    }
  }

  return sql.begin(async (tx: TxSql) => {
    if (idempotencyKey) {
      const [existing] = await tx`
        SELECT job_id, request_hash
        FROM idempotency_records
        WHERE idempotency_key = ${idempotencyKey}
          AND expires_at > NOW()
        FOR UPDATE
      `;
      if (existing) {
        if (existing.request_hash !== (requestHash || "unknown")) {
          throw new IdempotencyConflictError();
        }
        return existing.job_id as string;
      }
    }

    const [active] = await tx`
      SELECT COUNT(*)::int AS count
      FROM jobs
      WHERE status IN ('pending', 'running', 'failed')
    `;
    if ((active?.count as number) >= MAX_ACTIVE_JOBS) {
      throw new QueueLimitError(MAX_ACTIVE_JOBS);
    }

    const [job] = await tx`
      INSERT INTO jobs (type, payload, priority, max_attempts, scheduled_at, source, owner_key)
      VALUES (${type}, ${tx.json(payload as Parameters<typeof tx.json>[0])}, ${priority}, ${maxAttempts}, ${scheduledAt}, ${source}, ${ownerKey || null})
      RETURNING id
    `;
    if (!job) throw new Error("INSERT failed to return job id");

    if (idempotencyKey) {
      await tx`
        INSERT INTO idempotency_records (idempotency_key, job_id, request_hash)
        VALUES (${idempotencyKey}, ${job.id}, ${requestHash || "unknown"})
      `;
    }

    return job.id as string;
  });
}
/**
 * Atomically dequeue the next eligible job using SELECT FOR UPDATE SKIP LOCKED.
 * Safe to call concurrently — two workers will never pick the same job.
 */
export async function dequeueNext(): Promise<Job | null> {
  const sql = getDb();

  const result = await sql.begin(async (tx: TxSql) => {
    const [job] = await tx`
      SELECT *
      FROM jobs
      WHERE status IN ('pending', 'failed')
        AND scheduled_at <= NOW()
      ORDER BY priority DESC, scheduled_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;

    if (!job) return null;

    await tx`
      UPDATE jobs
      SET status = 'running', started_at = NOW(), attempts = attempts + 1
      WHERE id = ${job.id}
    `;

    return job as Job;
  });

  return result ?? null;
}

export async function completeJob(id: string): Promise<void> {
  const sql = getDb();
  await sql`
    UPDATE jobs
    SET status = 'completed', completed_at = NOW(), retention_expires_at = NOW() + INTERVAL '30 days'
    WHERE id = ${id} AND status = 'running'
  `;
}

/**
 * Mark a job as failed. Schedules a retry if attempts < max_attempts, otherwise marks dead.
 * Returns true if the job will be retried.
 */
export async function failJob(id: string, error: string): Promise<boolean> {
  const sql = getDb();
  const [job] = await sql`
    SELECT attempts, max_attempts
    FROM jobs
    WHERE id = ${id} AND status = 'running'
  `;
  if (!job) return false;

  const willRetry = (job.attempts as number) < (job.max_attempts as number);
  if (willRetry) {
    const retryAt = nextRunAt(job.attempts as number);
    await sql`
      UPDATE jobs
      SET status = 'failed', error = ${error}, scheduled_at = ${retryAt}
      WHERE id = ${id}
    `;
  } else {
    await sql`
      UPDATE jobs
      SET status = 'dead', error = ${error}, completed_at = NOW(), retention_expires_at = NOW() + INTERVAL '30 days'
      WHERE id = ${id}
    `;
  }
  return willRetry;
}

export async function getStats(): Promise<JobStats> {
  const sql = getDb();
  const rows = await sql`
    SELECT status, COUNT(*)::int AS count
    FROM jobs
    WHERE source IS DISTINCT FROM 'e2e'
    GROUP BY status
  `;
  const stats: JobStats = { pending: 0, running: 0, completed: 0, failed: 0, dead: 0 };
  for (const row of rows) {
    const s = row.status as keyof JobStats;
    if (s in stats) stats[s] = row.count as number;
  }
  return stats;
}

export async function listJobs(limit = 50): Promise<Job[]> {
  const sql = getDb();
  const rows = await sql`
    SELECT *
    FROM jobs
    WHERE source IS DISTINCT FROM 'e2e'
    ORDER BY created_at DESC
    LIMIT ${limit}
  `;
  return rows as unknown as Job[];
}

export async function retryJob(id: string): Promise<"ok" | "not_found" | "invalid_state"> {
  const sql = getDb();
  const [existing] = await sql`SELECT id, status FROM jobs WHERE id = ${id}`;

  if (!existing) {
    return "not_found";
  }

  if (!(["failed", "dead"] as const).includes(existing.status as "failed" | "dead")) {
    return "invalid_state";
  }

  await sql`
    UPDATE jobs
    SET status = 'pending',
        attempts = 0,
        scheduled_at = NOW(),
        started_at = NULL,
        completed_at = NULL,
        error = NULL
    WHERE id = ${id}
  `;

  return "ok";
}

export async function recoverStaleRunningJobs(maxAgeMs = 60_000): Promise<number> {
  const sql = getDb();
  await sql`
    UPDATE job_attempts
    SET outcome = 'stale',
        completed_at = NOW(),
        error_category = 'internal',
        error_message = 'Recovered stale execution lease'
    WHERE outcome IS NULL
      AND job_id IN (
        SELECT id FROM jobs
        WHERE status = 'running'
          AND started_at IS NOT NULL
          AND started_at < NOW() - (${maxAgeMs} * INTERVAL '1 millisecond')
      )
  `;
  await sql`
    INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, message)
    SELECT ja.job_id, ja.worker_id, ja.id, 'lease_recovered', 'Recovered stale execution lease'
    FROM job_attempts ja
    JOIN jobs j ON j.id = ja.job_id
    WHERE ja.outcome = 'stale'
      AND ja.completed_at >= NOW() - (${maxAgeMs} * INTERVAL '1 millisecond')
      AND j.status = 'running'
      AND NOT EXISTS (
        SELECT 1 FROM execution_events ee
        WHERE ee.attempt_id = ja.id AND ee.event_type = 'lease_recovered'
      )
  `;
  const [updated] = await sql<{ count: number }[]>`
    WITH recovered AS (
      UPDATE jobs
      SET status = CASE
            WHEN attempts >= max_attempts THEN 'dead'
            ELSE 'failed'
          END,
          error = CASE
            WHEN COALESCE(error, '') = '' THEN 'Recovered stale processing lease'
            ELSE error
          END,
          started_at = NULL,
          scheduled_at = CASE
            WHEN attempts >= max_attempts THEN scheduled_at
            ELSE NOW() + (POWER(2, attempts) * 5 * INTERVAL '1 second')
          END,
          completed_at = CASE
            WHEN attempts >= max_attempts THEN NOW()
            ELSE completed_at
          END,
          owner_worker_id = NULL,
          lease_expires_at = NULL,
          lease_token = NULL
      WHERE status = 'running'
        AND started_at IS NOT NULL
        AND started_at < NOW() - (${maxAgeMs} * INTERVAL '1 millisecond')
      RETURNING id
    )
    SELECT COUNT(*)::int AS count FROM recovered
  `;

  return updated?.count ?? 0;
}

export async function heartbeatWorker(
  workerId: string,
  workerName: string,
  concurrency: number,
  activeExecutions: number,
): Promise<void> {
  const sql = getDb();
  await sql`
    INSERT INTO workers (
      id, name, status, concurrency, last_heartbeat_at, started_at, active_executions
    )
    VALUES (
      ${workerId}, ${workerName},
      ${activeExecutions > 0 ? "busy" : "idle"},
      ${concurrency}, NOW(), NOW(), ${activeExecutions}
    )
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      status = CASE WHEN EXCLUDED.active_executions > 0 THEN 'busy' ELSE 'idle' END,
      concurrency = EXCLUDED.concurrency,
      active_executions = EXCLUDED.active_executions,
      last_heartbeat_at = NOW(),
      stopped_at = NULL
  `;
}

export async function claimNextForWorker(workerId: string, leaseSeconds = 60): Promise<(Job & { attemptId: string }) | null> {
  const sql = getDb();

  return sql.begin(async (tx: TxSql) => {
    const [job] = await tx`
      SELECT *
      FROM jobs
      WHERE status IN ('pending', 'failed')
        AND scheduled_at <= NOW()
        AND cancellation_requested = FALSE
      ORDER BY priority DESC, scheduled_at ASC, created_at ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    if (!job) return null;

    await tx`
      UPDATE jobs
      SET status = 'running',
          owner_worker_id = ${workerId},
          lease_expires_at = NOW() + (${leaseSeconds} * INTERVAL '1 second'),
          started_at = NOW(),
          attempts = attempts + 1,
          updated_at = NOW()
      WHERE id = ${job.id}
    `;

    await tx`
      INSERT INTO workers (id, name, status, concurrency, last_heartbeat_at, started_at)
      VALUES (${workerId}, ${`test-${workerId.slice(0, 8)}`}, 'busy', 1, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET
        status = 'busy',
        last_heartbeat_at = NOW()
    `;

    const [attempt] = await tx`
      INSERT INTO job_attempts (job_id, worker_id, attempt_number)
      VALUES (${job.id}, ${workerId}, ${Number(job.attempts) + 1})
      RETURNING id
    `;

    await tx`
      INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, message)
      VALUES (${job.id}, ${workerId}, ${attempt.id}, 'claimed', 'Job claimed by standalone worker')
    `;

    return { ...(job as Job), attempts: Number(job.attempts) + 1, attemptId: attempt.id as string };
  });
}

export async function completeLeasedJob(
  jobId: string,
  workerId: string,
  attemptId: string,
  result: Record<string, unknown>,
): Promise<boolean> {
  const sql = getDb();
  return sql.begin(async (tx: TxSql) => {
    const [updated] = await tx`
      UPDATE jobs
      SET status = 'completed',
          completed_at = NOW(),
          lease_expires_at = NULL,
          owner_worker_id = NULL,
          error = NULL,
          updated_at = NOW()
      WHERE id = ${jobId}
        AND status = 'running'
        AND owner_worker_id = ${workerId}
      RETURNING id
    `;
    if (!updated) return false;

    await tx`
      UPDATE job_attempts
      SET outcome = 'completed',
          completed_at = NOW()
      WHERE id = ${attemptId} AND worker_id = ${workerId}
    `;
    await tx`
      UPDATE workers
      SET completed_count = completed_count + 1
      WHERE id = ${workerId}
    `;
    await tx`
      INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, metadata)
      VALUES (${jobId}, ${workerId}, ${attemptId}, 'completed', ${tx.json(result)})
    `;
    return true;
  });
}

export async function failLeasedJob(
  jobId: string,
  workerId: string,
  attemptId: string,
  errorCategory: "transient" | "validation" | "internal",
  errorMessage: string,
): Promise<"retry_scheduled" | "dead_lettered" | "lease_lost"> {
  const sql = getDb();
  return sql.begin(async (tx: TxSql) => {
    const [job] = await tx`
      SELECT attempts, max_attempts
      FROM jobs
      WHERE id = ${jobId}
        AND status = 'running'
        AND owner_worker_id = ${workerId}
      FOR UPDATE
    `;
    if (!job) return "lease_lost";

    const willRetry = Number(job.attempts) < Number(job.max_attempts);
    await tx`
      UPDATE jobs
      SET status = ${willRetry ? "failed" : "dead"},
          error = ${errorMessage},
          scheduled_at = CASE
            WHEN ${willRetry} THEN NOW() + (POWER(2, GREATEST(attempts - 1, 0)) * 5 * INTERVAL '1 second')
            ELSE scheduled_at
          END,
          completed_at = CASE WHEN ${willRetry} THEN completed_at ELSE NOW() END,
          lease_expires_at = NULL,
          owner_worker_id = NULL,
          updated_at = NOW()
      WHERE id = ${jobId}
        AND status = 'running'
        AND owner_worker_id = ${workerId}
    `;
    await tx`
      UPDATE job_attempts
      SET outcome = 'failed',
          error_category = ${errorCategory},
          error_message = ${errorMessage},
          completed_at = NOW()
      WHERE id = ${attemptId} AND worker_id = ${workerId}
    `;
    await tx`
      UPDATE workers SET failed_count = failed_count + 1 WHERE id = ${workerId}
    `;
    await tx`
      INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, message, metadata)
      VALUES (
        ${jobId}, ${workerId}, ${attemptId},
        ${willRetry ? "retry_scheduled" : "dead_lettered"},
        ${errorMessage},
        ${tx.json({ category: errorCategory })}
      )
    `;
    return willRetry ? "retry_scheduled" : "dead_lettered";
  });
}

export async function listWorkers(): Promise<WorkerStatus[]> {
  const sql = getDb();
  const staleThresholdSeconds = 15;
  const rows = await sql`
    SELECT *,
      CASE
        WHEN stopped_at IS NOT NULL THEN 'stopped'
        WHEN last_heartbeat_at IS NULL OR last_heartbeat_at < NOW() - (${staleThresholdSeconds} * INTERVAL '1 second') THEN 'stopped'
        ELSE status
      END AS derived_status
    FROM workers
    ORDER BY started_at DESC
  `;

  return rows.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    status: row.derived_status as WorkerStatus["status"],
    concurrency: Number(row.concurrency),
    lastHeartbeatAt: row.last_heartbeat_at ? new Date(row.last_heartbeat_at as string) : null,
    startedAt: new Date(row.started_at as string),
    stoppedAt: row.stopped_at ? new Date(row.stopped_at as string) : null,
    activeExecutions: Number(row.active_executions),
    completedCount: Number(row.completed_count),
    failedCount: Number(row.failed_count),
  }));
}

export async function cancelJob(id: string, reason = "Cancelled by operator"): Promise<"ok" | "not_found" | "invalid_state"> {
  const sql = getDb();
  return sql.begin(async (tx: TxSql) => {
    const [job] = await tx`
      SELECT id, status FROM jobs WHERE id = ${id} FOR UPDATE
    `;
    if (!job) return "not_found";
    if (job.status === "completed" || job.status === "dead") return "invalid_state";

    await tx`
      UPDATE jobs
      SET cancellation_requested = TRUE,
          cancellation_requested_at = NOW(),
          cancellation_reason = ${reason},
          status = CASE WHEN status = 'running' THEN status ELSE 'cancelled' END,
          completed_at = CASE WHEN status = 'running' THEN completed_at ELSE NOW() END,
          retention_expires_at = CASE WHEN status = 'running' THEN retention_expires_at ELSE NOW() + INTERVAL '30 days' END,
          updated_at = NOW()
      WHERE id = ${id}
    `;
    await tx`
      INSERT INTO execution_events (job_id, worker_id, event_type, message)
      VALUES (${id}, NULL, 'cancellation_requested', ${reason})
    `;
    return "ok";
  });
}

export async function replayDeadLetter(id: string): Promise<"ok" | "not_found" | "invalid_state" | "queue_full"> {
  const sql = getDb();
  return sql.begin(async (tx: TxSql) => {
    const [job] = await tx`
      SELECT id, type, payload, priority, max_attempts, source
      FROM jobs
      WHERE id = ${id}
      FOR UPDATE
    `;
    if (!job) return "not_found";

    const [status] = await tx`SELECT status FROM jobs WHERE id = ${id}`;
    if (status.status !== "dead") return "invalid_state";

    const [active] = await tx`
      SELECT COUNT(*)::int AS count
      FROM jobs
      WHERE status IN ('pending', 'running', 'failed')
    `;
    if (Number(active.count) >= MAX_ACTIVE_JOBS) return "queue_full";

    const [replay] = await tx`
      INSERT INTO jobs (
        type, payload, priority, max_attempts, scheduled_at, source, replay_of_job_id
      )
      VALUES (
        ${job.type}, ${tx.json(job.payload)}, ${job.priority}, ${job.max_attempts},
        NOW(), ${job.source}, ${id}
      )
      RETURNING id
    `;
    await tx`
      INSERT INTO execution_events (job_id, event_type, message)
      VALUES (${replay.id}, 'dead_letter_replayed', ${`Replay of ${id}`})
    `;
    return "ok";
  });
}
