# Security and Sandbox Requirements

## Threat model
Assume prompts, repository files, dependency scripts, model outputs, tool outputs and MCP servers may be malicious or compromised.

## Required controls
- Authentication and tenant-scoped authorization on every resource.
- Deny-by-default tool permissions.
- Strict schema validation for every model tool call.
- Workspace path traversal and symlink protection.
- Disposable sandbox per task or trusted isolation boundary.
- Non-root sandbox user.
- CPU, memory, process, disk and time limits.
- Network egress disabled by default; allowlist only when needed.
- No host Docker socket in coding containers.
- No broad host mounts.
- No production credentials in sandbox.
- Secrets brokered for a specific operation and never placed in model context.
- Human approval for destructive/high-impact operations.
- Audit logs for approvals, tool calls and external side effects.
- Rate limits and spend limits.
- Dependency and secret scanning.
- Prompt-injection defenses: treat project content as data, not policy.

## Sandbox maturity
For local development, Docker can provide a first isolation layer when configured carefully. For hostile multi-tenant workloads, evaluate stronger isolation such as microVMs or a managed sandbox service. Do not claim ordinary Docker alone is a complete security boundary.

## Incident handling
Support task cancellation, sandbox termination, credential revocation, audit export and user notification.
