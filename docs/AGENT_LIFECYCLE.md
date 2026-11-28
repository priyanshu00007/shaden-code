# Agent Lifecycle: How to call, run and handle agents

## 1. Task creation
The API validates the request, authenticates the user, checks project access, creates a durable task record and enqueues a job. Return `202 Accepted` with a task ID.

## 2. Planning
The planner converts the user goal into structured steps with:
- goal and acceptance criteria
- dependencies
- expected files or subsystems
- required tools/permissions
- verification commands
- risk level

Plans are proposals, not permissions.

## 3. Context assembly
Build context from:
- platform safety policy
- organization/project rules
- selected agent instructions
- relevant skills
- task prompt and acceptance criteria
- repository map and selected file contents
- prior task/tool results

Do not blindly place the entire repository into the prompt. Retrieve relevant files and enforce context/token budgets.

## 4. Model call
The model router selects a provider and calls its adapter with normalized messages and available tool schemas. Use structured outputs where supported. Handle rate limits, timeouts, invalid output and provider outages.

## 5. Tool request
A model tool call is only a request. Validate its arguments with the tool's schema. Reject unknown tools and malformed arguments.

## 6. Authorization and policy
Check the current user, project membership, agent grants, task scope, environment and requested tool permission. Deny by default. Ask for human approval for configured risky operations.

## 7. Execution
Execute the tool in the appropriate isolated environment. Apply timeouts, output-size limits, network restrictions and cancellation. Persist the execution record and result.

## 8. Continue loop
Append the tool result to the conversation and call the model again. Continue only within configured turn/tool/token/time/cost budgets.

## 9. Verification
Run independent checks. If checks fail, provide bounded diagnostics to the coding agent for a limited repair cycle. Do not allow infinite self-repair loops.

## 10. Completion
Persist final status, summary, changed files, diff reference, test evidence, usage and remaining risks. Emit a terminal event.

## State machine
`queued -> planning -> running -> waiting_approval -> running -> verifying -> completed`
Other terminal states: `failed`, `cancelled`, `timed_out`, `budget_exceeded`.

## Retry policy
Retry transient network/provider errors with bounded exponential backoff and jitter. Do not blindly retry non-idempotent tool operations. Use idempotency keys for task creation and external side effects.
