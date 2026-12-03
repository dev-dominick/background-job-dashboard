# Test Plan — Background Job Processing Dashboard

## Existing validation commands
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`

## Critical workflows to preserve
1. Load dashboard with queue stats + job list.
2. Enqueue each supported job type with valid payload.
3. Process next eligible job and reflect lifecycle change.
4. Fail + retry path transitions correctly.
5. Dead-letter behavior after retry exhaustion.
6. Retry action only available for failed/dead states.
7. Archive/delete action for terminal states.
8. Worker simulator start/stop + event log output.
9. SSE stream updates do not break UI state.

## Desktop/mobile validation
- Desktop (1280+):
  - Metrics, enqueue form, and job list remain readable together.
  - Row actions remain discoverable.
- Mobile (390/430):
  - Controls remain operable without horizontal overflow.
  - Job metadata and actions remain legible.

## Accessibility and navigation checks
- Keyboard traversal across form and row actions.
- Visible focus on all interactive controls.
- Alert/error content announced via semantic roles (`role="alert"` where applicable).
- Switches/buttons expose correct ARIA labels and pressed/checked states.

## Data integrity and backend regression risks
- Preserve atomic dequeue semantics (`FOR UPDATE SKIP LOCKED`).
- Preserve retry schedule/backoff behavior.
- Preserve stale-running recovery logic.
- Preserve schema-not-ready behavior and explicit API error shapes.
- Preserve request validation boundaries (payload size/type restrictions).

## Explicit non-goals (do not infer as existing)
- No advanced filtering/search requirement in current implementation.
- No multi-tenant queue routing.
- No external worker fleet orchestration beyond in-app simulator.
