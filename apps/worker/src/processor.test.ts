import { describe, expect, it } from "vitest";
import { createMemoryStore, type MemoryStore } from "@devmind/database/testing";
import type { TaskEventRecord } from "@devmind/database";
import type { TaskEventPublisher } from "./events.js";
import { PLACEHOLDER_SUMMARY, processTask } from "./processor.js";

interface Fixture {
  store: MemoryStore;
  taskId: string;
}

async function createFixture(): Promise<Fixture> {
  const store = createMemoryStore();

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
    prompt: "Process me",
    mode: "code",
    idempotencyKey: null,
  });

  return { store, taskId: task.id };
}

describe("worker task pipeline", () => {
  it("walks a queued task to completion with ordered events", async () => {
    const { store, taskId } = await createFixture();
    const published: TaskEventRecord[] = [];
    const publisher: TaskEventPublisher = {
      async publish(_taskId, event) {
        published.push(event);
      },
    };

    const result = await processTask(taskId, { store, publisher, stepDelayMs: 0 });

    expect(result).toEqual({ status: "completed", processed: true });

    const task = await store.findTaskById(taskId);
    expect(task).toMatchObject({ status: "completed", summary: PLACEHOLDER_SUMMARY });
    expect(task?.startedAt).toBeInstanceOf(Date);
    expect(task?.completedAt).toBeInstanceOf(Date);

    const events = await store.listTaskEvents(taskId, 0, 50);
    expect(events.map((event) => event.type)).toEqual([
      "task.created",
      "task.status_changed",
      "task.status_changed",
      "task.status_changed",
      "task.completed",
    ]);
    expect(events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(published).toHaveLength(4);
  });

  it("stops before the first step when the task was cancelled", async () => {
    const { store, taskId } = await createFixture();
    const published: TaskEventRecord[] = [];
    const publisher: TaskEventPublisher = {
      async publish(_taskId, event) {
        published.push(event);
      },
    };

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

    const result = await processTask(taskId, { store, publisher, stepDelayMs: 0 });

    expect(result).toEqual({ status: "cancelled", processed: false });
    const task = await store.findTaskById(taskId);
    expect(task?.status).toBe("cancelled");
    expect(published).toHaveLength(0);
  });

  it("does not reprocess an already completed task", async () => {
    const { store, taskId } = await createFixture();
    const publisher: TaskEventPublisher = { publish: async () => {} };

    store.seedTaskStatus(taskId, "completed");

    const result = await processTask(taskId, { store, publisher, stepDelayMs: 0 });

    expect(result).toEqual({ status: "completed", processed: false });
    const events = await store.listTaskEvents(taskId, 1, 50);
    expect(events).toHaveLength(0);
  });
});
