import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET(request: Request) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const sql = getDb();
  const limitParam = new URL(request.url).searchParams.get("limit");
  const limit = Math.min(200, Math.max(1, Number(limitParam || 50)));
  const rows = await sql`
    SELECT id, job_id, worker_id, attempt_id, event_type, message, metadata, created_at
    FROM execution_events
    ORDER BY created_at DESC
    LIMIT ${limit}
  `;
  return NextResponse.json(
    { events: rows.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      workerId: row.worker_id,
      attemptId: row.attempt_id,
      eventType: row.event_type,
      message: row.message,
      metadata: row.metadata,
      createdAt: row.created_at,
    })) },
    { headers: { "cache-control": "no-store", "x-request-id": requestId } },
  );
}
