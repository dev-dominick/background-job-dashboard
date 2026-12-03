import { NextResponse } from "next/server";
import { cancelJob } from "@/features/job-queue/server";
import { createApiErrorBody } from "@/lib/http/api-error";
import { authorizePrivilegedRequest } from "@/lib/security/privileged-request-auth";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  if (!(await authorizePrivilegedRequest(request)).ok) {
    return NextResponse.json(createApiErrorBody({ code: "UNAUTHORIZED", message: "Authentication required", requestId }), { status: 401 });
  }
  const { id } = await params;
  const body = await request.json().catch(() => ({})) as { reason?: unknown };
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 300) : "Cancelled by operator";
  const result = await cancelJob(id, reason);

  if (result === "not_found") {
    return NextResponse.json(createApiErrorBody({ code: "NOT_FOUND", message: "Job not found", requestId }), { status: 404 });
  }
  if (result === "invalid_state") {
    return NextResponse.json(createApiErrorBody({ code: "INVALID_STATE", message: "Terminal jobs cannot be cancelled", requestId }), { status: 409 });
  }
  return NextResponse.json({ success: true, id }, { headers: { "x-request-id": requestId, "cache-control": "no-store" } });
}
