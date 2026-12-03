import postgres from "postgres";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required");
}

const sql = postgres(databaseUrl, {
  ssl: process.env.DB_SSL_REQUIRE?.trim().toLowerCase() === "true" ? "require" : false,
  max: 5,
  idle_timeout: 20,
  connect_timeout: 10,
});

const workerId = process.env.WORKER_ID?.trim() || randomUUID();
const workerName = process.env.WORKER_NAME?.trim() || `worker-${process.pid}`;
const concurrency = Math.min(32, Math.max(1, Number(process.env.WORKER_CONCURRENCY || 2)));
const leaseSeconds = Math.min(300, Math.max(30, Number(process.env.WORKER_LEASE_SECONDS || 60)));
const pollMs = Math.min(10_000, Math.max(250, Number(process.env.WORKER_POLL_MS || 1000)));
const draining = new Set();
let shutdownRequested = false;

function classifyError(error) {
  const message = String(error?.message || error || "Unknown execution error");
  const normalized = message.toLowerCase();
  if (normalized.includes("timeout") || normalized.includes("temporary")) return "transient";
  if (normalized.includes("invalid") || normalized.includes("validation")) return "validation";
  return "internal";
}

async function registerWorker() {
  await sql`
    INSERT INTO workers (id, name, status, concurrency, last_heartbeat_at, started_at)
    VALUES (${workerId}, ${workerName}, 'idle', ${concurrency}, NOW(), NOW())
    ON CONFLICT (id) DO UPDATE SET
      name = EXCLUDED.name,
      status = 'idle',
      concurrency = EXCLUDED.concurrency,
      stopped_at = NULL,
      last_heartbeat_at = NOW()
  `;
}

async function heartbeat() {
  await sql`
    UPDATE workers
    SET last_heartbeat_at = NOW(),
        status = CASE WHEN active_executions > 0 THEN 'busy' ELSE 'idle' END,
        active_executions = ${draining.size}
    WHERE id = ${workerId}
  `;
}

