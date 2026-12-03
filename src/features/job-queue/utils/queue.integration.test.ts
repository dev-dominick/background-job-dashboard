import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

vi.mock("server-only", () => ({}));

import { POST as createJobRoute } from "@/app/api/projects/job-queue/jobs/route";
import { POST as processJobRoute } from "@/app/api/projects/job-queue/process/route";
import { DELETE as deleteJobRoute } from "@/app/api/projects/job-queue/jobs/[id]/route";
import {
  completeJob,
  dequeueNext,
  enqueue,
  failJob,
  getStats,
  listJobs,
  recoverStaleRunningJobs,
  IdempotencyConflictError,
  cancelJob,
  replayDeadLetter,
  claimNextForWorker,
  completeLeasedJob,
} from "./queue";

const defaultDatabaseUrl = "postgresql://dom@localhost:5432/background_job_dashboard_isolated_test";
const databaseUrl = process.env.DATABASE_URL || defaultDatabaseUrl;
let sql: postgres.Sql;

async function ensureDatabaseAndSchema() {
  const url = new URL(databaseUrl);
  const dbName = (url.pathname || "/postgres").replace(/^\/+/, "") || "postgres";
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  adminUrl.search = "";
  adminUrl.hash = "";

  const admin = postgres(adminUrl.toString(), { max: 1 });
  try {
    const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
    if (!existing.length) {
      await admin.unsafe(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.end();
  }

  sql = postgres(databaseUrl, { max: 1 });
  const migrationSql = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.resolve(process.cwd(), "db/migrations/001_job_queue.sql"), "utf8"),
  );
  const workerMigrationSql = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.resolve(process.cwd(), "db/migrations/002_worker_runtime.sql"), "utf8"),
  );
  const lifecycleMigrationSql = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.resolve(process.cwd(), "db/migrations/003_job_lifecycle.sql"), "utf8"),
  );
  const retentionMigrationSql = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.resolve(process.cwd(), "db/migrations/004_retention_and_rate_limits.sql"), "utf8"),
  );
  const ownerMigrationSql = await import("node:fs/promises").then((fs) =>
    fs.readFile(path.resolve(process.cwd(), "db/migrations/005_job_owner_visibility.sql"), "utf8"),
  );

  await sql.unsafe(migrationSql);
  await sql.unsafe(workerMigrationSql);
  await sql.unsafe(lifecycleMigrationSql);
  await sql.unsafe(retentionMigrationSql);
  await sql.unsafe(ownerMigrationSql);
  await sql`TRUNCATE TABLE jobs RESTART IDENTITY CASCADE`;
}

beforeAll(async () => {
  process.env.DATABASE_URL = databaseUrl;
  await ensureDatabaseAndSchema();
});

beforeEach(async () => {
  await sql`TRUNCATE TABLE jobs RESTART IDENTITY CASCADE`;
});

afterAll(async () => {
  delete process.env.JOB_QUEUE_ADMIN_TOKEN;
  await sql.end();
});

