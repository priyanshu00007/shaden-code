# Database Design

Use PostgreSQL for durable state. Redis is for queue/cache/pub-sub, not the sole source of task truth.

Core entities:
- User, Organization, Membership
- Project, Repository
- Agent, AgentVersion, AgentToolGrant
- ProviderConnection, ModelConfiguration
- ToolDefinition, Skill, SkillVersion
- Task, TaskStep, AgentRun
- Conversation, Message
- ToolExecution, Approval
- Artifact, Trace, UsageRecord, Evaluation

## Data rules
- Add `organizationId`/tenant ownership to tenant-scoped records.
- Index foreign keys and common filters (`projectId`, `taskId`, `status`, `createdAt`).
- Encrypt provider credentials; store a secret reference where possible.
- Keep large logs/artifacts in object storage or bounded artifact storage, not unbounded DB text columns.
- Store task state transitions and tool audit records durably.
- Use transactions for coupled state changes.
- Define retention and deletion policies before production.
