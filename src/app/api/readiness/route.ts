import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET() {
  try {
    const sql = getDb();
    const [database] = await sql`SELECT 1 AS ready`;
    const [schema] = await sql`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'jobs'
      ) AS ready
    `;
    const [workerSchema] = await sql`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'workers'
      ) AS ready
    `;

    if (!database || !schema.ready || !workerSchema.ready) {
      return NextResponse.json(
        { status: "not_ready", database: false, jobsSchema: false, workerSchema: false },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }

    const [activeWorker] = await sql`
      SELECT EXISTS (
        SELECT 1 FROM workers
        WHERE stopped_at IS NULL
          AND last_heartbeat_at >= NOW() - INTERVAL '15 seconds'
      ) AS ready
    `;

    return NextResponse.json(
      {
        status: activeWorker.ready ? "ready" : "degraded",
        database: true,
        jobsSchema: true,
        workerSchema: true,
        workersAvailable: activeWorker.ready,
      },
      { status: activeWorker.ready ? 200 : 503, headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "not_ready", database: false, jobsSchema: false, workerSchema: false, workersAvailable: false },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
