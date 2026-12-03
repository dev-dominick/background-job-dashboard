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

    if (!database || !schema.ready) {
      return NextResponse.json(
        { status: "not_ready", database: false, jobsSchema: false },
        { status: 503, headers: { "cache-control": "no-store" } },
      );
    }

    return NextResponse.json(
      { status: "ready", database: true, jobsSchema: true },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { status: "not_ready", database: false, jobsSchema: false },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
