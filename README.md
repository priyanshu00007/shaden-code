# DevMind AI — Agent Engineering Platform Starter

A TypeScript / Node.js / Fastify starter blueprint for a multi-model software engineering agent platform.

This package is an **architecture and bootstrap kit**, not a finished autonomous coding product. It gives you:
- Product requirements and architecture documents
- A safe agent lifecycle and tool-execution design
- Provider abstraction guidance for OpenAI, Anthropic, Gemini and Ollama
- Tool contracts, permissions and approval policies
- Skills and instruction-file conventions
- API route plan, database starter schema and monorepo layout
- Minimal Fastify API and shared TypeScript contracts
- Docker Compose for PostgreSQL and Redis

## 1. Prerequisites

- Node.js 22 LTS (or a currently supported Node.js LTS)
- pnpm
- Docker Desktop / Docker Engine
- Git
- API keys for whichever hosted providers you choose (optional for local Ollama)

## 2. Initialize

```bash
corepack enable
pnpm install
cp apps/api/.env.example apps/api/.env
docker compose up -d postgres redis
pnpm db:generate
pnpm db:migrate
pnpm dev
```

The API listens on `http://localhost:3001`; `pnpm dev` also starts the background task worker. The worker reads `DATABASE_URL` and `REDIS_URL` from its environment and falls back to the Docker Compose values, so no extra `.env` is required for local development.

### Milestone 1 API surface

```text
POST   /api/v1/auth/register        create account + organization
POST   /api/v1/auth/login           exchange email/password for a bearer token
POST   /api/v1/auth/logout          revoke the current session
GET    /api/v1/auth/me              current user and organizations

GET    /api/v1/projects             list projects visible to the caller
POST   /api/v1/projects             create a project
GET    /api/v1/projects/:id         read a project
PATCH  /api/v1/projects/:id         rename/describe a project
DELETE /api/v1/projects/:id         delete a project

POST   /api/v1/tasks                enqueue a task (202, or 200 on idempotent replay)
GET    /api/v1/tasks                list tasks (filter by projectId/status, cursor pagination)
GET    /api/v1/tasks/:id            read a task
POST   /api/v1/tasks/:id/cancel     cancel a queued/running task
GET    /api/v1/tasks/:id/events     SSE stream of durable task events
GET    /api/v1/tasks/:id/messages   persisted conversation messages
```

Task responses include a `usage` block (`inputTokens`, `outputTokens`, `totalTokens`, `modelCalls`) once the worker has called a model.

### Agent providers

The worker runs a bounded agent loop through `@devmind/agent-runtime` and a provider adapter from `@devmind/providers`:

| Variable | Meaning | Default |
|---|---|---|
| `AGENT_PROVIDER` | `openai`, `ollama` or `fake` | `openai` |
| `AGENT_MODEL` | model name passed to the provider | `gpt-4o-mini` |
| `OPENAI_API_KEY` | hosted provider key (server-side only) | unset |
| `OPENAI_BASE_URL` | OpenAI-compatible base URL | `https://api.openai.com/v1` |
| `OLLAMA_BASE_URL` | local Ollama endpoint | `http://127.0.0.1:11434` |
| `AGENT_MAX_ITERATIONS` | model/tool turns per task | `6` |
| `AGENT_MAX_OUTPUT_TOKENS` | per-call output budget | `2048` |
| `AGENT_MAX_TOTAL_TOKENS` | per-task token budget | `40000` |
| `AGENT_TIMEOUT_MS` | per-task wall clock budget | `120000` |
| `AGENT_MAX_PROMPT_CHARS` | context budget | `24000` |
| `AGENT_PROVIDER_MAX_ATTEMPTS` | attempts for retryable provider errors (429/5xx) | `3` |
| `AGENT_PROVIDER_RETRY_BASE_MS` | backoff base delay (doubles per attempt) | `500` |

`AGENT_PROVIDER=fake` is a deterministic test double with no network access and is rejected when `NODE_ENV=production`. Without a key or a running Ollama, tasks fail with `PROVIDER_NOT_CONFIGURED` instead of hanging.

### Milestone 3 workspace tools

Each task gets a workspace under `WORKSPACE_ROOT/<taskId>` (default `./.workspaces`). The worker registers `list_files`, `read_file`, `search_files`, `write_file` and `apply_patch` alongside the `echo` mock. All paths are confined to the task root with traversal and symlink-escape checks, all reads and writes are size-bounded, and every call passes schema validation plus a deny-by-default policy check with an audit record. High/critical tools require human approval, which is currently denied because no approval UI exists. There is no shell, git-write, network or secret tool. Sandbox execution and independent verification arrive in Milestone 4.

`POST /api/v1/tasks` accepts an optional `idempotency-key` header. The SSE stream requires the same bearer token and supports `Last-Event-ID` resume.

## 3. What to implement next

Follow `docs/BUILD_ROADMAP.md` in order:
1. ~~Persistence for projects/tasks/conversations~~ (Milestone 1: tasks, events, messages and usage are durable)
2. ~~Model-provider adapters~~ (Milestone 2: OpenAI-compatible + Ollama adapters, normalized streaming contract)
3. ~~Agent loop with bounded iterations~~ (Milestone 2: iteration, token, time and prompt budgets)
4. ~~Tool registry and permission checks~~ (Milestone 3: schema validation, scopes, approval state and audit records)
5. ~~Workspace abstraction~~ (Milestone 3: path-safe local workspace with bounded file tools)
6. Isolated sandbox execution
7. Verification and review
8. UI and multi-agent orchestration

## 4. Important safety boundary

Never run model-generated shell commands directly in the API process or on the host. The model may *request* a tool. Your server validates the request, checks the user's permissions, applies policy/approval gates, and executes it in a disposable isolated worker or sandbox.

Do not mount the host filesystem, Docker socket, cloud credentials, SSH keys, or production secrets into an untrusted coding sandbox.

## 5. Repository map

```text
apps/api                 Fastify HTTP API (auth, projects, tasks, SSE)
apps/worker              BullMQ task worker
packages/contracts       Shared types and schemas (incl. task state machine)
packages/database        Prisma schema, migrations, DataStore + in-memory test store
packages/providers       Provider adapters (OpenAI-compatible, Ollama, fake) + config
packages/toolkit         Tool definitions, registry, validation, timeouts, mock echo tool
packages/agent-runtime   Context assembly and the bounded agent loop
packages/policy          Deny-by-default scopes, risk classes, approval state and audit records
packages/workspace       Path-safe local workspace abstraction
packages/toolkit         Tool registry, validation, timeouts and workspace tools
packages/verification    Test/build/review orchestration (next implementation)
docs/                    Product and engineering documents
skills/                  Example reusable agent skills
```

Read `docs/ARCHITECTURE.md` before adding features.
