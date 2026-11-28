import { describe, expect, it } from "vitest";
import { TaskModeSchema, TaskStatusSchema, ToolCallSchema } from "./index.js";

describe("shared contract schemas", () => {
  it("accepts every supported task mode", () => {
    for (const mode of ["code", "review", "explain", "debug"] as const) {
      expect(TaskModeSchema.parse(mode)).toBe(mode);
    }
  });

  it("rejects an unknown task mode", () => {
    expect(TaskModeSchema.safeParse("refactor").success).toBe(false);
  });

  it("covers approval and verification states in the task lifecycle", () => {
    expect(TaskStatusSchema.options).toContain("waiting_approval");
    expect(TaskStatusSchema.options).toContain("verifying");
  });

  it("requires an id, name and arguments for every tool call", () => {
    expect(ToolCallSchema.safeParse({ id: "1", name: "read_file" }).success).toBe(false);
    expect(
      ToolCallSchema.safeParse({
        id: "1",
        name: "read_file",
        arguments: { path: "src/index.ts" },
      }).success,
    ).toBe(true);
  });
});
