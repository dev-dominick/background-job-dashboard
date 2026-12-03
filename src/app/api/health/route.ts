import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json(
    { status: "ok", service: "background-job-dashboard" },
    { headers: { "cache-control": "no-store" } },
  );
}
