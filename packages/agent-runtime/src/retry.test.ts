import { describe, expect, it } from "vitest";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderChatRequest,
  type ProviderStreamEvent,
} from "@devmind/contracts";
import { ToolRegistry, echoTool } from "@devmind/toolkit";
import { withProviderRetry } from "./retry.js";
import { runAgent, type AgentSink } from "./runtime.js";

const request: ProviderChatRequest = {
  model: "test-model",
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  maxOutputTokens: 64,
  signal: new AbortController().signal,
};

function createScriptedProvider(steps: (Error | ProviderStreamEvent[])[]): {
  provider: ProviderAdapter;
  calls: () => number;
} {
  let index = 0;
  const provider: ProviderAdapter = {
    id: "fake",
    model: "test-model",
    async *streamChat() {
      const step = steps[Math.min(index, steps.length - 1)];
      index += 1;
      if (step instanceof Error) {
        throw step;
      }
      for (const event of step ?? []) {
        yield event;
      }
      yield { type: "finished", finishReason: "completed" };
    },
  };
  return { provider, calls: () => index };
}

async function collect(iterable: AsyncIterable<ProviderStreamEvent>) {
  const events: ProviderStreamEvent[] = [];
  for await (const event of iterable) {
    events.push(event);
  }
  return events;
}

describe("provider retry", () => {
  it("retries retryable failures with exponential backoff", async () => {
    const { provider, calls } = createScriptedProvider([
      new ProviderError("rate_limit", "slow down", { retryable: true, status: 429 }),
      new ProviderError("transport", "upstream 503", { retryable: true, status: 503 }),
      [{ type: "text_delta", text: "recovered" }],
    ]);
    const delays: number[] = [];
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 50,
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => 1,
    });

    const events = await collect(retrying.streamChat(request));

    expect(calls()).toBe(3);
    expect(delays).toEqual([50, 100]);
    expect(events).toContainEqual({ type: "text_delta", text: "recovered" });
  });

  it("does not retry authentication failures", async () => {
    const { provider, calls } = createScriptedProvider([
      new ProviderError("auth", "bad key", { status: 401 }),
    ]);
    const delays: number[] = [];
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 10,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });

    await expect(collect(retrying.streamChat(request))).rejects.toMatchObject({ code: "auth" });
    expect(calls()).toBe(1);
    expect(delays).toEqual([]);
  });

  it("does not retry after partial output was streamed", async () => {
    let calls = 0;
    const provider: ProviderAdapter = {
      id: "fake",
      model: "test-model",
      async *streamChat() {
        calls += 1;
        yield { type: "text_delta", text: "partial" };
        throw new ProviderError("transport", "dropped mid-stream", { retryable: true });
      },
    };
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 10,
      sleep: async () => {},
    });

    const events: ProviderStreamEvent[] = [];
    await expect(
      (async () => {
        for await (const event of retrying.streamChat(request)) {
          events.push(event);
        }
      })(),
    ).rejects.toMatchObject({ code: "transport" });

    expect(calls).toBe(1);
    expect(events).toEqual([{ type: "text_delta", text: "partial" }]);
  });

  it("gives up after the attempt budget", async () => {
    const { provider, calls } = createScriptedProvider([
      new ProviderError("transport", "always down", { retryable: true }),
    ]);
    const delays: number[] = [];
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 100,
      maxDelayMs: 150,
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => 1,
    });

    await expect(collect(retrying.streamChat(request))).rejects.toMatchObject({
      code: "transport",
    });
    expect(calls()).toBe(3);
    expect(delays).toEqual([100, 150]);
  });

  it("does not retry when the request was aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const { provider, calls } = createScriptedProvider([
      new ProviderError("aborted", "aborted", { retryable: true }),
    ]);
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 10,
      sleep: async () => {},
    });

    await expect(
      collect(retrying.streamChat({ ...request, signal: controller.signal })),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(calls()).toBe(1);
  });

  it("completes a runtime run through a retrying provider", async () => {
    const { provider, calls } = createScriptedProvider([
      new ProviderError("rate_limit", "slow down", { retryable: true }),
      [{ type: "text_delta", text: "Recovered answer" }],
    ]);
    const retrying = withProviderRetry(provider, {
      maxAttempts: 3,
      baseDelayMs: 1,
      sleep: async () => {},
    });

    const messages: string[] = [];
    const sink: AgentSink = {
      async appendMessage(message) {
        messages.push(`${message.role}:${message.content}`);
      },
      async recordUsage() {},
      async emit() {},
      async isCancelled() {
        return false;
      },
    };

    const result = await runAgent({
      taskId: "11111111-1111-4111-8111-111111111111",
      projectId: "22222222-2222-4222-8222-222222222222",
      prompt: "hello",
      mode: "code",
      provider: retrying,
      tools: new ToolRegistry([echoTool]),
      sink,
      budgets: {
        maxIterations: 2,
        maxTotalTokens: 1_000,
        timeoutMs: 10_000,
        maxOutputTokens: 128,
      },
      signal: new AbortController().signal,
    });

    expect(result).toMatchObject({ status: "completed", summary: "Recovered answer" });
    expect(calls()).toBe(2);
    expect(messages).toContain("assistant:Recovered answer");
  });
});
