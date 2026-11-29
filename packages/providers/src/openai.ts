import {
  ProviderError,
  type FinishReason,
  type ProviderAdapter,
  type ProviderChatRequest,
  type ProviderMessage,
  type ProviderStreamEvent,
  type ToolCall,
} from "@devmind/contracts";
import { iterateLines, mapHttpError, readErrorBody } from "./stream.js";

export interface OpenAiProviderConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface OpenAiToolCallDelta {
  index?: number;
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface OpenAiChunk {
  choices?: {
    delta?: { content?: string | null; tool_calls?: OpenAiToolCallDelta[] };
    finish_reason?: string | null;
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

function toOpenAiMessage(message: ProviderMessage): Record<string, unknown> {
  if (message.role === "tool") {
    return {
      role: "tool",
      content: message.content,
      tool_call_id: message.toolCallId ?? "",
    };
  }

  if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
    return {
      role: "assistant",
      content: message.content.length > 0 ? message.content : null,
      tool_calls: message.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: JSON.stringify(call.arguments) },
      })),
    };
  }

  return { role: message.role, content: message.content };
}

function toFinishReason(value: string | null | undefined, hasToolCalls: boolean): FinishReason {
  if (hasToolCalls || value === "tool_calls") {
    return "tool_calls";
  }
  switch (value) {
    case "stop":
      return "completed";
    case "length":
      return "length";
    case "content_filter":
      return "content_filter";
    default:
      return "completed";
  }
}

export function createOpenAiProvider(config: OpenAiProviderConfig): ProviderAdapter {
  const baseUrl = config.baseUrl.replace(/\/$/, "");
  const fetchImpl = config.fetchImpl ?? fetch;

  async function* stream(request: ProviderChatRequest): AsyncGenerator<ProviderStreamEvent> {
    const timeout = AbortSignal.timeout(config.requestTimeoutMs ?? 60_000);
    const signal = AbortSignal.any([request.signal, timeout]);

    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          messages: request.messages.map(toOpenAiMessage),
          tools: request.tools.map((tool) => ({
            type: "function",
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.inputSchema,
            },
          })),
          max_tokens: request.maxOutputTokens,
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal,
      });
    } catch (error) {
      if (request.signal.aborted) {
        throw new ProviderError("aborted", "Provider request aborted");
      }
      const message = error instanceof Error ? error.message : "Provider request failed";
      throw new ProviderError("transport", message, { retryable: true, cause: error });
    }

    if (!response.ok) {
      throw mapHttpError(response.status, await readErrorBody(response));
    }

    if (!response.body) {
      throw new ProviderError("invalid_response", "Provider returned an empty body");
    }

    const pendingCalls = new Map<number, { id: string; name: string; arguments: string }>();
    let finishReason: FinishReason = "completed";

    for await (const line of iterateLines(response.body, signal)) {
      if (line.length === 0 || line.startsWith(":")) {
        continue;
      }
      if (!line.startsWith("data:")) {
        continue;
      }

      const payload = line.slice(5).trim();
      if (payload === "[DONE]") {
        break;
      }

      let chunk: OpenAiChunk;
      try {
        chunk = JSON.parse(payload) as OpenAiChunk;
      } catch {
        throw new ProviderError("invalid_response", "Provider sent malformed JSON");
      }

      if (chunk.usage) {
        yield {
          type: "usage",
          usage: {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0,
          },
        };
      }

      const choice = chunk.choices?.[0];
      if (!choice) {
        continue;
      }

      const text = choice.delta?.content;
      if (typeof text === "string" && text.length > 0) {
        yield { type: "text_delta", text };
      }

      for (const delta of choice.delta?.tool_calls ?? []) {
        const index = delta.index ?? 0;
        const existing = pendingCalls.get(index) ?? { id: "", name: "", arguments: "" };
        pendingCalls.set(index, {
          id: delta.id ?? existing.id,
          name: delta.function?.name ?? existing.name,
          arguments: existing.arguments + (delta.function?.arguments ?? ""),
        });
      }

      if (choice.finish_reason) {
        finishReason = toFinishReason(choice.finish_reason, pendingCalls.size > 0);
      }
    }

    for (const [, call] of pendingCalls) {
      if (call.name.length === 0) {
        throw new ProviderError("invalid_response", "Provider sent a tool call without a name");
      }

      let args: unknown;
      try {
        args = call.arguments.length === 0 ? {} : (JSON.parse(call.arguments) as unknown);
      } catch {
        throw new ProviderError("invalid_response", "Provider sent malformed tool arguments");
      }
      if (args === null || typeof args !== "object" || Array.isArray(args)) {
        throw new ProviderError("invalid_response", "Tool arguments must be an object");
      }

      const toolCall: ToolCall = {
        id: call.id.length > 0 ? call.id : `call_${call.name}`,
        name: call.name,
        arguments: args as Record<string, unknown>,
      };
      yield { type: "tool_call", toolCall };
    }

    yield {
      type: "finished",
      finishReason: pendingCalls.size > 0 ? "tool_calls" : finishReason,
    };
  }

  return {
    id: "openai",
    model: config.model,
    streamChat: (request) => stream(request),
  };
}
