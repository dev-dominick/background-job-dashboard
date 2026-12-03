# RC3 White-node Deployment Procedure

This procedure prepares a release but does not activate it.

## Target

- Host: White-node
- Web origin: `127.0.0.1:3111`
- Public hostname: `jobs.dev-dominick.com`
- Database: dedicated PostgreSQL database
- Migration role: separate migration-authority role
- Runtime role: least-privilege application role
- Web service: `background-job-dashboard.service`
- Worker services: `background-job-dashboard-worker-a.service`, `background-job-dashboard-worker-b.service`
- Retention timer: `background-job-dashboard-retention.timer`

## Build and stage

Select and verify one release SHA before staging:

```bash
cd /srv/src/background-job-dashboard
git rev-parse HEAD
git status --porcelain
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
sha256sum db/migrations/*.sql
```

Copy the prepared release to a revision directory and switch `current` only after migration and smoke verification.

```bash
install -d /home/dominick/deployments/background-job-dashboard/releases/<SHA>
rsync -a --delete . /home/dominick/deployments/background-job-dashboard/releases/<SHA>/
ln -sfn /home/dominick/deployments/background-job-dashboard/releases/<SHA> /home/dominick/deployments/background-job-dashboard/current.next
```

## Database migration

Run as migration authority, never as the application role:

```bash
export DATABASE_URL='postgresql://migration_authority:<password>@127.0.0.1:5432/background_jobs'
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/001_job_queue.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/002_worker_runtime.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/003_job_lifecycle.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/004_retention_and_rate_limits.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/005_job_owner_visibility.sql
```

Verify:

```bash
psql "$DATABASE_URL" -c 'SELECT to_regclass('\"'\"'public.jobs'\"'\"'), to_regclass('\"'\"'public.workers'\"'\"'), to_regclass('\"'\"'public.rate_limit_records'\"'\"')'
```

## Runtime credentials

Install `/home/dominick/deployments/background-job-dashboard/shared/runtime.env` protected by `dominick:dominick` ownership and `0600` permissions. It must include only the runtime database URL and worker settings:

```bash
DATABASE_URL=postgresql://background_jobs_app:<password>@127.0.0.1:5432/background_jobs
DB_SSL_REQUIRE=false
PORT=3111
HOSTNAME=127.0.0.1
WORKER_CONCURRENCY=2
WORKER_LEASE_SECONDS=60
WORKER_POLL_MS=1000
```

The runtime role needs DML access and sequence/extension usage already provisioned by migration authority. It must not own migration DDL privileges.

## Services

Copy service artifacts to systemd:

```bash
sudo install -m 0644 deploy/background-job-dashboard.service /etc/systemd/system/
sudo install -m 0644 deploy/background-job-dashboard-worker-a.service /etc/systemd/system/
sudo install -m 0644 deploy/background-job-dashboard-worker-b.service /etc/systemd/system/
sudo install -m 0644 deploy/background-job-dashboard-retention.service /etc/systemd/system/
sudo install -m 0644 deploy/background-job-dashboard-retention.timer /etc/systemd/system/
sudo systemctl daemon-reload
```

Verify worker B by copying the worker unit with `WORKER_NAME=worker-b` and `WORKER_ID=<fixed UUID>` only after generating the release-specific UUID outside the application.

Enable only after approval:

```bash
sudo systemctl enable --now background-job-dashboard.service
sudo systemctl enable --now background-job-dashboard-worker-a.service
sudo systemctl enable --now background-job-dashboard-worker-b.service
sudo systemctl enable --now background-job-dashboard-retention.timer
```

## Health verification

```bash
curl --fail --silent --show-error http://127.0.0.1:3111/api/health
curl --fail --silent --show-error http://127.0.0.1:3111/api/readiness
curl --fail --silent --show-error http://127.0.0.1:3111/api/projects/job-queue/workers
```

## Activation and rollback

Atomic activation:

```bash
sudo mv -T /srv/background-job-dashboard/current.next /srv/background-job-dashboard/current
sudo systemctl restart background-job-dashboard.service background-job-dashboard-worker-a.service background-job-dashboard-worker-b.service
```

Rollback `current` only; do not reverse migrations automatically:

```bash
sudo ln -sfn /srv/background-job-dashboard/releases/<PREVIOUS_SHA> /srv/background-job-dashboard/current.next
sudo mv -T /srv/background-job-dashboard/current.next /srv/background-job-dashboard/current
sudo systemctl restart background-job-dashboard.service background-job-dashboard-worker-a.service background-job-dashboard-worker-b.service
```
