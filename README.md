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

The API starter listens on `http://localhost:3001`.

## 3. What to implement next

Follow `docs/BUILD_ROADMAP.md` in order:
1. Persistence for projects/tasks/conversations
2. Model-provider adapters
3. Agent loop with bounded iterations
4. Tool registry and permission checks
5. Workspace abstraction
6. Isolated sandbox execution
7. Verification and review
8. UI and multi-agent orchestration

## 4. Important safety boundary

Never run model-generated shell commands directly in the API process or on the host. The model may *request* a tool. Your server validates the request, checks the user's permissions, applies policy/approval gates, and executes it in a disposable isolated worker or sandbox.

Do not mount the host filesystem, Docker socket, cloud credentials, SSH keys, or production secrets into an untrusted coding sandbox.

## 5. Repository map

```text
apps/api                 Fastify HTTP API
apps/worker              Background task worker (next implementation)
packages/contracts       Shared types and schemas
packages/agent-runtime   Agent loop (next implementation)
packages/providers       Provider adapters (next implementation)
packages/toolkit         Tool registry and tools (next implementation)
packages/policy          Permissions and approval policy (next implementation)
packages/workspace       Repository/workspace abstraction (next implementation)
packages/verification    Test/build/review orchestration (next implementation)
docs/                    Product and engineering documents
skills/                  Example reusable agent skills
```

Read `docs/ARCHITECTURE.md` before adding features.
