import { NextRequest, NextResponse } from "next/server";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

const policies = [
  { pattern: /^\/api\/projects\/job-queue\/jobs$/, max: 30, windowMs: 60_000, methods: new Set(["POST"]) },
  { pattern: /^\/api\/projects\/job-queue\/process$/, max: 120, windowMs: 60_000, methods: new Set(["POST"]) },
  { pattern: /^\/api\/projects\/job-queue\/jobs\/[^/]+\/retry$/, max: 30, windowMs: 60_000, methods: new Set(["POST"]) },
  { pattern: /^\/api\/projects\/job-queue\/jobs\/[^/]+$/, max: 30, windowMs: 60_000, methods: new Set(["DELETE"]) },
  { pattern: /^\/api\/projects\/job-queue\/demo$/, max: 3, windowMs: 60_000, methods: new Set(["POST"]) },
  { pattern: /^\/api\/projects\/job-queue\/jobs\/[^/]+\/cancel$/, max: 30, windowMs: 60_000, methods: new Set(["POST"]) },
  { pattern: /^\/api\/projects\/job-queue\/jobs\/[^/]+\/replay$/, max: 30, windowMs: 60_000, methods: new Set(["POST"]) },
] as const;

export function proxy(request: NextRequest) {
  const policy = policies.find(
    (candidate) =>
      candidate.methods.has(request.method) && candidate.pattern.test(request.nextUrl.pathname),
  );
  if (!policy) return NextResponse.next();

  const key = `local-shared:${request.nextUrl.pathname}`;
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + policy.windowMs });
  } else {
    bucket.count += 1;
    if (bucket.count > policy.max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      return NextResponse.json(
        {
          error: {
            code: "RATE_LIMITED",
            message: "Too many requests. Please retry shortly.",
          },
        },
        {
          status: 429,
          headers: {
            "retry-after": String(retryAfterSeconds),
            "cache-control": "no-store",
          },
        },
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: "/api/projects/job-queue/:path*",
};
