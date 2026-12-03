import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

vi.mock("server-only", () => ({}));

import { POST as createJobRoute } from "@/app/api/projects/job-queue/jobs/route";
import { POST as processJobRoute } from "@/app/api/projects/job-queue/process/route";
import {
  completeJob,
  dequeueNext,
  enqueue,
  failJob,
  getStats,
  listJobs,
  recoverStaleRunningJobs,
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

  await sql.unsafe(migrationSql);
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

  it("processes the next eligible job through the route handler", async () => {
    const queueId = await enqueue("simulate_work", { duration: 20 }, { priority: 1 });

    const response = await processJobRoute(
      new Request("http://localhost/api/projects/job-queue/process", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.processed).toBe(true);
    expect(body.jobId).toBe(queueId);
    expect(body.success).toBe(true);
  });
});
