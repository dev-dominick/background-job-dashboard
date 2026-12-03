import { NextResponse } from "next/server";
import { replayDeadLetter } from "@/features/job-queue/server";
import { createApiErrorBody } from "@/lib/http/api-error";
import { authorizePrivilegedRequest } from "@/lib/security/privileged-request-auth";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  if (!(await authorizePrivilegedRequest(request)).ok) {
    return NextResponse.json(createApiErrorBody({ code: "UNAUTHORIZED", message: "Authentication required", requestId }), { status: 401 });
  }
  const { id } = await params;
  const result = await replayDeadLetter(id);

  if (result === "not_found") {
    return NextResponse.json(createApiErrorBody({ code: "NOT_FOUND", message: "Job not found", requestId }), { status: 404 });
  }
  if (result === "invalid_state") {
    return NextResponse.json(createApiErrorBody({ code: "INVALID_STATE", message: "Only dead-letter jobs can be replayed", requestId }), { status: 409 });
  }
  if (result === "queue_full") {
    return NextResponse.json(createApiErrorBody({ code: "QUEUE_FULL", message: "Queue capacity reached", requestId }), { status: 429 });
  }
  return NextResponse.json({ success: true, replayOf: id }, { headers: { "x-request-id": requestId, "cache-control": "no-store" } });
}
