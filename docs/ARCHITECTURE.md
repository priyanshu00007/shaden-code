# System Architecture

## Architectural style
Start as a modular monolith with separate API and worker processes. Keep module boundaries explicit. Extract services only when scale or operational isolation requires it.

## Main components
- Web app: project UI, chat, diff viewer, terminal output, approvals.
- Fastify API: authentication, authorization, CRUD, task submission and event streaming.
- Queue: durable asynchronous task dispatch.
- Worker: loads task, runs agent runtime and schedules verification.
- Agent runtime: bounded model/tool interaction loop.
- Model router: selects provider/model and enforces budgets/fallback rules.
- Context engine: assembles trusted instructions, project facts and relevant history.
- Tool registry: schemas, metadata and executor lookup.
- Policy engine: authorization, risk checks and approvals.
- Workspace manager: safe file/Git abstraction.
- Sandbox manager: disposable isolated execution environment.
- Verification: tests, lint, typecheck, build and security checks.
- Persistence: PostgreSQL for durable state; Redis for queue/cache/pub-sub.
- Observability: structured logs, traces, metrics and cost records.

## Request path
`Browser -> Fastify -> AuthZ -> Task DB -> Queue -> Worker -> Orchestrator -> Model Provider`

## Tool path
`Model tool request -> schema validation -> policy authorization -> approval gate -> sandbox executor -> output validation -> audit log -> model tool result`

## Key design rules
1. The model is untrusted and cannot execute tools directly.
2. API requests enqueue tasks; long-running work never blocks HTTP handlers.
3. Persist task state and tool events before emitting UI updates.
4. Provider SDKs stay behind adapters.
5. Tool execution is isolated from the API process.
6. Verification is separate from generation.
7. All reads/writes are scoped to the authenticated tenant and project.
8. Every task has explicit budgets and cancellation.
