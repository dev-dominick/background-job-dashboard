# Background Job Processing Dashboard

A standalone full-stack job queue demo built with Next.js, TypeScript, React, and PostgreSQL.

## Highlights

- Durable PostgreSQL-backed job queue
- Atomic dequeue with `FOR UPDATE SKIP LOCKED`
- Pending, running, completed, failed, and dead states
- Retry scheduling and attempt tracking
- Priority and scheduled execution
- Stale-running job recovery
- Create, process, retry, and delete APIs
- Server-Sent Events for live queue updates
- Structured validation and API errors
- Operational React dashboard with queue metrics

## Stack

Next.js 16, React 19, TypeScript, PostgreSQL, Tailwind CSS, Zod, Vitest, and Testing Library.

## Local setup

Requirements: PostgreSQL and pnpm.

1. Create a dedicated local database, for example: `createdb background_job_dashboard_dev`
2. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to a local PostgreSQL instance, for example `postgresql://dom@localhost:5432/background_job_dashboard_dev`.
3. Run migrations: `psql "$DATABASE_URL" -f db/migrations/001_job_queue.sql` and `psql "$DATABASE_URL" -f db/migrations/002_worker_runtime.sql`
4. Install dependencies: `pnpm install`
5. Start the application: `pnpm dev`
6. In a second terminal, start the standalone worker: `pnpm worker`

Use a disposable local database for development and testing. Do not point the app at the portfolio's operational database or any production database.

Open `http://localhost:3000`.
The browser is an observer; it does not claim or execute jobs. Closing it does not stop processing.

For full isolated validation, apply all migrations and run two workers:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_job_queue.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002_worker_runtime.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/003_job_lifecycle.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/004_retention_and_rate_limits.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/005_job_owner_visibility.sql
pnpm worker
pnpm worker
```

Run the quality suite with:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm e2e
pnpm build
```

## Validation

Run:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

## Architecture

Queue operations live in `src/features/job-queue`.

Jobs are persisted in PostgreSQL. Workers claim eligible jobs transactionally using `FOR UPDATE SKIP LOCKED`, which prevents concurrent workers from processing the same job.

Failed jobs are rescheduled while retry attempts remain. Jobs that exhaust their attempts transition to the dead state.

The API exposes queue lifecycle operations, while the dashboard provides visibility into state, attempts, processing, and aggregate queue metrics.

## Database
The standalone schema is in `db/migrations/001_job_queue.sql`.

## Independent deployment preparation

The prepared target is `jobs.dev-dominick.com` on loopback port `3111`.
The application requires a dedicated PostgreSQL database and least-privilege
application role. Public visitors may create only bounded simulation and mock
email jobs. No arbitrary shell commands or payload executor is exposed.

Deployment templates are under `deploy/` and are not active host configuration:

- `deploy/background-job-dashboard.service`
- `deploy/nginx.conf`
- `deploy/env.production.example`

Before activation, an operator must verify port 3111, DNS, Cloudflare ingress,
database role/schema access and the protected runtime environment.

### Operator commands

Build only after the approved release SHA is selected:

```bash
cd ~/Developer/background-job-dashboard
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
git rev-parse HEAD
```

The host release procedure must copy the full Next.js release into a
revision-specific directory and switch the active symlink atomically. Roll back
by switching the symlink to the previous retained release; do not drop or
rewrite queue data.
