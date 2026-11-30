import type { ZodTypeAny } from "zod";
import type { ToolDefinition } from "@devmind/contracts";
import type { ToolPolicy } from "@devmind/policy";

export interface ToolExecuteContext {
  taskId: string;
  projectId: string;
  workspaceId: string;
  signal: AbortSignal;
}

export interface ToolFailure {
  code: string;
  message: string;
}

export interface ToolResult {
  ok: boolean;
  output?: unknown;
  error?: ToolFailure;
}

export interface Tool {
  name: string;
  description: string;
  inputSchema: ZodTypeAny;
  definition: ToolDefinition;
  timeoutMs: number;
  policy?: ToolPolicy;
  run(input: unknown, context: ToolExecuteContext): Promise<unknown>;
}

export interface DefineToolSpec<TInput> {
  name: string;
  description: string;
  inputSchema: ZodTypeAny;
  jsonSchema: Record<string, unknown>;
  timeoutMs?: number;
  policy?: ToolPolicy;
  run(input: TInput, context: ToolExecuteContext): Promise<unknown>;
}

/**
 * A tool is a typed capability with an explicit contract. Nothing here
 * executes shell commands or touches the filesystem; those tools arrive in
 * Milestone 3 with their own permission checks.
 */
export function defineTool<TInput>(spec: DefineToolSpec<TInput>): Tool {
  return {
    name: spec.name,
    description: spec.description,
    inputSchema: spec.inputSchema,
    definition: {
      name: spec.name,
      description: spec.description,
      inputSchema: spec.jsonSchema,
    },
    timeoutMs: spec.timeoutMs ?? 5_000,
    ...(spec.policy === undefined ? {} : { policy: spec.policy }),
    run: (input, context) => spec.run(input as TInput, context),
  };
}
