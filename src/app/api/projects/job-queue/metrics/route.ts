import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET(request: Request) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const sql = getDb();

  const [depth] = await sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'pending')::int AS queued,
      COUNT(*) FILTER (WHERE status = 'running')::int AS running,
      COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
      COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
      COUNT(*) FILTER (WHERE status = 'dead')::int AS dead,
      COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled
    FROM jobs
  `;

  const [latency] = await sql`
    SELECT
      AVG(EXTRACT(EPOCH FROM (started_at - created_at)) * 1000)::int AS avg_queue_wait_ms,
      AVG(EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000)::int AS avg_execution_ms
    FROM jobs
    WHERE started_at IS NOT NULL
      AND created_at >= NOW() - INTERVAL '24 hours'
  `;

  const [throughput] = await sql`
    SELECT COUNT(*)::int AS completed_last_hour
    FROM jobs
    WHERE status = 'completed'
      AND completed_at >= NOW() - INTERVAL '1 hour'
  `;

  const [retries] = await sql`
    SELECT COUNT(*)::int AS retry_events
    FROM execution_events
    WHERE event_type = 'retry_scheduled'
      AND created_at >= NOW() - INTERVAL '24 hours'
  `;

  return NextResponse.json({
    queueDepth: depth.queued,
    running: depth.running,
    completed: depth.completed,
    failed: depth.failed,
    dead: depth.dead,
    cancelled: depth.cancelled,
    activeWindow: "24h",
    throughputLastHour: throughput.completed_last_hour,
    retryEvents24h: retries.retry_events,
    averageQueueWaitMs: Number(latency.avg_queue_wait_ms || 0),
    averageExecutionMs: Number(latency.avg_execution_ms || 0),
  }, { headers: { "cache-control": "no-store", "x-request-id": requestId } });
}
