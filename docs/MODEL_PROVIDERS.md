# Model Providers: How to call and handle them

## Provider interface
Create a provider-neutral contract with:
- `generate(request, options)`
- `stream(request, options)`
- normalized text and tool calls
- normalized token usage
- normalized finish reason
- normalized error category

## Provider adapter responsibilities
Each adapter translates:
- system instructions
- conversation messages
- tool definitions / JSON schemas
- tool results
- streaming events

Do not expose vendor SDK types outside the adapter.

## OpenAI
Use the official `openai` package. For new implementations, evaluate the Responses API and its tool/function-calling format. Keep model names configurable; do not hardcode one model throughout the codebase.

## Anthropic
Use `@anthropic-ai/sdk` and the Messages API. Translate `tool_use` blocks into internal tool calls and `tool_result` blocks into internal tool messages.

## Google Gemini
Use Google's official Gen AI JavaScript/TypeScript SDK. Normalize function calls and usage metadata.

## Ollama
Use a local Ollama endpoint. Treat local models as having different context limits, tool-call reliability and latency. Verify model capabilities rather than assuming every model supports tools equally.

## Error handling
Normalize errors into:
- `rate_limited`
- `authentication`
- `invalid_request`
- `context_too_large`
- `provider_unavailable`
- `timeout`
- `cancelled`
- `unknown`

Retry only transient errors. On rate limit, respect retry hints where provided. Use provider fallback only when policy permits and the fallback model can safely handle the task.

## Security and cost
- Store API keys encrypted or in a secret manager.
- Never return credentials to the browser.
- Never log full prompts if they may contain secrets or private source code.
- Record provider, model, input/output tokens, latency and estimated cost.
- Apply per-user, per-project and per-task budgets.
