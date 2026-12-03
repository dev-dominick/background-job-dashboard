import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { enqueue, isMissingJobsTableError, createJobQueueSchemaNotReadyResponse } from "@/features/job-queue/server";
import { createApiErrorBody } from "@/lib/http/api-error";

export async function POST(request: Request) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const sql = getDb();

  try {
    const windowStart = new Date();
    windowStart.setSeconds(0, 0);
    const [limit] = await sql`
      INSERT INTO rate_limit_records (key, window_started_at, count)
      VALUES ('curated-demo:global', ${windowStart}, 1)
      ON CONFLICT (key, window_started_at)
      DO UPDATE SET count = rate_limit_records.count + 1
      RETURNING count
    `;
    if (Number(limit.count) > 3) {
      return NextResponse.json(
        createApiErrorBody({ code: "RATE_LIMITED", message: "Demo launch limit reached for this minute", requestId }),
        { status: 429, headers: { "x-request-id": requestId } },
      );
    }
    const [active] = await sql`
      SELECT COUNT(*)::int AS count
      FROM jobs
      WHERE source = 'curated-demo'
        AND status IN ('pending', 'running', 'failed')
    `;
    if (Number(active?.count || 0) > 0) {
      return NextResponse.json(
        createApiErrorBody({ code: "DEMO_ALREADY_RUNNING", message: "A curated demo workload is already active", requestId }),
        { status: 409, headers: { "x-request-id": requestId } },
      );
    }

    const workloads = [
      ["simulate_work", { duration: 150, chaos: false }, 1],
      ["simulate_work", { duration: 220, chaos: false }, 5],
      ["send_email_mock", { to: "demo@example.com", subject: "Synthetic delivery" }, 3],
      ["simulate_work", { duration: 100, transientFailure: true }, 2],
      ["simulate_work", { duration: 150, permanentFailure: true }, 2],
    ] as const;

    const ids: string[] = [];
    for (const [type, payload, priority] of workloads) {
      ids.push(await enqueue(type, payload as Record<string, unknown>, {
        priority,
        maxAttempts: 3,
        source: "curated-demo",
      }));
    }

    return NextResponse.json(
      { success: true, ids, mode: "synthetic-curated-demo" },
      { status: 201, headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  } catch (err) {
    if (isMissingJobsTableError(err)) {
      return createJobQueueSchemaNotReadyResponse(requestId);
    }
    throw err;
  }
}
