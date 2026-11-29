import type { ToolDefinition } from "@devmind/contracts";
import type { Tool, ToolExecuteContext, ToolResult } from "./tool.js";

class ToolTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Tool timed out after ${timeoutMs}ms`);
    this.name = "ToolTimeoutError";
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ToolTimeoutError(timeoutMs)), timeoutMs);
    timer.unref();

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new Error("Tool execution aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        reject(error instanceof Error ? error : new Error("Tool execution failed"));
      },
    );
  });
}

/**
 * Model tool calls are untrusted requests: unknown names and malformed
 * arguments are rejected here before any side effect can happen.
 */
export class ToolRegistry {
  private readonly tools: Map<string, Tool>;

  constructor(tools: readonly Tool[]) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()].map((tool) => tool.definition);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    context: ToolExecuteContext,
  ): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        ok: false,
        error: { code: "UNKNOWN_TOOL", message: `Unknown tool: ${name}` },
      };
    }

    const parsed = tool.inputSchema.safeParse(args);
    if (!parsed.success) {
      const message = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`)
        .join("; ");
      return {
        ok: false,
        error: { code: "INVALID_ARGUMENTS", message: message || "Invalid tool arguments" },
      };
    }

    try {
      const output = await withTimeout(
        Promise.resolve(tool.run(parsed.data, context)),
        tool.timeoutMs,
        context.signal,
      );
      return { ok: true, output };
    } catch (error) {
      if (error instanceof ToolTimeoutError) {
        return { ok: false, error: { code: "TOOL_TIMEOUT", message: error.message } };
      }
      if (context.signal.aborted) {
        return { ok: false, error: { code: "TOOL_ABORTED", message: "Tool execution aborted" } };
      }
      return {
        ok: false,
        error: {
          code: "TOOL_FAILED",
          message: error instanceof Error ? error.message : "Tool execution failed",
        },
      };
    }
  }
}
