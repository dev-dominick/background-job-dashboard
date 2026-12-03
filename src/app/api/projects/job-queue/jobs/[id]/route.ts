import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  isMissingJobsTableError,
  createJobQueueSchemaNotReadyResponse,
} from "@/features/job-queue/server";
import { createApiErrorBody } from "@/lib/http/api-error";
import { formatError, logError } from "@/lib/log";
import { UUID_RE } from "@/lib/utils/helpers";
import { authorizePrivilegedRequest } from "@/lib/security/privileged-request-auth";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(createApiErrorBody({ code: "INVALID_ID", message: "Invalid job ID", requestId }), { status: 400 });
  }

  const sql = getDb();
  const [job] = await sql`SELECT * FROM jobs WHERE id = ${id}`;
  if (!job) {
    return NextResponse.json(createApiErrorBody({ code: "NOT_FOUND", message: "Job not found", requestId }), { status: 404 });
  }
  const attempts = await sql`
    SELECT * FROM job_attempts WHERE job_id = ${id} ORDER BY started_at ASC
  `;
  const events = await sql`
    SELECT * FROM execution_events WHERE job_id = ${id} ORDER BY created_at ASC
  `;
  return NextResponse.json({
    job,
    attempts,
    events,
  }, { headers: { "cache-control": "no-store", "x-request-id": requestId } });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = request.headers.get("x-request-id") || crypto.randomUUID();
  const { id } = await params;

  const authz = await authorizePrivilegedRequest(request);
  if (!authz.ok) {
    return NextResponse.json(
      createApiErrorBody({
        code: "UNAUTHORIZED",
        message: "Authentication required",
        requestId,
      }),
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }

  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      createApiErrorBody({ code: "INVALID_ID", message: "Invalid job ID", requestId }),
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  try {
    const sql = getDb();
    const [existing] = await sql<{ status: string }[]>`
      SELECT status FROM jobs WHERE id = ${id}
    `;
    if (!existing) {
      return NextResponse.json(
        createApiErrorBody({ code: "NOT_FOUND", message: "Job not found", requestId }),
        { status: 404, headers: { "x-request-id": requestId } },
      );
    }
    if (!["completed", "failed", "dead"].includes(existing.status)) {
      return NextResponse.json(
        createApiErrorBody({
          code: "INVALID_STATE",
          message: "Only completed, failed, or dead jobs can be archived",
          requestId,
        }),
        { status: 409, headers: { "x-request-id": requestId } },
      );
    }

    const [deleted] = await sql<{ id: string }[]>`
      DELETE FROM jobs
      WHERE id = ${id}
        AND status IN ('completed', 'failed', 'dead')
      RETURNING id
    `;

    if (!deleted) {
      return NextResponse.json(
        createApiErrorBody({ code: "NOT_FOUND", message: "Job not found", requestId }),
        { status: 404, headers: { "x-request-id": requestId } },
      );
    }

    return NextResponse.json(
      { success: true, id: deleted.id },
      { headers: { "cache-control": "no-store", "x-request-id": requestId } },
    );
  } catch (err) {
    if (isMissingJobsTableError(err)) {
      return createJobQueueSchemaNotReadyResponse(requestId);
    }

    logError("job_queue.delete_failed", { requestId, id, error: formatError(err) });
    return NextResponse.json(
      createApiErrorBody({ code: "INTERNAL_ERROR", message: "Internal server error", requestId }),
      { status: 500, headers: { "x-request-id": requestId } },
    );
  }
}
