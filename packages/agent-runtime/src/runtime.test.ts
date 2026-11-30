import { describe, expect, it } from "vitest";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderUsage,
  type TaskEventType,
} from "@devmind/contracts";
import { ToolRegistry, echoTool } from "@devmind/toolkit";
import { createFakeProvider } from "@devmind/providers/testing";
import {
  runAgent,
  type AgentBudgets,
  type AgentSink,
  type RuntimeMessageInput,
} from "./runtime.js";

const budgets: AgentBudgets = {
  maxIterations: 4,
  maxTotalTokens: 10_000,
  timeoutMs: 30_000,
  maxOutputTokens: 256,
};

const baseInput = {
  taskId: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  prompt: "Say hello",
  mode: "code" as const,
  tools: new ToolRegistry([echoTool]),
  budgets,
  signal: new AbortController().signal,
};

function createSink(options: { cancelled?: boolean } = {}) {
  const messages: RuntimeMessageInput[] = [];
  const events: { type: TaskEventType; payload: Record<string, unknown> }[] = [];
  const usage: ProviderUsage[] = [];

  const sink: AgentSink = {
    async appendMessage(message) {
      messages.push(message);
    },
    async recordUsage(record) {
      usage.push(record);
    },
    async emit(type, payload) {
      events.push({ type, payload });
    },
    async isCancelled() {
      return options.cancelled ?? false;
    },
  };

  return { sink, messages, events, usage };
}

