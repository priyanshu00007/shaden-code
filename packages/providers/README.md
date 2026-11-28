# Provider adapters

Implement a common `ModelProvider` interface and adapters:
- OpenAI: official `openai` TypeScript SDK; use the Responses API for new integrations.
- Anthropic: official `@anthropic-ai/sdk`; use Messages API and translate tool-use blocks.
- Google Gemini: official Google Gen AI SDK.
- Ollama: local HTTP API or official Ollama JavaScript library.

Provider adapter responsibilities:
1. Convert internal messages and tool schemas to provider format.
2. Call the provider and normalize text, tool calls, finish reason and usage.
3. Stream normalized events.
4. Normalize provider errors into retryable/non-retryable categories.
5. Respect timeout, cancellation and token limits.

Do not leak provider-specific response types outside this package.
Keep provider credentials on the server, encrypted at rest or in a secret manager.
Never send one provider's API key to another provider or to the model.
