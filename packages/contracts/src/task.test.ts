import { describe, expect, it } from "vitest";
import {
  assertTaskTransition,
  canTransitionTask,
  isTerminalTaskStatus,
  TASK_TRANSITIONS,
  TaskEventSchema,
  TaskStatusSchema,
  taskEventChannel,
  TaskTransitionError,
} from "./task.js";

describe("task state machine", () => {
  it("allows the documented happy path", () => {
    const path = ["queued", "planning", "running", "verifying", "completed"] as const;

    for (let index = 0; index < path.length - 1; index += 1) {
      expect(canTransitionTask(path[index]!, path[index + 1]!)).toBe(true);
    }
  });

  it("rejects resuming a terminal task", () => {
    for (const status of ["completed", "failed", "cancelled"] as const) {
      expect(isTerminalTaskStatus(status)).toBe(true);
      expect(TASK_TRANSITIONS[status]).toEqual([]);
      expect(canTransitionTask(status, "running")).toBe(false);
    }
  });

  it("rejects skipping the queue directly to completed", () => {
    expect(canTransitionTask("queued", "completed")).toBe(false);
    expect(() => assertTaskTransition("queued", "completed")).toThrow(TaskTransitionError);
  });

  it("only exposes statuses from the shared schema as transition keys", () => {
    expect(Object.keys(TASK_TRANSITIONS).sort()).toEqual([...TaskStatusSchema.options].sort());
  });
});

describe("task event contract", () => {
  it("round-trips a serialized event", () => {
    const parsed = TaskEventSchema.parse({
      id: "event-1",
      taskId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
      seq: 1,
      type: "task.created",
      payload: { status: "queued" },
      createdAt: new Date().toISOString(),
    });

    expect(parsed.type).toBe("task.created");
  });

  it("rejects an unknown event type", () => {
    expect(
      TaskEventSchema.safeParse({
        id: "event-1",
        taskId: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
        seq: 1,
        type: "task.exploded",
        payload: {},
        createdAt: new Date().toISOString(),
      }).success,
    ).toBe(false);
  });

  it("scopes event channels per task", () => {
    expect(taskEventChannel("abc")).toBe("devmind:task-events:abc");
  });
});