describe("agent runtime", () => {
  it("returns a final answer and persists the conversation", async () => {
    const { sink, messages, events, usage } = createSink();
    const provider = createFakeProvider({
      turns: [{ text: "Done.", usage: { inputTokens: 10, outputTokens: 5 } }],
    });

    const result = await runAgent({ ...baseInput, provider, sink });

    expect(result).toMatchObject({
      status: "completed",
      summary: "Done.",
      iterations: 1,
      totalTokens: 15,
    });
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(usage).toEqual([{ inputTokens: 10, outputTokens: 5 }]);
    expect(events.map((event) => event.type)).toEqual([
      "agent.started",
      "agent.usage",
      "agent.message",
    ]);
  });

  it("executes a requested mock tool and feeds the result back", async () => {
    const { sink, messages, events } = createSink();
    const provider = createFakeProvider({
      turns: [
        {
          toolCalls: [{ id: "call_1", name: "echo", arguments: { message: "hi" } }],
          usage: { inputTokens: 8, outputTokens: 4 },
        },
        { text: "Tool said hi.", usage: { inputTokens: 12, outputTokens: 6 } },
      ],
    });

    const result = await runAgent({ ...baseInput, provider, sink });

    expect(result).toMatchObject({ status: "completed", summary: "Tool said hi.", iterations: 2 });

    const toolMessage = messages.find((message) => message.role === "tool");
    expect(toolMessage).toMatchObject({ toolCallId: "call_1" });
    expect(JSON.parse(toolMessage?.content ?? "{}")).toEqual({
      ok: true,
      output: { echo: "hi" },
    });

    expect(events.map((event) => event.type)).toEqual([
      "agent.started",
      "agent.usage",
      "agent.message",
      "tool.requested",
      "tool.completed",
      "agent.usage",
      "agent.message",
    ]);
    const completed = events.find((event) => event.type === "tool.completed");
    expect(completed?.payload).toMatchObject({ ok: true, name: "echo" });
  });

  it("returns an unknown tool error to the model instead of executing it", async () => {
    const { sink, messages } = createSink();
    const provider = createFakeProvider({
      turns: [
        { toolCalls: [{ id: "call_9", name: "rm_rf", arguments: {} }] },
        { text: "I could not use that tool." },
      ],
    });

    const result = await runAgent({ ...baseInput, provider, sink });

    expect(result.status).toBe("completed");
    const toolMessage = messages.find((message) => message.role === "tool");
    expect(JSON.parse(toolMessage?.content ?? "{}")).toMatchObject({
      ok: false,
      error: { code: "UNKNOWN_TOOL" },
    });
  });

  it("stops at the iteration budget", async () => {
    const { sink, messages } = createSink();
    const provider = createFakeProvider({
      turns: [{ toolCalls: [{ id: "call_1", name: "echo", arguments: { message: "again" } }] }],
    });

    const result = await runAgent({
      ...baseInput,
      provider,
      sink,
      budgets: { ...budgets, maxIterations: 2 },
    });

    expect(result).toMatchObject({
      status: "budget_exceeded",
      errorCode: "ITERATION_BUDGET",
      iterations: 2,
    });
    expect(messages.filter((message) => message.role === "assistant")).toHaveLength(2);
  });

  it("stops at the token budget", async () => {
    const { sink } = createSink();
    const provider = createFakeProvider({
      turns: [{ text: "Expensive answer", usage: { inputTokens: 900, outputTokens: 200 } }],
    });

    const result = await runAgent({
      ...baseInput,
      provider,
      sink,
      budgets: { ...budgets, maxTotalTokens: 100 },
    });

    expect(result).toMatchObject({ status: "budget_exceeded", errorCode: "TOKEN_BUDGET" });
  });

  it("does nothing when the task is already cancelled", async () => {
    const { sink, messages, events } = createSink({ cancelled: true });
    let called = false;
    const provider: ProviderAdapter = {
      id: "fake",
      model: "fake-model",
      async *streamChat() {
        called = true;
        yield { type: "finished", finishReason: "completed" };
      },
    };

    const result = await runAgent({ ...baseInput, provider, sink });

    expect(result).toMatchObject({ status: "cancelled", errorCode: "TASK_CANCELLED" });
    expect(called).toBe(false);
    expect(messages.map((message) => message.role)).toEqual(["user"]);
    expect(events.map((event) => event.type)).toEqual(["agent.started"]);
  });

  it("aborts an in-flight provider call when the task is cancelled", async () => {
    const messages: RuntimeMessageInput[] = [];
    let cancelled = false;
    const sink: AgentSink = {
      async appendMessage(message) {
        messages.push(message);
      },
      async recordUsage() {},
      async emit() {},
      async isCancelled() {
        return cancelled;
      },
    };

    let abortObserved = false;
    const provider: ProviderAdapter = {
      id: "fake",
      model: "fake-model",
      async *streamChat(request) {
        yield { type: "text_delta", text: "partial answer" };
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 5_000);
          timer.unref();
          request.signal.addEventListener(
            "abort",
            () => {
              abortObserved = true;
              clearTimeout(timer);
              reject(new ProviderError("aborted", "aborted by cancellation"));
            },
            { once: true },
          );
        });
        yield { type: "finished", finishReason: "completed" };
      },
    };

    const startedAt = Date.now();
    const timer = setTimeout(() => {
      cancelled = true;
    }, 30);
    timer.unref();

    const result = await runAgent({
      ...baseInput,
      provider,
      sink,
      budgets: { ...budgets, cancelPollMs: 10 },
    });

    expect(result).toMatchObject({ status: "cancelled", errorCode: "TASK_CANCELLED" });
    expect(abortObserved).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(2_000);
    expect(messages.map((message) => message.role)).toEqual(["user"]);
  });

  it("fails cleanly when the provider is not configured", async () => {
    const { sink } = createSink();
    const provider: ProviderAdapter = {
      id: "openai",
      model: "gpt-4o-mini",
      async *streamChat() {
        throw new ProviderError("not_configured", "OPENAI_API_KEY is not set");
        yield { type: "finished", finishReason: "completed" };
      },
    };

    const result = await runAgent({ ...baseInput, provider, sink });

    expect(result).toMatchObject({
      status: "failed",
      errorCode: "PROVIDER_NOT_CONFIGURED",
    });
  });
});
