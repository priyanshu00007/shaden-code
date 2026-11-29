# Implementation Checklist

## Bootstrap
- [x] Node/pnpm versions pinned
- [x] Monorepo scripts work
- [x] API health endpoint works
- [x] Postgres and Redis start locally
- [ ] CI runs typecheck/lint/tests (workflow added; first GitHub run pending)

## Core product
- [x] Authentication (opaque session tokens, scrypt password hashes)
- [x] Tenant/project authorization (organization-scoped queries, 404 on foreign ids)
- [x] Task persistence and state machine (atomic status transitions + durable seq-numbered events)
- [x] Queue producer/worker (BullMQ; worker pipeline is a placeholder until the agent runtime lands)
- [x] SSE event stream (Redis pub/sub + replay from `Last-Event-ID`)
- [x] Provider adapters (OpenAI-compatible + Ollama behind one streaming contract; fake adapter for tests)
- [x] Agent loop with budgets (iterations, tokens, wall clock, prompt size; cancellation between steps)
- [x] Message and usage persistence (per-task `Message` rows, aggregated `TaskUsage`)
- [ ] Tool registry (mock `echo` tool only; real workspace tools land in Milestone 3)
- [ ] Permission and approval engine
- [ ] Audit trail

## Coding capabilities
- [ ] Workspace path safety
- [ ] Read/list/search tools
- [ ] Write/patch tools
- [ ] Git status/diff
- [ ] Sandbox execution
- [ ] Test/lint/typecheck/build
- [ ] Independent verification
- [ ] Final artifacts and report

## Production readiness
- [ ] Secret manager/encryption
- [ ] Rate and spend limits
- [ ] Tracing and metrics
- [ ] Backup/restore
- [ ] Retention/deletion controls
- [ ] Threat model and penetration testing
- [ ] Load and failure testing
