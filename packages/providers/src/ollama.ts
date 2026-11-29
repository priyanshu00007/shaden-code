import {
  ProviderError,
  type ProviderAdapter,
  type ProviderChatRequest,
  type ProviderMessage,
  type ProviderStreamEvent,
  type ToolCall,
} from "@devmind/contracts";
import { iterateLines, mapHttpError, readErrorBody } from "./stream.js";

export interface OllamaProviderConfig {
  baseUrl: string;
  model: string;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OllamaToolCall {
  function?: { name?: string; arguments?: unknown };
}

interface OllamaChunk {
  message?: { content?: string; tool_calls?: OllamaToolCall[] };
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
  error?: string;
}

function toOllamaMessage(message: ProviderMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return { role: "tool", content: message.content };
  }

  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: "assistant",
      content: message.content,
      tool_calls: message.toolCalls.map((call) => ({
        function: { name: call.name, arguments: call.arguments },
      })),
    };
  }

  return { role: message.role, content: message.content };
}

export function createOllamaProvider(config: OllamaProviderConfig): ProviderAdapter {
  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;

  async function* stream(request: ProviderChatRequest): AsyncGenerator<ProviderStreamEvent> {
    const timeout = AbortSignal.timeout(config.requestTimeoutMs ?? 120_000);
    const signal = AbortSignal.any([request.signal, timeout]);

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: config.model,
          messages: request.messages.map(toOllamaMessage),
          tools: request.tools.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
            },
          })),
          stream: true,
          options: { num_predict: request.maxOutputTokens },
        }),
        signal,
      });
    } catch (error) {
      if (request.signal.aborted) {
        throw new ProviderError("aborted", "Provider request aborted");
      }
      const message = error instanceof Error ? error.message : "Ollama request failed";
      throw new ProviderError("transport", message, { retryable: true, cause: error });
    }

    if (!response.ok) {
      throw mapHttpError(response.status, await readErrorBody(response));
    }

    if (!response.body) {
      throw new ProviderError("invalid_response", "Ollama returned an empty body");
    }

    let pendingCalls = 0;

    for await (const line of iterateLines(response.body, signal)) {
      if (line.trim().length === 0) {
        continue;
      }

      let chunk: OllamaChunk;
      try {
        chunk = JSON.parse(line) as OllamaChunk;
      } catch {
        throw new ProviderError("invalid_response", "Ollama sent malformed JSON");
      }

      if (chunk.error) {
        throw new ProviderError("transport", chunk.error);
      }

      const text = chunk.message?.content;
      if (typeof text === "string" && text.length > 0) {
        yield { type: "text_delta", text };
      }

      for (const call of chunk.message?.tool_calls ?? []) {
        const name = call.function?.name;
        if (!name) {
          throw new ProviderError("invalid_response", "Ollama sent a tool call without a name");
        }
        const rawArgs = call.function?.arguments;
        const args = rawArgs === undefined || rawArgs === null ? {} : rawArgs;
        if (typeof args !== "object" || Array.isArray(args)) {
          throw new ProviderError("invalid_response", "Ollama tool arguments must be an object");
        }

        pendingCalls += 1;
        const toolCall: ToolCall = {
          id: `ollama_call_${pendingCalls}`,
          name,
          arguments: args as Record<string, unknown>,
        };
        yield { type: "tool_call", toolCall };
      }

      if (chunk.done === true) {
        if (typeof chunk.prompt_eval_count === "number" || typeof chunk.eval_count === "number") {
          yield {
            type: "usage",
            usage: {
              inputTokens: chunk.prompt_eval_count ?? 0,
              outputTokens: chunk.eval_count ?? 0,
            },
          };
        }
        yield {
          type: "finished",
          finishReason: pendingCalls > 0 ? "tool_calls" : "completed",
        };
        return;
      }
    }

    yield {
      type: "finished",
      finishReason: pendingCalls > 0 ? "tool_calls" : "completed",
    };
  }

  return {
    id: "ollama",
    model: config.model,
    streamChat: (request) => stream(request),
  };
}
