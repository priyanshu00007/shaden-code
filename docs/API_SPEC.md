# API Specification (initial route plan)

Base path: `/api/v1`

## Projects
- `POST /projects`
- `GET /projects`
- `GET /projects/:projectId`
- `PATCH /projects/:projectId`
- `DELETE /projects/:projectId`

## Agents
- `POST /agents`
- `GET /agents`
- `GET /agents/:agentId`
- `PATCH /agents/:agentId`
- `POST /agents/:agentId/test`

## Tasks
- `POST /tasks` — create and enqueue; return `202` and task ID.
- `GET /tasks/:taskId` — status and summary.
- `POST /tasks/:taskId/cancel`
- `POST /tasks/:taskId/approve`
- `GET /tasks/:taskId/events` — SSE stream.

## Models
- `GET /models/providers`
- `GET /models/available`
- `POST /models/connections`
- `DELETE /models/connections/:connectionId`

## Tools and skills
- `GET /tools`
- `POST /tools` — admin/custom tool registration; never accept arbitrary code execution by default.
- `GET /skills`
- `POST /skills`
- `GET /skills/:skillId`

## Reviews
- `POST /reviews`
- `GET /reviews/:reviewId`
- `POST /reviews/:reviewId/findings/:findingId/resolve`

## Event names
`task.created`, `task.queued`, `agent.started`, `plan.created`, `tool.requested`, `approval.required`, `tool.started`, `tool.completed`, `file.changed`, `verification.started`, `verification.failed`, `verification.passed`, `review.completed`, `task.completed`, `task.failed`, `task.cancelled`.

## API rules
- Authenticate and authorize every route.
- Validate request and response schemas.
- Use idempotency keys for task creation.
- Use pagination for list routes.
- Never expose provider secrets.
- Return stable error codes and request IDs.
