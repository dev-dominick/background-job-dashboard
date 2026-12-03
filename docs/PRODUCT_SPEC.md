# Product Spec — Background Job Processing Dashboard

## Product purpose
Operational queue demo for engineers validating background-job lifecycle behavior with persisted state and live updates.

## Verified implemented capabilities
- PostgreSQL-backed durable jobs with typed job kinds and JSON payloads.
- Queue states: `pending`, `running`, `completed`, `failed`, `dead`.
- Priority + scheduled execution ordering (`priority DESC`, `scheduled_at ASC`).
- Atomic claiming with `FOR UPDATE SKIP LOCKED` to avoid duplicate processing.
- Retry/backoff behavior with dead-letter transition after max attempts.
- Manual processing action (`POST /api/projects/job-queue/process`).
- Retry action for failed/dead jobs (`POST /api/projects/job-queue/jobs/[id]/retry`).
- Archive/delete action (`DELETE /api/projects/job-queue/jobs/[id]`).
- Live polling + SSE feed (`GET /api/projects/job-queue/stream`).
- Worker simulator with adjustable interval and in-UI event log.

## Primary users
- Backend/full-stack engineers demonstrating reliability patterns.
- Hiring reviewers evaluating operational maturity.

## Primary workflows
1. Enqueue a job with type/payload/priority.
2. Process jobs manually or run the worker simulator.
3. Observe transitions and queue metrics.
4. Retry failed/dead jobs.
5. Archive completed/failed/dead jobs.

## Existing screen structure
- Single-page dashboard route (`/`) with:
  - Header + summary text
  - Schema/error banners
  - Queue stat cards
  - Enqueue form
  - Queue controls
  - Worker simulator
  - Persisted jobs table/list with row actions

## Required UX improvements
- Stronger visual hierarchy between control surfaces and job history.
- Clearer action affordances for high-impact operations (process/retry/archive).
- Better mobile layout for job row metadata + row actions.
- Better discoverability of retry/dead-letter semantics.

## State requirements (must be designed explicitly)
- Loading: initial queue fetch and action-level loading.
- Empty: no jobs persisted.
- Error: API failure and schema-not-ready failures.
- Success: enqueue/process/retry/archive completion feedback.
- Disabled: controls disabled during in-flight actions and schema-unavailable states.

## Desktop/mobile behavior
- Desktop: prioritize simultaneous visibility of stats, controls, and job list.
- Mobile: collapse metrics and row actions into stacked cards with preserved readability.
- Interactive controls must remain keyboard-usable on both breakpoints.

## Incomplete or not implemented
- Advanced filtering/search across job list is not implemented.
- Multi-queue tenancy or named queues are not implemented.
- User/role auth model is not implemented; demo uses permissive standalone auth semantics.
- External worker process orchestration is not implemented (simulator is in-app).