async function claimJob() {
  return sql.begin(async (tx) => {
    const leaseToken = randomUUID();
    const [job] = await tx`
      SELECT j.*
      FROM jobs j
      WHERE j.status IN ('pending', 'failed')
        AND j.scheduled_at <= NOW()
        AND j.cancellation_requested = FALSE
      ORDER BY j.priority DESC, j.scheduled_at ASC, j.created_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    `;
    if (!job) return null;

    await tx`
      UPDATE jobs
      SET status = 'running',
          owner_worker_id = ${workerId},
          lease_token = ${leaseToken},
          lease_expires_at = NOW() + (${leaseSeconds} * INTERVAL '1 second'),
          started_at = NOW(),
          attempts = attempts + 1,
          updated_at = NOW()
      WHERE id = ${job.id}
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

    return { ...job, attempts: Number(job.attempts) + 1, attemptId: attempt.id, leaseToken };
  });
}

async function executeJob(job) {
  const timeoutMs = Math.min(60000, Math.max(100, Number(job.execution_timeout_ms || 60000)));
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Temporary execution timeout")), timeoutMs);
  });
  const execution = (async () => {
    switch (job.type) {
    case "simulate_work": {
      const duration = Math.min(600, Math.max(1, Number(job.payload?.duration ?? 600)));
      await new Promise((resolve) => setTimeout(resolve, duration));
      if (job.payload?.permanentFailure) {
        throw new Error("Validation: controlled permanent failure");
      }
      if (job.payload?.transientFailure && Number(job.attempts) === 1) {
        throw new Error("Temporary controlled failure");
      }
      if (job.payload?.chaos && Math.random() < 0.5) {
        throw new Error("Temporary chaos failure");
      }
      return { simulatedDurationMs: duration };
    }
    case "send_email_mock": {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return { delivered: false, mode: "mock", to: job.payload?.to || "demo@example.com" };
    }
    case "cleanup_expired_polls":
      return { cleanup: "maintenance jobs require privileged worker support" };
    default:
      throw new Error(`Validation: unsupported job type ${job.type}`);
    }
  })();
  try {
    return await Promise.race([execution, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function completeJob(job, attemptId, result, startedAt) {
  await sql.begin(async (tx) => {
    const [updated] = await tx`
      UPDATE jobs
      SET status = CASE WHEN cancellation_requested THEN 'cancelled' ELSE 'completed' END,
          completed_at = CASE WHEN cancellation_requested THEN NOW() ELSE NOW() END,
          retention_expires_at = NOW() + INTERVAL '30 days',
          lease_expires_at = NULL,
          owner_worker_id = NULL,
          lease_token = NULL,
          error = NULL,
          updated_at = NOW()
      WHERE id = ${job.id}
        AND status = 'running'
        AND owner_worker_id = ${workerId}
        AND lease_token = ${job.leaseToken}
      RETURNING id
    `;
    if (!updated) return;
    await tx`
      UPDATE job_attempts
      SET outcome = 'completed',
          completed_at = NOW(),
          duration_ms = ${Date.now() - startedAt}
      WHERE id = ${attemptId}
    `;
    await tx`
      UPDATE workers SET completed_count = completed_count + 1 WHERE id = ${workerId}
    `;
    await tx`
      INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, metadata)
      VALUES (${job.id}, ${workerId}, ${attemptId}, 'completed', ${tx.json(result)})
    `;
  });
}

async function failJob(job, attemptId, error, startedAt) {
  const category = classifyError(error);
  const message = String(error?.message || error);
  const willRetry = Number(job.attempts) < Number(job.max_attempts);

  await sql.begin(async (tx) => {
    const [updated] = await tx`
      UPDATE jobs
      SET status = ${willRetry ? "failed" : "dead"},
          error = ${message},
          scheduled_at = CASE
            WHEN ${willRetry} THEN NOW() + (POWER(2, GREATEST(attempts - 1, 0)) * 5 * INTERVAL '1 second')
            ELSE scheduled_at
          END,
          completed_at = CASE WHEN ${willRetry} THEN completed_at ELSE NOW() END,
          retention_expires_at = CASE WHEN ${willRetry} THEN retention_expires_at ELSE NOW() + INTERVAL '30 days' END,
          lease_expires_at = NULL,
          owner_worker_id = NULL,
          lease_token = NULL,
          updated_at = NOW()
      WHERE id = ${job.id}
        AND status = 'running'
        AND owner_worker_id = ${workerId}
        AND lease_token = ${job.leaseToken}
      RETURNING id
    `;
    if (!updated) return;

    await tx`
      UPDATE job_attempts
      SET outcome = CASE
            WHEN ${message.toLowerCase().includes("timeout")} THEN 'timed_out'
            ELSE 'failed'
          END,
          error_category = ${category},
          error_message = ${message},
          completed_at = NOW(),
          duration_ms = ${Date.now() - startedAt}
      WHERE id = ${attemptId}
    `;
    await tx`
      UPDATE workers SET failed_count = failed_count + 1 WHERE id = ${workerId}
    `;
    await tx`
      INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, message, metadata)
      VALUES (${job.id}, ${workerId}, ${attemptId}, ${willRetry ? "retry_scheduled" : "dead_lettered"}, ${message}, ${tx.json({ category })})
    `;
  });
}

async function runJob(job) {
  draining.add(job.id);
  await heartbeat();
  const startedAt = Date.now();
  try {
    const result = await executeJob(job);
    await completeJob(job, job.attemptId, result, startedAt);
  } catch (error) {
    await failJob(job, job.attemptId, error, startedAt);
  } finally {
    draining.delete(job.id);
  }
}

async function recoverStaleJobs() {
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
          AND lease_expires_at IS NOT NULL
          AND lease_expires_at < NOW()
      )
  `;
  await sql`
    INSERT INTO execution_events (job_id, worker_id, attempt_id, event_type, message)
    SELECT ja.job_id, ja.worker_id, ja.id, 'lease_recovered', 'Recovered stale execution lease'
    FROM job_attempts ja
    JOIN jobs j ON j.id = ja.job_id
    WHERE ja.outcome = 'stale'
      AND ja.completed_at >= NOW() - INTERVAL '1 minute'
      AND j.status = 'running'
      AND NOT EXISTS (
        SELECT 1 FROM execution_events ee
        WHERE ee.attempt_id = ja.id AND ee.event_type = 'lease_recovered'
      )
  `;
  await sql`
    UPDATE jobs
    SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'failed' END,
        scheduled_at = CASE
          WHEN attempts >= max_attempts THEN scheduled_at
          ELSE NOW() + (POWER(2, GREATEST(attempts - 1, 0)) * 5 * INTERVAL '1 second')
        END,
        completed_at = CASE WHEN attempts >= max_attempts THEN NOW() ELSE completed_at END,
        owner_worker_id = NULL,
        lease_expires_at = NULL,
        lease_token = NULL,
        error = COALESCE(NULLIF(error, ''), 'Recovered stale execution lease'),
        updated_at = NOW()
    WHERE status = 'running'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < NOW()
  `;
}

async function shutdown() {
  shutdownRequested = true;
  await sql`
    UPDATE workers
    SET status = 'draining', stopped_at = NOW()
    WHERE id = ${workerId}
  `;
  const deadline = Date.now() + 15_000;
  while (draining.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await sql`
    UPDATE workers
    SET status = 'stopped', stopped_at = NOW(), last_heartbeat_at = NOW()
    WHERE id = ${workerId}
  `;
  await sql.end();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await registerWorker();
console.log(JSON.stringify({ event: "worker.started", workerId, workerName, concurrency }));

const heartbeatTimer = setInterval(() => {
  void heartbeat().catch((error) => console.error(JSON.stringify({ event: "worker.heartbeat_failed", error: String(error) })));
}, 5000);

while (!shutdownRequested) {
  await recoverStaleJobs();
  const capacity = concurrency - draining.size;
  let processed = false;
  for (let i = 0; i < capacity; i += 1) {
    const job = await claimJob();
    if (!job) break;
    processed = true;
    void runJob(job);
  }
  await heartbeat();
  if (!processed) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

clearInterval(heartbeatTimer);
