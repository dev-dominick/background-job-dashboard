# RC3 Release Acceptance

Release revision: `3fb33c6` + closeout fixes committed in the final closeout revision.

## Worker crash evidence

An isolated PostgreSQL database and two independent worker processes were used.

- Crash method: `SIGKILL` on worker A while it owned a running job
- Worker lease: 30 seconds
- Lease expiration to stale recovery: approximately 30.12 seconds
- Lease expiration to survivor reclaim: approximately 35.3 seconds
- Job completion after survivor reclaim: approximately 35.8 seconds
- Abandoned attempt: `outcome=stale`, `error_category=internal`
- Recovered attempt: second attempt completed under the surviving worker
- Stale worker result: fenced by owner worker ID and lease token
- Graceful shutdown: `SIGTERM` completed with worker status `stopped`
- Restart: same worker UUID re-registered and returned to `idle`

The worker uses at-least-once execution semantics. A job can execute more than once after lease loss.

## Migration evidence

Clean installation and previous-schema upgrade succeeded for migrations 001 through 005.

| Migration | SHA-256 |
|---|---|
| 001_job_queue.sql | cb4d2039a630a02bacd4ebe95a60077a9cd6f1484bd8f4a65c3fb547d2149802 |
| 002_worker_runtime.sql | 26d15c9f39c90e4345ca2fa3161bba4e8eb002bf3824c66516ab63ab0d17de57 |
| 003_job_lifecycle.sql | 9f19623e47bc10058b77c3e8dda1b13e5010238025cc61a8d7cde982e5339dc |
| 004_retention_and_rate_limits.sql | 7d0b98422a2964b918d429b48ee92cc499269c910134665c07509e2c23882d65 |
| 005_job_owner_visibility.sql | df68deba550c8c60644bb2009651786b877fac6a464f5ac263780b4139c4cb9a |

Migration history was not rewritten. Migration 003 and 004 were forward-only; 005 is a forward-only owner visibility column addition.

Runtime credentials need DML access to `jobs`, `workers`, `job_attempts`, `execution_events`, `idempotency_records`, and `rate_limit_records`. Migration authority additionally needs DDL, extension, trigger, function, and index privileges.

## Security acceptance

Observed results:

- Anonymous cancel: HTTP 401
- Anonymous replay: HTTP 401
- 101st active job: rejected by PostgreSQL `QUEUE_FULL`
- Matching idempotency submissions: both returned the same job ID
- Mismatched idempotency payload: HTTP 409
- 40 concurrent submissions: 26 HTTP 201 and 14 HTTP 429
- Oversized JSON body: HTTP 413
- Execution timeout: two `timed_out` attempts, then dead-letter state
- Public jobs response: no payload or owner-key fields
- Retention script: completed successfully against isolated PostgreSQL
- Event stream: bounded 50-second stream and 2-second reconciliation interval

Administrative mutation routes require `JOB_QUEUE_ADMIN_TOKEN` and a Bearer authorization header. There is no default public administrative credential.

## Release commands

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm e2e
pnpm build
```

The application remains available at `http://127.0.0.1:3002`.
