import { z } from "zod";

export * from "./task.js";

export const ToolCallSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

export interface AgentMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
}

export interface ModelRequest {
  model: string;
  instructions: string;
  messages: AgentMessage[];
  tools: ToolDefinition[];
  maxOutputTokens: number;
}

export interface ModelResponse {
  text: string;
  toolCalls: ToolCall[];
  finishReason: "tool_calls" | "completed" | "length" | "unknown";
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolContext {
  taskId: string;
  projectId: string;
  userId: string;
  workspaceId: string;
  signal: AbortSignal;
}

export interface ToolResult {
  ok: boolean;
  output?: unknown;
  error?: { code: string; message: string };
}
