# Tool System

## Tool contract
A tool has:
- `name` and `version`
- human-readable `description`
- input schema
- output schema
- required permission scopes
- risk class
- timeout
- execution environment
- handler
- audit metadata

## First tools to implement
1. `list_files` — list workspace files within allowed paths.
2. `read_file` — read a bounded file.
3. `search_files` — search content with result limits.
4. `write_file` — write within workspace, preferably via patch/checkpoint.
5. `apply_patch` — apply a validated patch.
6. `git_status` — inspect working tree.
7. `git_diff` — inspect changes.
8. `run_tests` — run approved test command in sandbox.
9. `run_typecheck` — run type checking in sandbox.
10. `run_lint` — run linting in sandbox.

## Tool call handling
- Resolve tool by exact registered name.
- Validate arguments.
- Validate path and resource bounds.
- Authorize actor and agent.
- Evaluate risk and approval policy.
- Execute with timeout and cancellation.
- Bound stdout/stderr and returned data.
- Validate output.
- Persist audit record.
- Return a structured result.

## Tool design guidance
Keep tools small and composable. Do not create a single `do_anything` tool. Avoid passing arbitrary shell strings as the default way to interact with the repository.

## MCP
Support MCP as an optional integration protocol. Treat MCP servers as third-party code/services: explicit user configuration, allowlisted capabilities, per-server credentials, permission mapping, timeouts and audit logs. MCP does not replace your internal authorization and policy layer.
