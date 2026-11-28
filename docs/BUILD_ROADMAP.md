# Build Roadmap

## Milestone 0 — Bootstrap
- Install dependencies
- Start PostgreSQL and Redis
- Run API health endpoint
- Add CI, formatting, lint and tests

Acceptance: local API starts and health check passes.

## Milestone 1 — Durable task API
- Authentication
- Projects and tenant ownership
- Prisma schema and migrations
- Create/list/get/cancel task
- BullMQ producer and worker
- SSE task events

Acceptance: task is persisted, queued, processed and observable after API restart.

## Milestone 2 — Single provider agent
- Provider interface
- One hosted adapter
- One Ollama adapter
- Prompt/context builder
- Bounded agent loop
- Persist messages, usage and status

Acceptance: agent can answer and request a mock tool.

## Milestone 3 — Safe workspace tools
- Workspace interface
- list/read/search/write/apply_patch
- Schema validation and permissions
- Audit trail and approval state

Acceptance: agent can safely edit a test workspace without shell execution.

## Milestone 4 — Sandbox and verification
- Isolated worker/sandbox
- Run tests/typecheck/lint/build
- Resource limits and cancellation
- Bounded repair loop

Acceptance: agent modifies a sample repo and reports independently verified results.

## Milestone 5 — Multi-model and review
- Additional providers
- Model routing and fallback policy
- Independent code reviewer
- Finding validation
- Cost limits

## Milestone 6 — Product UI
- Projects and task dashboard
- Chat and event timeline
- File diff viewer
- Approval UI
- Logs and artifacts
- Model settings

## Milestone 7 — Multi-agent workflows
Only after single-agent reliability:
- planner/orchestrator
- specialist agents
- task dependency graph
- separate worktrees/workspaces
- conflict resolution

## Milestone 8 — Production hardening
- security review and threat modelling
- load testing
- backup/restore
- retention and deletion
- billing/quotas
- incident response
