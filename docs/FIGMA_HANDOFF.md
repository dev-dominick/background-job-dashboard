# Figma Handoff — Background Job Processing Dashboard

## Figma file
- URL: `https://www.figma.com/design/jvOzhOMpNzuScqmshwRL40`
- File key: `jvOzhOMpNzuScqmshwRL40`
- Verification status: Node mapping registered from provided IDs. Live MCP context retrieval from this VS Code session is **pending** due Figma auth/network errors (401 / connection-refused to Figma local integration endpoints), so frame content parity is not yet independently verified.

## MCP connection status (2026-10-30)
- Added workspace-local MCP config: [`/Users/dom/Developer/.mcp.json`](/Users/dom/Developer/.mcp.json) using the same Figma server endpoint as portfolio workspace (`https://mcp.figma.com/mcp`).
- Copilot extensions reloaded.
- Result in this workspace: Figma design-context tool is still not exposed in the active tool registry.
- Cross-session evidence: portfolio workspace session logs show `figma-get_metadata` and `figma-get_design_context` tool calls for this file key, confirming server availability in that workspace context.

## Registered node mapping (provided)
- Desktop (1440): `29:19268`
- Tablet (768): `29:19499`
- Mobile (390): `29:19728`
- Component library: `31:24846`
- State gallery: `29:19964`
- Specification: `29:20467`

## Verified design context (MCP-verified via portfolio workspace session)
- Desktop node `29:19268`: **Operations console / Desktop 1440** (`1440×1809`)
- Tablet node `29:19499`: **Operations console / Tablet 768** (`768×2608`)
- Mobile node `29:19728`: **Operations console / Mobile 390** (`390×4428`)
- Components node `31:24846`: **Operations Console — Native Component Library** (`1200×1214`)
- State gallery node `29:19964`: **Operations console / State gallery** (`1440×3850`)
- Spec node `29:20467`: **Operations console / Responsive and interaction handoff** (`1200×2395`)

### Verified structure and labels
- Shared cross-breakpoint structure:
  - masthead / product identity
  - page heading + subtitle
  - queue summary/status chips
  - queue monitor panel (table/list)
  - worker simulator panel
  - create-a-job panel
  - selected job detail / payload panel
- Verified labels/fields present in the design context:
  - “OPERATIONS / QUEUE”
  - “Background job processing”
  - “Queue operations”
  - “Queue monitor”
  - “Worker simulator”
  - “Create a job”
  - “Job #1041”
  - Table columns: `ID`, `Type`, `State`, `Priority`, `Attempts`, `Scheduled`
  - Job/create fields include: `Job type`, `Priority`, `Scheduled execution (UTC)`, `Payload JSON`, and worker `Interval (milliseconds)`.
- Worker controls verified in design context:
  - `Start`
  - `Stop`
  - `Process next job`

## Product visual identity (authoritative direction)
- See: [`PRODUCT_VISUAL_IDENTITY.md`](/Users/dom/Developer/background-job-dashboard/docs/PRODUCT_VISUAL_IDENTITY.md)
- Identity: **Operations Console**
- Visual language:
  - Dark infrastructure-inspired surfaces (charcoal/slate)
  - Amber warnings, green health/success, red critical failures
  - Compact readable typography and high information density
- UX emphasis:
  - Immediate queue-health recognition
  - Clear separation between monitoring vs privileged actions
  - Explicit real-time update state treatment

## Product functionality to represent
- Durable background-job queue with persisted lifecycle state.
- Job enqueueing for `simulate_work`, `send_email_mock`, and maintenance jobs.
- Processing lifecycle with retries and dead-letter outcomes.
- Queue-level stats and per-job operational controls.
- Live update behavior (polling + SSE stream).

## Design goals
- Make queue lifecycle understandable at a glance.
- Keep operational actions obvious and safe.
- Highlight failures/retries/dead-letter states without visual noise.
- Preserve trust by reflecting only implemented functionality.

## Complete screen inventory
1. **Queue Dashboard (Default)**
   - Stats, enqueue form, controls, worker simulator, persisted jobs.
2. **Queue Dashboard (Empty)**
   - No jobs with clear CTA.
3. **Queue Dashboard (Schema Unavailable)**
   - Backoff banner + retry action.
4. **Queue Dashboard (Action Error)**
   - Request failure messaging state.
5. **Queue Dashboard (Worker Running)**
   - Running indicator and event timeline state.
6. **Queue Dashboard (Mobile)**
   - Stacked cards and row actions optimized for narrow widths.

## Required user flows
1. Enqueue job → appears in persisted list.
2. Process next eligible → transition to completed/failed.
3. Failed job auto-retry path → dead-letter path.
4. Manual retry for failed/dead job.
5. Archive terminal-state job.
6. Start/stop worker simulator and inspect worker event log.

## Reusable component set
- Metric card
- Section container
- Form field primitives (label/input/select/range/switch)
- Status badge (`pending/running/completed/failed/dead`)
- Inline alert/banner (warning/error/info/success)
- Action button families (primary/secondary/outline/danger)
- Job row/card item
- Worker event item

## Design tokens (align to code token system)
- Surfaces: `--surface-base`, `--surface-raised`, `--surface-overlay`
- Text: `--text-primary`, `--text-secondary`, `--text-muted`
- Borders: `--border-subtle`, `--border-default`, `--border-strong`
- Semantic colors: `--warning` (amber), `--accent` (health/success green), `--error` (critical red), `--tone-blue` (running/active)

## Interaction states required
- Default / hover / focus-visible / active / disabled
- Loading (button-level + section-level)
- Success confirmation copy
- Warning/error states including schema-unavailable mode

## Responsive requirements
- Desktop targets: 1280, 1440
- Mobile targets: 390, 430
- Ensure job rows convert to cards on mobile while preserving action access.

## Screenshot and asset requirements
- Capture:
  - Empty state
  - Populated queue with mixed statuses
  - Failed + dead job examples
  - Worker running with event history
  - Schema unavailable banner
  - Mobile layout of same scenarios
- Include icons only where already represented in implementation conventions.

## Figma AI prompt (use if no file exists)
Design a production-quality **Background Job Processing Dashboard** web app with desktop and mobile frames.
Represent only these verified capabilities: enqueue job (type/payload/priority), process next eligible job, retry failed/dead jobs, archive terminal jobs, queue metrics (pending/running/completed/failed/dead), live worker simulator status and event log, schema-unavailable warning banner, and inline error/success feedback.
Do not add unimplemented features such as multi-tenant queues, RBAC management, or advanced search/filtering.
Style as an **Operations Console**: dark infrastructure-inspired UI, dense but structured layout, compact typography, and strict monitoring/action separation.
Create reusable components for stat cards, alerts, status badges, form controls, job rows/cards, and action buttons.
Include interaction variants for default/hover/focus/disabled/loading/error/success.
Deliver:
- Page-level desktop and mobile layouts
- Component library page
- States page (empty/loading/error/schema-unavailable/worker-running)

## Prompt package reference (repo-hub)
- Copy-ready production prompt: [`background-job-dashboard-operations-console.md`](/Users/dom/Developer/repo-hub/docs/figma-prompts/background-job-dashboard-operations-console.md)
