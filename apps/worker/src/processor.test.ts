import { describe, expect, it } from "vitest";
import { ProviderError, type ProviderAdapter } from "@devmind/contracts";
import { createMemoryStore, type MemoryStore } from "@devmind/database/testing";
import { createFakeProvider } from "@devmind/providers/testing";
import { ToolRegistry, echoTool } from "@devmind/toolkit";
import type { TaskEventRecord } from "@devmind/database";
import type { TaskEventPublisher } from "./events.js";
import { VERIFICATION_NOTE, processTask, type ProcessTaskDeps } from "./processor.js";

const budgets = {
  maxIterations: 4,
  maxTotalTokens: 10_000,
  timeoutMs: 10_000,
  maxOutputTokens: 256,
};

interface Fixture {
  store: MemoryStore;
  taskId: string;
  published: TaskEventRecord[];
  deps: ProcessTaskDeps;
}

async function createFixture(provider: ProviderAdapter): Promise<Fixture> {
  const store = createMemoryStore();
  const published: TaskEventRecord[] = [];
  const publisher: TaskEventPublisher = {
    async publish(_taskId, event) {
      published.push(event);
    },
  };

  const { user, organization } = await store.createAccount({
    email: "worker@example.com",
    passwordHash: "scrypt$unused",
    organizationName: "Worker Workspace",
    organizationSlug: "worker-workspace",
  });
  const project = await store.createProject({
    organizationId: organization.id,
    name: "Worker Project",
    slug: "worker-project",
    description: null,
  });
  const { task } = await store.createTask({
    organizationId: organization.id,
    projectId: project.id,
    createdById: user.id,
    prompt: "Say hello",
    mode: "code",
    idempotencyKey: null,
  });

  return {
    store,
    taskId: task.id,
    published,
    deps: {
      store,
      publisher,
      provider,
      tools: new ToolRegistry([echoTool]),
      budgets,
    },
  };
}

describe("worker task pipeline", () => {
  it("runs the agent and persists messages, usage and events", async () => {
    const provider = createFakeProvider({
      turns: [{ text: "Hello from the agent.", usage: { inputTokens: 12, outputTokens: 6 } }],
    });
    const { store, taskId, published, deps } = await createFixture(provider);

    const result = await processTask(taskId, deps);

    expect(result).toEqual({ status: "completed", processed: true });

    const task = await store.findTaskById(taskId);
    expect(task).toMatchObject({ status: "completed", summary: "Hello from the agent." });
    expect(task?.startedAt).toBeInstanceOf(Date);
    expect(task?.completedAt).toBeInstanceOf(Date);

    const messages = await store.listMessages(taskId, 0, 50);
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(messages[1]?.content).toBe("Hello from the agent.");
    expect(messages[1]?.provider).toBe("fake");
    expect(messages[1]?.inputTokens).toBe(12);

    const usage = await store.findTaskUsage(taskId);
    expect(usage).toMatchObject({
      inputTokens: 12,
      outputTokens: 6,
      modelCalls: 1,
    });

    const events = await store.listTaskEvents(taskId, 0, 100);
    const types = events.map((event) => event.type);
    expect(types).toEqual([
      "task.created",
      "task.status_changed",
      "task.status_changed",
      "agent.started",
      "agent.usage",
      "agent.message",
      "verification.started",
      "task.completed",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    const verification = events.find((event) => event.type === "verification.started");
    expect(verification?.payload.note).toBe(VERIFICATION_NOTE);
    expect(published).toHaveLength(7);
  });

  it("executes a requested mock tool before completing", async () => {
    const provider = createFakeProvider({
      turns: [
        {
          toolCalls: [{ id: "call_1", name: "echo", arguments: { message: "hi" } }],
          usage: { inputTokens: 10, outputTokens: 5 },
        },
        { text: "The tool echoed hi.", usage: { inputTokens: 15, outputTokens: 7 } },
      ],
    });
    const { store, taskId, deps } = await createFixture(provider);

    const result = await processTask(taskId, deps);

    expect(result.status).toBe("completed");
    const messages = await store.listMessages(taskId, 0, 50);
    expect(messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "tool",
      "assistant",
    ]);
    expect(JSON.parse(messages[2]?.content ?? "{}")).toEqual({ ok: true, output: { echo: "hi" } });

    const types = (await store.listTaskEvents(taskId, 0, 100)).map((event) => event.type);
    expect(types).toContain("tool.requested");
    expect(types).toContain("tool.completed");

    const usage = await store.findTaskUsage(taskId);
    expect(usage?.modelCalls).toBe(2);
  });

  it("does not run an already-cancelled task", async () => {
    const provider = createFakeProvider({ turns: [{ text: "should not run" }] });
    const { store, taskId, published, deps } = await createFixture(provider);

    await store.updateTaskStatus({
      taskId,
      expectedStatuses: ["queued"],
      status: "cancelled",
      patch: { completedAt: new Date() },
    });
    await store.appendTaskEvent({
      taskId,
      type: "task.cancelled",
      payload: { reason: "user_requested" },
    });

    const result = await processTask(taskId, deps);

    expect(result).toEqual({ status: "cancelled", processed: false });
    expect((await store.findTaskById(taskId))?.status).toBe("cancelled");
    expect(await store.listMessages(taskId, 0, 10)).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it("marks the task failed when the provider is not configured", async () => {
    const provider: ProviderAdapter = {
      id: "openai",
      model: "gpt-4o-mini",
      async *streamChat() {
        throw new ProviderError("not_configured", "OPENAI_API_KEY is not set");
        yield { type: "finished", finishReason: "completed" };
      },
    };
    const { store, taskId, deps } = await createFixture(provider);

    const result = await processTask(taskId, deps);

    expect(result).toEqual({ status: "failed", processed: true });
    const task = await store.findTaskById(taskId);
    expect(task).toMatchObject({
      status: "failed",
      errorCode: "PROVIDER_NOT_CONFIGURED",
    });
    expect(task?.completedAt).toBeInstanceOf(Date);
  });

  it("records budget exhaustion as its own terminal status", async () => {
    const provider = createFakeProvider({
      turns: [{ toolCalls: [{ id: "call_1", name: "echo", arguments: { message: "loop" } }] }],
    });
    const { store, taskId, deps } = await createFixture(provider);

    const result = await processTask(taskId, {
      ...deps,
      budgets: { ...budgets, maxIterations: 2 },
    });

    expect(result.status).toBe("budget_exceeded");
    const task = await store.findTaskById(taskId);
    expect(task).toMatchObject({ status: "budget_exceeded", errorCode: "ITERATION_BUDGET" });
  });
});
