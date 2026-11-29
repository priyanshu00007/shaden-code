import { z } from "zod";

export const ProviderIdSchema = z.enum(["openai", "ollama", "fake"]);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const ToolCallSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

export const ToolDefinitionSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  inputSchema: z.record(z.string(), z.unknown()),
});
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const ProviderMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant", "tool"]),
  content: z.string(),
  toolCalls: z.array(ToolCallSchema).optional(),
  toolCallId: z.string().optional(),
});
export type ProviderMessage = z.infer<typeof ProviderMessageSchema>;

export const ProviderUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
});
export type ProviderUsage = z.infer<typeof ProviderUsageSchema>;

export const FinishReasonSchema = z.enum(["completed", "tool_calls", "length", "content_filter"]);
export type FinishReason = z.infer<typeof FinishReasonSchema>;

export const ProviderStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text_delta"), text: z.string() }),
  z.object({ type: z.literal("tool_call"), toolCall: ToolCallSchema }),
  z.object({ type: z.literal("usage"), usage: ProviderUsageSchema }),
  z.object({ type: z.literal("finished"), finishReason: FinishReasonSchema }),
]);
export type ProviderStreamEvent = z.infer<typeof ProviderStreamEventSchema>;

export interface ProviderChatRequest {
  model: string;
  messages: ProviderMessage[];
  tools: ToolDefinition[];
  maxOutputTokens: number;
  /** Always present so adapters can abort in-flight HTTP calls. */
  signal: AbortSignal;
}

/**
 * The only surface the agent runtime knows about. Provider SDK/HTTP details
 * must stay inside an adapter in `@devmind/providers`.
 */
export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly model: string;
  streamChat(request: ProviderChatRequest): AsyncIterable<ProviderStreamEvent>;
}

export const ProviderErrorCodeSchema = z.enum([
  "auth",
  "rate_limit",
  "context_length",
  "transport",
  "invalid_response",
  "aborted",
  "not_configured",
]);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCodeSchema>;

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryable: boolean;
  readonly status: number | null;

  constructor(
    code: ProviderErrorCode,
    message: string,
    options: { retryable?: boolean; status?: number | null; cause?: unknown } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ProviderError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.status = options.status ?? null;
  }
}
