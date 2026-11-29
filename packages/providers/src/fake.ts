import {
  ProviderError,
  type ProviderAdapter,
  type ProviderChatRequest,
  type ProviderStreamEvent,
  type ToolCall,
} from "@devmind/contracts";

export interface FakeTurn {
  text?: string;
  toolCalls?: ToolCall[];
  usage?: { inputTokens: number; outputTokens: number };
  delayMs?: number;
}

export interface FakeProviderOptions {
  model?: string;
  /** Scripted turns, consumed in order; the last turn repeats. */
  turns?: FakeTurn[];
}

function lastUserText(request: ProviderChatRequest): string {
  const user = request.messages.filter((message) => message.role === "user").at(-1);
  return user?.content ?? "";
}

function defaultTurn(request: ProviderChatRequest): FakeTurn {
  const last = request.messages.at(-1);
  if (last?.role === "tool") {
    return {
      text: `Tool result received: ${last.content.slice(0, 500)}`,
      usage: { inputTokens: 20, outputTokens: 15 },
    };
  }

  const supportsEcho = request.tools.some((tool) => tool.name === "echo");
  const prompt = lastUserText(request);
  if (supportsEcho && /echo|tool/i.test(prompt)) {
    return {
      toolCalls: [{ id: "fake_call_1", name: "echo", arguments: { message: prompt } }],
      usage: { inputTokens: 25, outputTokens: 10 },
    };
  }

  return {
    text: `Echo: ${prompt}`,
    usage: { inputTokens: 12, outputTokens: 8 },
  };
}

/**
 * Deterministic test double. It performs no network calls and must never be
 * selected outside development/test.
 */
export function createFakeProvider(options: FakeProviderOptions = {}): ProviderAdapter {
  const turns = options.turns ?? [];
  let callIndex = 0;

  return {
    id: "fake",
    model: options.model ?? "fake-model",
    async *streamChat(request: ProviderChatRequest): AsyncGenerator<ProviderStreamEvent> {
      if (request.signal.aborted) {
        throw new ProviderError("aborted", "Fake provider aborted");
      }

      const turn = turns[callIndex] ?? (turns.length > 0 ? turns[turns.length - 1] : undefined);
      callIndex += 1;
      const resolved = turn ?? defaultTurn(request);

      if (resolved.delayMs !== undefined && resolved.delayMs > 0) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, resolved.delayMs);
        });
      }
      if (request.signal.aborted) {
        throw new ProviderError("aborted", "Fake provider aborted");
      }

      if (resolved.text !== undefined && resolved.text.length > 0) {
        yield { type: "text_delta", text: resolved.text };
      }
      if (resolved.usage) {
        yield { type: "usage", usage: resolved.usage };
      }
      for (const toolCall of resolved.toolCalls ?? []) {
        yield { type: "tool_call", toolCall };
      }
      yield {
        type: "finished",
        finishReason:
          resolved.toolCalls && resolved.toolCalls.length > 0 ? "tool_calls" : "completed",
      };
    },
  };
}