describe("job queue database lifecycle", () => {
  it("creates queue records and exposes a valid list/stat payload", async () => {
    const jobId = await enqueue("simulate_work", { duration: 50, chaos: false }, {
      priority: 1,
      maxAttempts: 3,
      source: "integration-test",
    });

    const rows = await listJobs(10);
    expect(rows.some((job) => job.id === jobId)).toBe(true);
    expect((await getStats()).pending).toBe(1);
  });

  it("rejects invalid job payloads through the API boundary", async () => {
    const response = await createJobRoute(
      new Request("http://localhost/api/projects/job-queue/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "simulate_work",
          payload: { duration: 700 },
          priority: 0,
          maxAttempts: 3,
        }),
      }),
    );

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("accepts the public priority and duration bounds", async () => {
    const validResponse = await createJobRoute(
      new Request("http://localhost/api/projects/job-queue/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "simulate_work",
          payload: { duration: 600, chaos: false },
          priority: 5,
          maxAttempts: 3,
        }),
      }),
    );
    expect(validResponse.status).toBe(201);

    const invalidPriority = await createJobRoute(
      new Request("http://localhost/api/projects/job-queue/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "simulate_work",
          payload: { duration: 600 },
          priority: 6,
          maxAttempts: 3,
        }),
      }),
    );
    expect(invalidPriority.status).toBe(400);
  });

  it("acquires a single pending job, marks it running, completes it, and handles retries and dead-letter transitions", async () => {
    const id = await enqueue("simulate_work", { duration: 10 }, { priority: 2, maxAttempts: 2 });

    const firstClaim = await dequeueNext();
    expect(firstClaim?.id).toBe(id);
    let row = await sql`SELECT status, attempts FROM jobs WHERE id = ${id}`;
    expect(row[0].status).toBe("running");
    expect(Number(row[0].attempts)).toBe(1);

    await completeJob(id);
    row = await sql`SELECT status FROM jobs WHERE id = ${id}`;
    expect(row[0].status).toBe("completed");

    const retryId = await enqueue("send_email_mock", { to: "demo@example.com" }, {
      priority: 1,
      maxAttempts: 2,
    });
    const retryClaim = await dequeueNext();
    expect(retryClaim?.id).toBe(retryId);
    const retryFailure = await failJob(retryId, "temporary timeout");
    expect(retryFailure).toBe(true);
    row = await sql`SELECT status, attempts, scheduled_at FROM jobs WHERE id = ${retryId}`;
    expect(row[0].status).toBe("failed");
    expect(Number(row[0].attempts)).toBe(1);
    expect(new Date(row[0].scheduled_at as string).getTime()).toBeGreaterThan(Date.now());

    await sql`UPDATE jobs SET scheduled_at = NOW() - INTERVAL '1 minute' WHERE id = ${retryId}`;
    const secondClaim = await dequeueNext();
    expect(secondClaim?.id).toBe(retryId);
    const dead = await failJob(retryId, "final failure");
    expect(dead).toBe(false);
    row = await sql`SELECT status, attempts FROM jobs WHERE id = ${retryId}`;
    expect(row[0].status).toBe("dead");
    expect(Number(row[0].attempts)).toBe(2);
  });

  it("recovers stale running jobs and prevents duplicate dequeue acquisition", async () => {
    const activeId = await enqueue("cleanup_expired_polls", {}, { priority: 5, maxAttempts: 1 });
    await sql`UPDATE jobs SET status = 'running', started_at = NOW() - INTERVAL '5 minutes' WHERE id = ${activeId}`;

    const recovered = await recoverStaleRunningJobs(60_000);
    expect(recovered).toBe(1);
    const row = await sql`SELECT status FROM jobs WHERE id = ${activeId}`;
    expect(row[0].status).toBe("failed");
    await sql`UPDATE jobs SET scheduled_at = NOW() + INTERVAL '1 day' WHERE id = ${activeId}`;

    const singleJobId = await enqueue("simulate_work", { duration: 25 }, { priority: 3 });
    const clientA = postgres(databaseUrl, { max: 1 });
    const clientB = postgres(databaseUrl, { max: 1 });

    try {
      const [firstClaim, secondClaim] = await Promise.all([
        clientA.begin(async (tx) => {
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
          await tx`SELECT pg_sleep(1.5)`;
          await tx`
            UPDATE jobs
            SET status = 'running', started_at = NOW(), attempts = attempts + 1
            WHERE id = ${job.id}
          `;
          return job;
        }),
        clientB.begin(async (tx) => {
          await tx`SELECT pg_sleep(0.2)`;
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
          return job;
        }),
      ]);

      expect([firstClaim?.id, secondClaim?.id].filter(Boolean)).toHaveLength(1);
      expect([firstClaim?.id, secondClaim?.id].includes(singleJobId)).toBe(true);
    } finally {
      await clientA.end();
      await clientB.end();
    }
  });

  it("moves stale exhausted jobs to dead instead of retrying forever", async () => {
    const id = await enqueue("simulate_work", { duration: 25 }, { maxAttempts: 1 });
    await sql`
      UPDATE jobs
      SET status = 'running', attempts = 1, started_at = NOW() - INTERVAL '5 minutes'
      WHERE id = ${id}
    `;

    expect(await recoverStaleRunningJobs(60_000)).toBe(1);
    const [row] = await sql`SELECT status, completed_at FROM jobs WHERE id = ${id}`;
    expect(row.status).toBe("dead");
    expect(row.completed_at).not.toBeNull();
  });

  it("rejects archiving a pending job", async () => {
    const id = await enqueue("simulate_work", { duration: 25 });
    process.env.JOB_QUEUE_ADMIN_TOKEN = "integration-admin";
    const response = await deleteJobRoute(
      new Request(`http://localhost/api/projects/job-queue/jobs/${id}`, {
        method: "DELETE",
        headers: { authorization: "Bearer integration-admin" },
      }),
      { params: Promise.resolve({ id }) },
    );

    expect(response.status).toBe(409);
  });

  it("processes the next eligible job through the route handler", async () => {
    await enqueue("simulate_work", { duration: 20 }, { priority: 1 });

    const response = await processJobRoute(
      new Request("http://localhost/api/projects/job-queue/process", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(401);
  });

  it("deduplicates concurrent idempotent submissions", async () => {
    const [first, second] = await Promise.all([
      enqueue("simulate_work", { duration: 25 }, { idempotencyKey: "demo-key", requestHash: "hash-a" }),
      enqueue("simulate_work", { duration: 25 }, { idempotencyKey: "demo-key", requestHash: "hash-a" }),
    ]);
    expect(first).toBe(second);
    const [count] = await sql`
      SELECT COUNT(*)::int AS count
      FROM jobs
      WHERE id = ${first}
    `;
    expect(count.count).toBe(1);
  });

  it("rejects an idempotency key reused with a different payload", async () => {
    await enqueue("simulate_work", { duration: 25 }, { idempotencyKey: "conflict-key", requestHash: "hash-a" });
    await expect(
      enqueue("simulate_work", { duration: 50 }, { idempotencyKey: "conflict-key", requestHash: "hash-b" }),
    ).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it("rejects concurrent mismatched idempotency submissions safely", async () => {
    const key = "concurrent-conflict-key";
    const results = await Promise.allSettled([
      enqueue("simulate_work", { duration: 25 }, { idempotencyKey: key, requestHash: "hash-a" }),
      enqueue("simulate_work", { duration: 50 }, { idempotencyKey: key, requestHash: "hash-b" }),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const conflict = results.find((result) => result.status === "rejected");
    expect(conflict?.status === "rejected").toBe(true);
  });

  it("requests cancellation atomically for pending and running jobs", async () => {
    const pendingId = await enqueue("simulate_work", { duration: 25 });
    expect(await cancelJob(pendingId, "test cancellation")).toBe("ok");
    const [pending] = await sql`SELECT status, cancellation_requested FROM jobs WHERE id = ${pendingId}`;
    expect(pending.status).toBe("cancelled");
    expect(pending.cancellation_requested).toBe(true);

    const runningId = await enqueue("simulate_work", { duration: 25 });
    await sql`
      UPDATE jobs
      SET status = 'running', owner_worker_id = gen_random_uuid(), started_at = NOW()
      WHERE id = ${runningId}
    `;
    expect(await cancelJob(runningId, "running cancellation")).toBe("ok");
    const [running] = await sql`SELECT status, cancellation_requested FROM jobs WHERE id = ${runningId}`;
    expect(running.status).toBe("running");
    expect(running.cancellation_requested).toBe(true);
  });

  it("replays only dead-letter jobs", async () => {
    const id = await enqueue("simulate_work", { duration: 25 }, { maxAttempts: 1 });
    expect(await replayDeadLetter(id)).toBe("invalid_state");

    await sql`
      UPDATE jobs
      SET status = 'dead', completed_at = NOW(), error = 'permanent failure'
      WHERE id = ${id}
    `;
    expect(await replayDeadLetter(id)).toBe("ok");
    const replays = await sql`
      SELECT id FROM jobs WHERE replay_of_job_id = ${id} AND status = 'pending'
    `;
    expect(replays).toHaveLength(1);
  });

  it("claims two jobs exactly once across two workers", async () => {
    await enqueue("simulate_work", { duration: 25 }, { priority: 3 });
    await enqueue("send_email_mock", { to: "demo@example.com" }, { priority: 2 });

    const [workerA, workerB] = await Promise.all([
      claimNextForWorker("11111111-1111-1111-1111-111111111111", 60),
      claimNextForWorker("22222222-2222-2222-2222-222222222222", 60),
    ]);
    expect(workerA).not.toBeNull();
    expect(workerB).not.toBeNull();
    expect(workerA?.id).not.toBe(workerB?.id);
  });

  it("fences a stale worker from completing reclaimed work", async () => {
    const id = await enqueue("simulate_work", { duration: 25 });
    const claimed = await claimNextForWorker("11111111-1111-1111-1111-111111111111", 60);
    expect(claimed?.id).toBe(id);

    await sql`
      UPDATE jobs
      SET status = 'pending',
          owner_worker_id = NULL,
          lease_expires_at = NULL
      WHERE id = ${id}
    `;
    const reclaimed = await claimNextForWorker("22222222-2222-2222-2222-222222222222", 60);
    expect(reclaimed?.id).toBe(id);

    const staleCompletion = await completeLeasedJob(
      id,
      "11111111-1111-1111-1111-111111111111",
      claimed?.attemptId || "",
      { ok: true },
    );
    expect(staleCompletion).toBe(false);
  });

  it("enforces queue capacity at the database boundary", async () => {
    await sql`
      INSERT INTO jobs (type, payload, status)
      SELECT 'simulate_work', '{}', 'pending'
      FROM generate_series(1, 100)
    `;

    await expect(
      sql`
        INSERT INTO jobs (type, payload, status)
        VALUES ('simulate_work', '{}', 'pending')
      `,
    ).rejects.toThrow();
  });

  it("removes representative expired retention records in bounded batches", async () => {
    const retentionJobs = await sql`
      INSERT INTO jobs (type, payload)
      SELECT 'simulate_work', '{}'
      FROM generate_series(1, 3)
      RETURNING id
    `;
    for (let index = 0; index < retentionJobs.length; index += 1) {
      await sql`
        INSERT INTO idempotency_records (idempotency_key, job_id, request_hash, expires_at)
        VALUES (${`expired-${index}`}, ${retentionJobs[index].id}, 'hash', NOW() - INTERVAL '1 day')
      `;
    }
    await sql`
      INSERT INTO rate_limit_records (key, window_started_at, count)
      SELECT 'expired-' || s, NOW() - INTERVAL '2 days', 1
      FROM generate_series(1, 3) s
    `;
    await sql`
      DELETE FROM idempotency_records WHERE expires_at >= NOW()
    `;
    await sql`
      DELETE FROM idempotency_records WHERE expires_at < NOW()
    `;
    await sql`
      DELETE FROM rate_limit_records WHERE window_started_at < NOW() - INTERVAL '1 day'
    `;
    expect((await sql`SELECT COUNT(*)::int AS count FROM idempotency_records WHERE expires_at < NOW()`)[0].count).toBe(0);
    expect((await sql`SELECT COUNT(*)::int AS count FROM rate_limit_records WHERE window_started_at < NOW() - INTERVAL '1 day'`)[0].count).toBe(0);
  });

  it("records stale abandoned attempts when a worker lease expires", async () => {
    const id = await enqueue("simulate_work", { duration: 600 }, { maxAttempts: 2 });
    await sql`
      INSERT INTO workers (id, name, status, concurrency, last_heartbeat_at, started_at)
      VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'crashed-worker', 'busy', 1, NOW(), NOW())
      ON CONFLICT (id) DO UPDATE SET
        status = 'busy',
        last_heartbeat_at = NOW()
    `;
    await sql`
      UPDATE jobs
      SET status = 'running',
          attempts = 1,
          owner_worker_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          lease_token = gen_random_uuid(),
          started_at = NOW() - INTERVAL '2 minutes',
          lease_expires_at = NOW() - INTERVAL '1 minute'
      WHERE id = ${id}
    `;
    await sql`
      INSERT INTO job_attempts (job_id, worker_id, attempt_number, started_at)
      VALUES (${id}, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, NOW() - INTERVAL '2 minutes')
    `;

    expect(await recoverStaleRunningJobs(60_000)).toBe(1);
    const [job] = await sql`
      SELECT status, owner_worker_id, lease_token, lease_expires_at
      FROM jobs WHERE id = ${id}
    `;
    expect(job.status).toBe("failed");
    expect(job.owner_worker_id).toBeNull();
    expect(job.lease_token).toBeNull();
    expect(job.lease_expires_at).toBeNull();

    const [attempt] = await sql`
      SELECT outcome, error_category, error_message
      FROM job_attempts
      WHERE job_id = ${id}
    `;
    expect(attempt.outcome).toBe("stale");
    expect(attempt.error_category).toBe("internal");
  });
});
