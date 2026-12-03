# RC1 Release Candidate Checklist

## Root cause analysis

- The app was failing because the local runtime was not using an initialized PostgreSQL database.
- The repository's `.env.local` was configured for a Vercel/Neon environment rather than a disposable local development database.
- When the `jobs` table was absent, the queue route returned `SCHEMA_NOT_READY` with a stale migration path (`db/migrations/011_job_queue.sql`), which did not match the actual schema file (`db/migrations/001_job_queue.sql`).
- After creating a dedicated local database and applying the migration, the queue APIs functioned normally.

## Mandatory RC1 requirements

- [x] PostgreSQL connectivity verified against a dedicated local dev/test database
- [x] Queue schema created and migration applied successfully
- [x] `GET /api/projects/job-queue/jobs` returns queue state without crashing
- [x] `POST /api/projects/job-queue/jobs` accepts valid supported job payloads
- [x] Invalid payloads are rejected with a validation error
- [x] `POST /api/projects/job-queue/process` acquires, processes, and completes jobs
- [x] Retry and dead-letter handling verified with real DB state transitions
- [x] Stale-running job recovery verified
- [x] Concurrent dequeue protection verified with real transactions
- [x] Public-demo safety controls remain limited to supported job types and validated payloads
- [x] Local lint, typecheck, unit tests, and DB-backed integration tests pass in the supported runtime

## Files modified

- `src/features/job-queue/utils/errors.ts`
- `README.md`
- `src/features/job-queue/utils/queue.integration.test.ts`

## Remaining release blockers

- UI polish and hierarchy refinement are still required before the dashboard is visually ready for public approval.
- The app must still be deployed behind a verified host and systemd/reverse-proxy configuration before any portfolio integration.
- Production and operational databases must remain isolated from the demo database.

## Stop condition

This RC1 milestone is complete only after database-backed lifecycle tests pass in a disposable local database. No commit, push, or deployment is performed during this phase.
