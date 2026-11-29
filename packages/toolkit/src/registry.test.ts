import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ToolRegistry, defineTool, echoTool } from "./index.js";

const context = {
  taskId: "11111111-1111-4111-8111-111111111111",
  projectId: "22222222-2222-4222-8222-222222222222",
  workspaceId: "workspace",
  signal: new AbortController().signal,
};

describe("tool registry", () => {
  it("executes a valid call", async () => {
    const registry = new ToolRegistry([echoTool]);
    const result = await registry.execute("echo", { message: "hello" }, context);

    expect(result).toEqual({ ok: true, output: { echo: "hello" } });
  });

  it("rejects unknown tools", async () => {
    const registry = new ToolRegistry([echoTool]);
    const result = await registry.execute("rm_rf", {}, context);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("UNKNOWN_TOOL");
  });

  it("rejects malformed arguments without running the tool", async () => {
    let ran = false;
    const tool = defineTool<{ value: number }>({
      name: "needs_number",
      description: "test",
      inputSchema: z.object({ value: z.number() }),
      jsonSchema: { type: "object" },
      run: async () => {
        ran = true;
        return {};
      },
    });

    const result = await new ToolRegistry([tool]).execute(
      "needs_number",
      { value: "not a number" },
      context,
    );

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("INVALID_ARGUMENTS");
    expect(ran).toBe(false);
  });

  it("turns a thrown tool error into a failure result", async () => {
    const tool = defineTool<Record<string, never>>({
      name: "boom",
      description: "test",
      inputSchema: z.object({}),
      jsonSchema: { type: "object" },
      run: async () => {
        throw new Error("kaboom");
      },
    });

    const result = await new ToolRegistry([tool]).execute("boom", {}, context);

    expect(result).toEqual({
      ok: false,
      error: { code: "TOOL_FAILED", message: "kaboom" },
    });
  });

  it("enforces the tool timeout", async () => {
    const tool = defineTool<Record<string, never>>({
      name: "slow",
      description: "test",
      inputSchema: z.object({}),
      jsonSchema: { type: "object" },
      timeoutMs: 20,
      run: () => new Promise(() => {}),
    });

    const result = await new ToolRegistry([tool]).execute("slow", {}, context);

    expect(result.ok).toBe(false);
    expect(result.error?.code).toBe("TOOL_TIMEOUT");
  });

  it("exposes OpenAI-compatible definitions", () => {
    const definitions = new ToolRegistry([echoTool]).list();

    expect(definitions).toHaveLength(1);
    expect(definitions[0]).toMatchObject({
      name: "echo",
      inputSchema: { type: "object", required: ["message"] },
    });
  });
});
