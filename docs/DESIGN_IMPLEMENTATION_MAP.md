# Design ↔ Implementation Map — Background Job Processing Dashboard

## Route and page entrypoints
- `/` → [`src/app/page.tsx`](/Users/dom/Developer/background-job-dashboard/src/app/page.tsx)
- Root shell/meta → [`src/app/layout.tsx`](/Users/dom/Developer/background-job-dashboard/src/app/layout.tsx)

## Primary feature components
- Main experience: [`JobQueueDashboard`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/components/JobQueueDashboard.tsx)
- Public job projection mapping: [`toPublicJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/server/public-projection.ts:40)

## Hooks/state ownership
- Local React state and orchestration are contained in [`JobQueueDashboard`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/components/JobQueueDashboard.tsx).
- Polling loop + backoff + worker simulator loop are in the same component.

## Services and server logic
- Queue operations:
  - [`enqueue`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:5)
  - [`dequeueNext`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:27)
  - [`completeJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:55)
  - [`failJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:66)
  - [`retryJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:112)
  - [`recoverStaleRunningJobs`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/queue.ts:138)
- Retry schedule/backoff: [`nextRunAt`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/retry.ts:5)
- Schema-not-ready detection/response: [`isMissingJobsTableError`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/errors.ts:11)

## API endpoint mapping
- `GET /api/projects/job-queue/jobs` list + stats → [`jobs/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/jobs/route.ts)
- `POST /api/projects/job-queue/jobs` enqueue → [`jobs/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/jobs/route.ts)
- `POST /api/projects/job-queue/process` process next → [`process/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/process/route.ts)
- `POST /api/projects/job-queue/jobs/[id]/retry` retry terminal job → [`jobs/[id]/retry/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/jobs/[id]/retry/route.ts)
- `DELETE /api/projects/job-queue/jobs/[id]` archive/delete → [`jobs/[id]/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/jobs/[id]/route.ts)
- `GET /api/projects/job-queue/stream` SSE snapshots → [`stream/route.ts`](/Users/dom/Developer/background-job-dashboard/src/app/api/projects/job-queue/stream/route.ts)

## Backend data contracts
- Core table/indexes: [`db/migrations/001_job_queue.sql`](/Users/dom/Developer/background-job-dashboard/db/migrations/001_job_queue.sql)
- Domain types:
  - [`Job`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/types.ts:4)
  - [`JobStatus`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/types.ts:1)
  - [`JobStats`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/utils/types.ts:19)
- Public API shape:
  - [`PublicJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/server/public-projection.ts:5)
  - `errorCategory` mapping in [`toPublicJob`](/Users/dom/Developer/background-job-dashboard/src/features/job-queue/server/public-projection.ts:40)

## Proposed Figma screen/component naming
- **Screen / Queue Dashboard / Default**
- **Screen / Queue Dashboard / Empty**
- **Screen / Queue Dashboard / SchemaUnavailable**
- **Screen / Queue Dashboard / WorkerRunning**
- **Component / QueueStatCard**
- **Component / QueueStatusBadge**
- **Component / JobRow**
- **Component / WorkerEventItem**
- **Component / QueueAlertBanner**
- **Component / QueueActionButton**

## Notes for design fidelity
- Use the implemented status vocabulary exactly: pending, running, completed, failed, dead.
- Keep “maintenance” public type display mapping aligned with `cleanup_expired_polls`.
- Do not design unsupported list filtering/search as if it exists.
