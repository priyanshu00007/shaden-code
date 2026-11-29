import { z } from "zod";
import type { ToolCall, ToolDefinition } from "./agent.js";

export * from "./agent.js";
export * from "./task.js";

export const AgentMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string(),
  toolCallId: z.string().optional(),
});
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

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

export interface ToolContext {
  taskId: string;
  projectId: string;
  userId: string;
  workspaceId: string;
  signal: AbortSignal;
}
