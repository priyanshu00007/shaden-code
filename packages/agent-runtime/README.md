# Agent Runtime — implementation contract

Implement this package after the API bootstrap. It owns the bounded model/tool loop.

## Required input
- task ID and user/project scope
- selected agent configuration
- provider/model selection
- trusted platform policy and project instructions
- conversation/task history
- available tool definitions
- cancellation signal and budgets

## Required loop
1. Load persisted task state.
2. Build context from trusted instructions + task + repository facts.
3. Ask the selected provider for a response/tool request.
4. If tool calls exist: validate schema, authorize, check policy, request approval if needed, execute in worker, persist result, append result to model history.
5. Continue until a terminal response or budget limit.
6. Run independent verification.
7. Persist final status, artifacts and usage.
8. Emit events for UI subscribers.

## Hard limits
- max model turns
- max tool calls
- max wall-clock duration
- max input/output tokens
- max spend per task
- per-tool timeout
- cancellation checks between every operation

Do not let the model mark a task completed without verification.
